package com.oyts.planplatform.ai;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.*;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.Flow;
import java.util.function.Supplier;

/** Official origin only, no SDK retries, no redirects and no upstream response logging. */
final class DeepSeekProvider implements AiProvider {
    private final ObjectMapper mapper;
    private final AiProperties config;
    private final HttpClient client;
    private final URI endpoint;
    private final Supplier<String> key;
    DeepSeekProvider(ObjectMapper mapper, AiProperties config) {
        this(mapper, config, HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build(),
            URI.create("https://api.deepseek.com/chat/completions"), () -> AiSecretReader.read(config));
    }
    // Package-private transport injection for loopback-only tests; never exposed as a setting.
    DeepSeekProvider(ObjectMapper mapper, AiProperties config, HttpClient client, URI endpoint, Supplier<String> key) {
        this.mapper=mapper; this.config=config; this.client=client; this.endpoint=endpoint; this.key=key;
    }
    @Override public Result generate(Request request) {
        if (!config.enabled()) throw new AiFailure(AiFailure.Code.DISABLED);
        int contextLimit=request.contextLimit()==0?config.maxInputChars():request.contextLimit(),timeout=request.timeoutSeconds()==0?config.timeoutSeconds():request.timeoutSeconds();
        if (request.message().length()>contextLimit || request.maxOutputTokens()>(request.contextLimit()==0?config.maxOutputTokens():8192)) throw new AiFailure(AiFailure.Code.INVALID_CONFIG);
        try {
            String body=mapper.writeValueAsString(Map.of("model",config.model(),"messages",List.of(
                Map.of("role","system","content",AiPrompt.SYSTEM),Map.of("role","user","content",request.message())),
                "response_format",Map.of("type","json_object"),"thinking",Map.of("type","disabled"),"max_tokens",request.maxOutputTokens(),"stream",false));
            var http=HttpRequest.newBuilder(endpoint).timeout(Duration.ofSeconds(timeout)).header("Authorization","Bearer "+key.get())
                .header("Content-Type","application/json").header("Accept","application/json").POST(HttpRequest.BodyPublishers.ofString(body)).build();
            var response=client.send(http,info->new LimitedBody(256_000));
            if (response.statusCode()!=200) throw new AiFailure(AiFailure.Code.UPSTREAM_UNAVAILABLE,false);
            var root=mapper.readTree(response.body());var choice=root.path("choices").path(0);
            var usage=root.path("usage");
            if (!usage.path("prompt_tokens").isIntegralNumber() || !usage.path("completion_tokens").isIntegralNumber()
                || !usage.path("prompt_tokens").canConvertToLong() || !usage.path("completion_tokens").canConvertToLong()
                || usage.path("prompt_tokens").longValue()<0 || usage.path("completion_tokens").longValue()<0
                || usage.path("prompt_tokens").longValue()>1000000 || usage.path("completion_tokens").longValue()>8192)
                throw new AiFailure(AiFailure.Code.INVALID_OUTPUT,false,AiFailure.Reason.USAGE_MISSING,null);
            if(!choice.path("message").path("content").isTextual())throw AiFailure.validation(
                AiFailure.Reason.UPSTREAM_RESPONSE,"$.choices[0].message.content","模型服务没有返回可用的回复内容。");
            var result=new Result(choice.path("message").path("content").textValue(),usage.path("prompt_tokens").longValue(),usage.path("completion_tokens").longValue());
            if(!"stop".equals(choice.path("finish_reason").asText()))throw new AiFailure(AiFailure.Code.INVALID_OUTPUT,false,
                "length".equals(choice.path("finish_reason").asText())?AiFailure.Reason.OUTPUT_TRUNCATED:AiFailure.Reason.UPSTREAM_FINISH,result);
            return result;
        } catch (AiFailure safe) { throw safe; }
        catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); throw new AiFailure(AiFailure.Code.UPSTREAM_UNAVAILABLE,true); }
        catch (com.fasterxml.jackson.core.JsonProcessingException invalid) {
            throw AiFailure.validation(AiFailure.Reason.UPSTREAM_RESPONSE,"$","模型服务返回的响应无法读取。");
        }
        catch (Exception transport) { throw new AiFailure(AiFailure.Code.UPSTREAM_UNAVAILABLE,true); }
    }
    static final class LimitedBody implements HttpResponse.BodySubscriber<byte[]> {
        private final int limit; private final ByteArrayOutputStream output=new ByteArrayOutputStream();
        private final CompletableFuture<byte[]> result=new CompletableFuture<>(); private Flow.Subscription subscription;
        LimitedBody(int limit) { this.limit=limit; }
        public CompletionStage<byte[]> getBody() { return result; }
        public void onSubscribe(Flow.Subscription value) { subscription=value; value.request(1); }
        public void onNext(List<ByteBuffer> buffers) {
            for(var buffer:buffers) {
                if (buffer.remaining()>limit-output.size()) { subscription.cancel(); result.completeExceptionally(AiFailure.validation(
                    AiFailure.Reason.UPSTREAM_RESPONSE,"$","模型服务返回的响应超出读取上限。"));return; }
                byte[] bytes=new byte[buffer.remaining()];buffer.get(bytes);output.writeBytes(bytes);
            }
            subscription.request(1);
        }
        public void onError(Throwable error) { result.completeExceptionally(new AiFailure(AiFailure.Code.UPSTREAM_UNAVAILABLE,true)); }
        public void onComplete() { result.complete(output.toByteArray()); }
    }
}
