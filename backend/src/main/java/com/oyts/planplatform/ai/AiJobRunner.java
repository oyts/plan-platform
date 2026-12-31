package com.oyts.planplatform.ai;

import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import java.time.Duration;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
class AiJobRunner {
    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(AiJobRunner.class);
    private static final JsonMapper REPAIR_JSON=JsonMapper.builder().addModule(new JavaTimeModule())
        .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS).build();
    private final AiConversationService sessions; private final AiProvider provider; private final AiExecutionGuard guard; private final AiProperties config;
    private final boolean enabled,repairEnabled; private final AiAttempts attempts; private final ExecutorService workers; private final AtomicInteger active=new AtomicInteger();
    AiJobRunner(AiConversationService sessions,AiProvider provider,AiExecutionGuard guard,AiProperties config,AiAttempts attempts,
                @Value("${app.ai.worker-enabled:true}") boolean enabled,@Value("${app.ai.repair-enabled:false}") boolean repairEnabled) {
        this.sessions=sessions;this.provider=provider;this.guard=guard;this.config=config;this.attempts=attempts;this.enabled=enabled;this.repairEnabled=repairEnabled;
        workers=Executors.newFixedThreadPool(AiRuntimePolicy.HARD_CONCURRENT,r->{var t=new Thread(r,"plan-ai-job");t.setDaemon(true);return t;});
    }
    @Scheduled(fixedDelay=1000,initialDelay=2000)
    public synchronized void dispatch() {
        if(!enabled || !config.enabled()) return;
        sessions.queueAutomaticBatch();
        guard.configure(Math.max(active.get(),sessions.runtime().limits().maxConcurrent()));
        while(active.get()<sessions.runtime().limits().maxConcurrent()) {
            var work=sessions.claim();if(work==null)return;active.incrementAndGet();
            // A policy may change between the first read and claim. Reserve executor
            // capacity for already-claimed work; shrinking must not reject those calls.
            guard.configure(Math.max(active.get(),work.limits().maxConcurrent()));
            try{workers.submit(()->{try{run(work);}finally{active.decrementAndGet();}});}
            catch(RejectedExecutionException closing){active.decrementAndGet();sessions.fail(work,new AiFailure(AiFailure.Code.BUSY,false));return;}
        }
    }
    void run(AiConversationService.Work work) {
        if(!sessions.runnable(work)){sessions.fail(work,new AiFailure(AiFailure.Code.DISABLED,false));return;}
        if(!attempts.begin(work.id(),0))return;
        var limits=work.limits();long deadline=System.nanoTime()+Duration.ofSeconds(limits.timeoutSeconds()).toNanos();
        String context=work.context();int outputLimit=limits.maxOutputTokens();
        for(int index=0;index<=1;index++){
            AiProvider.Result result=null;
            try {
                if(!sessions.runnable(work))throw new AiFailure(AiFailure.Code.DISABLED,false);
                attempts.inputLength(work.id(),index,context.length());
                if(index==0 && (long)context.getBytes(java.nio.charset.StandardCharsets.UTF_8).length+AiPrompt.SYSTEM.getBytes(java.nio.charset.StandardCharsets.UTF_8).length>64000)
                    throw new AiFailure(AiFailure.Code.INVALID_CONFIG,false);
                long millis=java.util.concurrent.TimeUnit.NANOSECONDS.toMillis(deadline-System.nanoTime());
                if(millis<1)throw new AiFailure(AiFailure.Code.TIMEOUT,true);
                result=guard.call(provider,new AiProvider.Request(context,outputLimit,limits.maxInputChars(),limits.timeoutSeconds()),Duration.ofMillis(millis));
                if(result.outputTokens()>outputLimit || result.inputTokens()>64000)throw new AiFailure(AiFailure.Code.INVALID_OUTPUT,false,AiFailure.Reason.BUDGET_EXCEEDED,result);
                attempts.finish(work.id(),index,"REPLIED",null,result);
                String normalized=AiOutputText.unwrap(result.text());
                sessions.succeed(work,new AiProvider.Result(normalized,result.inputTokens(),result.outputTokens()));
                attempts.finish(work.id(),index,"ACCEPTED",null,result);
                return;
            } catch(AiFailure | AiPlanCoverage.Mismatch invalid){
                var mismatch=invalid instanceof AiPlanCoverage.Mismatch coverage?coverage:null;
                var safe=mismatch==null?(AiFailure)invalid:mismatch.diagnostic();
                if (safe.validationHint() != null) log.debug("AI draft validation rejected the reply: {}", safe.validationHint());
                if(result==null)result=safe.candidate();
                if(mismatch==null)sessions.retainReadableReply(work,result);
                boolean rejected=safe.code()==AiFailure.Code.INVALID_OUTPUT||mismatch!=null;
                attempts.finish(work.id(),index,safe.uncertain()?"UNKNOWN":rejected?"REJECTED":"FAILED",safe,result);
                if(index==0 && repairEnabled && !safe.uncertain() && repairable(safe) && result!=null){
                    int remaining=(int)Math.max(0,Math.min(limits.maxOutputTokens(),(long)limits.totalOutputTokens()-result.outputTokens()));
                    if(remaining>=128 && safe.reason()==AiFailure.Reason.OUTPUT_TRUNCATED
                        && deadline-System.nanoTime()>Duration.ofMillis(250).toNanos()){
                        var outline=sessions.downgradeToOutline(work);
                        if(outline!=null && fitsRepair(outline.context(),result,limits) && attempts.begin(work.id(),1)){
                            work=outline;context=outline.context();outputLimit=remaining;continue;
                        }
                    }
                    String repair=repairContext(work.context(),result,safe,mismatch==null?null:mismatch.report(),limits);
                    if(remaining>=128 && repair!=null && deadline-System.nanoTime()>Duration.ofMillis(250).toNanos()
                        && attempts.begin(work.id(),1)){
                        context=repair;outputLimit=remaining;continue;
                    }
                }
                if(mismatch!=null)sessions.failCoverage(work,safe,mismatch.report());
                else sessions.fail(work,safe);
                return;
            } catch(Exception persistence){
                var unknown=new AiFailure(AiFailure.Code.UPSTREAM_UNAVAILABLE,true);
                attempts.finish(work.id(),index,"UNKNOWN",unknown,result);
                sessions.fail(work,unknown);return;
            }
        }
    }
    private static boolean repairable(AiFailure failure) {
        return switch(failure.reason()){
            case OUTPUT_INVALID,OUTPUT_TRUNCATED,JSON_INVALID,ENVELOPE_INVALID,DIALOGUE_BODY_MISSING,DRAFT_INVALID,COVERAGE_MISMATCH -> true;
            default -> false;
        };
    }
    private String repairContext(String original,AiProvider.Result result,AiFailure failure,AiPlanCoverage.Report coverage,AiRuntimePolicy.Limits limits){
        boolean truncated=failure.reason()==AiFailure.Reason.OUTPUT_TRUNCATED;
        var context=new java.util.LinkedHashMap<String,Object>();
        context.put("intent","OUTPUT_REPAIR");
        context.put("originalContext",original);
        context.put("reason",failure.reason().name());
        if(failure.validationPath()!=null)context.put("validationPath",failure.validationPath());
        if (truncated) context.put("validationHint", "上次输出截断。依据原要求重新给出完整 JSON，使用适用的精简结构和简短事项说明。");
        else if(failure.validationHint()!=null) context.put("validationHint",failure.validationHint());
        if(coverage!=null)context.put("coverageIssues",coverage);
        if(!truncated && result.text()!=null && result.text().length()<=limits.maxInputChars())context.put("rejectedOutput",result.text());
        try{
            String encoded=REPAIR_JSON.writeValueAsString(context);
            if(fitsRepair(encoded,result,limits))return encoded;
            // The original request and validation details are enough to regenerate when the candidate is too large.
            if(context.remove("rejectedOutput")==null)return null;
            encoded=REPAIR_JSON.writeValueAsString(context);
            return fitsRepair(encoded,result,limits)?encoded:null;
        }
        catch(Exception ignored){return null;}
    }
    private static boolean fitsRepair(String context,AiProvider.Result result,AiRuntimePolicy.Limits limits) {
        long bytes=(long)context.getBytes(java.nio.charset.StandardCharsets.UTF_8).length+AiPrompt.SYSTEM.getBytes(java.nio.charset.StandardCharsets.UTF_8).length;
        return context.length()<=limits.maxInputChars() && result.inputTokens()<=64000-bytes;
    }
    @Scheduled(fixedDelay=60000,initialDelay=5000)
    public void maintain() { if(enabled) sessions.maintain(); }
    @PreDestroy void close() { workers.shutdownNow(); }
}
