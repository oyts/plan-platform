package com.oyts.planplatform.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.HashSet;
import java.util.Set;

/** Supply server-owned fields for an affirmative generation request before strict validation. */
final class AiModelDraft {
    private AiModelDraft() {}

    static JsonNode fill(JsonNode candidate,String selectedMode,AiPlanCoverage.Rule confirmed,boolean newDraft) {
        if(!(candidate instanceof ObjectNode input))return candidate;
        var draft=input.deepCopy();
        if(!draft.has("mode") && selectedMode!=null)draft.put("mode",selectedMode);
        String mode=draft.path("mode").asText();
        boolean compact="PLAN_COMPACT_V1".equals(draft.path("format").asText());
        if("PLAN".equals(mode) && confirmed!=null){
            if(!draft.has("startDate"))draft.put("startDate",confirmed.startDate().toString());
            if(!draft.has("endDate"))draft.put("endDate",confirmed.endDate().toString());
            if(!draft.has("restDays")){
                var days=draft.putArray("restDays");
                confirmed.restDays().forEach(days::add);
            }
        }
        if(compact)return draft;
        if(!Set.of("PLAN","ROUTE","TODO").contains(mode))return draft;

        if(!draft.has("schemaVersion"))draft.put("schemaVersion",1);
        if(!draft.has("revision"))draft.put("revision",0);
        if(!"PLAN".equals(mode)){
            if(!draft.has("startDate"))draft.putNull("startDate");
            if(!draft.has("endDate"))draft.putNull("endDate");
            if(!draft.has("restDays"))draft.putArray("restDays");
        }
        if(!draft.has("stages")&&!"ROUTE".equals(mode))draft.putArray("stages");
        var items=draft.path("items");
        if(!items.isArray())return draft;
        var taken=new HashSet<String>();
        for(var row:items){
            if(row.path("localId").isTextual())taken.add(row.path("localId").textValue());
            // Never assign an ID that would silently satisfy a previously unresolved reference.
            for(var ref:row.path("prerequisites"))if(ref.isTextual())taken.add(ref.textValue());
        }
        int sequence=0;
        for(var row:items){
            if(!(row instanceof ObjectNode item))continue;
            if(newDraft && !item.has("localId")){
                String id;
                do { id="auto-task-"+(++sequence); } while(!taken.add(id));
                item.put("localId",id);
            }
            if(!item.has("note"))item.put("note","");
            if((newDraft||!"ROUTE".equals(mode))&&!item.has("stageId"))item.putNull("stageId");
            if(!"ROUTE".equals(mode)&&!item.has("prerequisites"))item.putArray("prerequisites");
            if("ROUTE".equals(mode) && !item.has("dueDate"))item.putNull("dueDate");
            if(newDraft && "TODO".equals(mode) && !item.has("plannedMinutes"))item.put("plannedMinutes",0);
        }
        return draft;
    }
}
