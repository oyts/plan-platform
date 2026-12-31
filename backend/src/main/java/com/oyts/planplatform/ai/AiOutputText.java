package com.oyts.planplatform.ai;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.MissingNode;
import java.io.IOException;

/** Normalize one enclosing fence; recover displayable text only for ordinary dialogue. */
final class AiOutputText {
    private static final int MESSAGE_LIMIT = 4000;
    private AiOutputText(){}
    static String unwrap(String value){
        String s=value.strip();
        if(s.startsWith("\uFEFF"))s=s.substring(1).strip();
        int openEnd=s.indexOf('\n'), closeStart=s.lastIndexOf('\n');
        if(openEnd>=0 && closeStart>openEnd && s.substring(closeStart+1).equals("```")
            && (s.substring(0,openEnd).stripTrailing().equals("```json")||s.substring(0,openEnd).stripTrailing().equals("```"))){
            String inner=s.substring(openEnd+1,closeStart);
            if(!inner.contains("```"))return inner;
        }
        return s;
    }

    record Dialogue(String body,JsonNode options) {}

    static Dialogue dialogue(ObjectMapper mapper,String value) {
        if(value.length()>128000) throw missingBody();
        var source=unwrap(value).strip();
        try {
            var parsed=mapper.reader().with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                .with(JsonParser.Feature.STRICT_DUPLICATE_DETECTION).readTree(source);
            var text=readable(parsed==null?null:parsed.isObject()?parsed.path("message").textValue():parsed.textValue());
            if(text!=null) return new Dialogue(text,parsed.isObject()?parsed:MissingNode.getInstance());
        } catch(IOException invalidJson) {
            // A complete top-level message remains displayable when optional JSON fields are incomplete.
            var recovered=readable(readMessageField(mapper,source));
            if(recovered!=null) return new Dialogue(recovered,MissingNode.getInstance());
            if(!source.startsWith("{")&&!source.startsWith("[")&&!source.startsWith("\"")&&!source.startsWith("```")) {
                var prose=readable(source);
                if(prose!=null) return new Dialogue(prose,MissingNode.getInstance());
            }
        }
        throw missingBody();
    }

    private static String readMessageField(ObjectMapper mapper,String source) {
        try(JsonParser cursor=mapper.createParser(source)){
            if(cursor.nextToken()!=JsonToken.START_OBJECT)return null;
            while(cursor.nextToken()==JsonToken.FIELD_NAME){
                boolean message="message".equals(cursor.currentName());
                var token=cursor.nextToken();
                if(message)return token==JsonToken.VALUE_STRING?cursor.getText():null;
                cursor.skipChildren();
            }
        }catch(IOException ignored){}
        return null;
    }

    private static String readable(String text) {
        if(text==null)return null;
        var plain=text.strip();
        if(plain.codePoints().noneMatch(code->Character.isLetterOrDigit(code)||Character.getType(code)==Character.OTHER_SYMBOL))return null;
        if(plain.length()<=MESSAGE_LIMIT)return plain;
        int end=MESSAGE_LIMIT-1;
        if(Character.isHighSurrogate(plain.charAt(end-1)))end--;
        return plain.substring(0,end)+"…";
    }

    private static AiFailure missingBody() {
        return AiFailure.validation(AiFailure.Reason.DIALOGUE_BODY_MISSING,"$.message","模型没有返回可读的对话正文。");
    }
}
