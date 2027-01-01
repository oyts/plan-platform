package com.oyts.planplatform.ai;

import com.fasterxml.jackson.databind.*;
import com.oyts.planplatform.common.*;
import jakarta.validation.Validator;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.oyts.planplatform.reflection.ReflectionService;
import com.oyts.planplatform.reflection.ReflectionDtos;

@Service
public class AiConversationService {
    private final JdbcTemplate db; private final AiQuotaService quotas; private final AiProperties config;
    private final ObjectMapper mapper; private final Validator validator; private final AiDraftApplier applier; private final AiAdjustmentService adjustments; private final ReflectionService reflections;
    private final AiLongPlans longPlans;private final AiRuntimePolicy runtime;
    AiConversationService(JdbcTemplate db,AiQuotaService quotas,AiProperties config,ObjectMapper mapper,Validator validator,AiDraftApplier applier,AiAdjustmentService adjustments,ReflectionService reflections,AiLongPlans longPlans,AiRuntimePolicy runtime) {
        this.db=db;this.quotas=quotas;this.config=config;this.mapper=mapper;this.validator=validator;this.applier=applier;this.adjustments=adjustments;this.reflections=reflections;this.longPlans=longPlans;this.runtime=runtime;
    }
    public record Summary(String id,String mode,long version,Instant createdAt,Instant expiresAt,boolean applied,boolean adjustment,boolean processing,String title) {}
    public enum Intent { AUTO, CONVERSATION, DIALOGUE, GENERATE, REVISE, OUTLINE, BATCH }
    public record AttemptInfo(int number,String state,String reason,Integer inputChars,Integer outputChars,Long inputTokens,Long outputTokens,Long durationMs,String validationHint,String fieldPath) {}
    public record Diagnostic(String requestId,String reason,int attempts,boolean repairing,boolean replyOnly,List<AttemptInfo> details) {}
    public record FollowUp(String question, List<String> options) {}
    public record Turn(String id,String state,String message,String reply,String error,Instant createdAt,Diagnostic diagnostic,FollowUp followUp) {}
    public record CoverageIssue(Intent intent,AiPlanCoverage.Report report) {}
    public record Session(String id,String mode,String recommendedMode,long version,AiDrafts.Draft draft,
                          JsonNode applied,Instant expiresAt,List<Turn> turns,AiAdjustmentService.View adjustment,JsonNode review,String requirementsText,AiLongPlans.View longPlan,boolean outlineOnly,String title,
                          AiPlanCoverage.Rule coverage,AiPlanCoverage.Report draftCoverage,CoverageIssue coverageIssue,AiPlanOverview.View planOverview,
                          AiConversationMemory.Facts conversationFacts) {}
    public record Job(String id,String state,String error) {}
    private record AutomaticBatch(String session,String owner,long version) {}
    record Work(String id,String owner,String sessionId,String reservation,String context,String mode,Intent intent,AiRuntimePolicy.Limits limits) {}
    AiRuntimePolicy.Policy runtime(){return runtime.current();}
    private record Row(String id,String mode,String recommendedMode,long version,String draft,String applied,Instant expiresAt,String adjustment,String review,String requirements,String title,String coverage,String coverageIssue,String planOverview) {}
    boolean available() { return config.enabled() && !config.apiKeyFile().isBlank(); }
    private void lock() { db.queryForObject("SELECT id FROM ai_quota_policy WHERE id=1 FOR UPDATE",Integer.class); }
    private void enabledUser(String owner) { if(db.queryForObject("SELECT COUNT(*) FROM users WHERE id=? AND enabled=true",Integer.class,owner)!=1) throw new NotFoundException("账号不存在。"); }
    private Row owned(String owner,String id,boolean locking) {
        enabledUser(owner);
        var rows=db.query("SELECT id,selected_mode,recommended_mode,version,draft_json,applied_json,expires_at,adjustment_json,review_context_json,requirements_text,conversation_title,plan_coverage_json,plan_coverage_issue_json,plan_overview_json FROM ai_sessions WHERE id=? AND owner_id=? AND expires_at>?"+(locking?" FOR UPDATE":""),
            (r,n)->new Row(r.getString(1),r.getString(2),r.getString(3),r.getLong(4),r.getString(5),r.getString(6),r.getTimestamp(7).toInstant(),r.getString(8),r.getString(9),r.getString(10),r.getString(11),r.getString(12),r.getString(13),r.getString(14)),id,owner,now());
        if(rows.isEmpty()) throw new NotFoundException("对话不存在或已过期。");return rows.getFirst();
    }
    private void editable(Row row,long version) {
        if(row.version!=version) throw new ConflictException("对话或草稿已变化，请刷新后重试。");
        if(row.applied!=null) throw new ConflictException("此草稿已生成真实内容；如需新规划，请新建对话。");
        if(db.queryForObject("SELECT COUNT(*) FROM ai_jobs WHERE session_id=? AND state IN ('QUEUED','RUNNING')",Integer.class,row.id)>0) throw new ConflictException("AI 正在处理，请等待完成后编辑。");
    }
    @Transactional(readOnly=true)
    public List<Summary> list(String owner) {
        enabledUser(owner);
        return db.query("""
            SELECT s.id,s.selected_mode,s.version,s.created_at,s.expires_at,s.applied_json,s.adjustment_json IS NOT NULL,
              (EXISTS(SELECT 1 FROM ai_jobs j WHERE j.session_id=s.id AND j.state IN ('QUEUED','RUNNING'))
                OR EXISTS(SELECT 1 FROM ai_long_plans p WHERE p.session_id=s.id AND p.auto_state='RUNNING')),s.conversation_title,
              CASE WHEN s.conversation_title IS NULL THEN
                (SELECT j.user_message FROM ai_jobs j WHERE j.session_id=s.id ORDER BY j.created_at,j.id LIMIT 1)
              END
            FROM ai_sessions s WHERE s.owner_id=? AND s.expires_at>? AND s.review_context_json IS NULL
            ORDER BY s.created_at DESC,s.id LIMIT 20
            """,(r,n)->new Summary(r.getString(1),r.getString(2),r.getLong(3),r.getTimestamp(4).toInstant(),
                r.getTimestamp(5).toInstant(),r.getString(6)!=null,r.getBoolean(7),r.getBoolean(8),
                displayTitle(r.getString(9),r.getString(10))),owner,now());
    }
    @Transactional
    public Session create(String owner,AiDrafts.Mode mode,boolean consent) {
        if(!consent) throw new IllegalArgumentException("请先同意将本次对话和草稿发送给 DeepSeek 处理。");
        lock();enabledUser(owner);
        if(db.queryForObject("SELECT COUNT(*) FROM ai_sessions WHERE owner_id=? AND expires_at>?",Integer.class,owner,now())>=20) throw new ConflictException("最多保留 20 个对话，请先删除不需要的对话。");
        String id=UUID.randomUUID().toString();
        db.update("INSERT INTO ai_sessions(id,owner_id,selected_mode,created_at,expires_at,requirements_text) VALUES (?,?,?,?,?,'')",id,owner,mode==null?null:mode.name(),now(),Timestamp.from(Instant.now().plus(Duration.ofDays(30))));
        return read(owner,id);
    }
    @Transactional
    public Session createAdjustment(String owner,AiDrafts.Mode mode,String target,boolean consent) {
        if(!consent) throw new IllegalArgumentException("请先同意将所选对象的必要内容和本次对话发送给 DeepSeek。");
        var session=create(owner,mode,true);
        var snapshot=adjustments.capture(owner,mode,target);
        // All original IDs stay in the private snapshot; the model only sees local aliases.
        db.update("UPDATE ai_sessions SET adjustment_json=?,draft_json=? WHERE id=?",adjustments.encode(snapshot),snapshot.original().items().isEmpty()?null:write(snapshot.original()),session.id());
        return read(owner,session.id());
    }
    @Transactional(readOnly=true)
    public Session read(String owner,String id) {
        var row=owned(owner,id,false);
        var turns=db.query("SELECT id,state,user_message,reply_text,error_code,created_at,follow_up_json FROM ai_jobs WHERE session_id=? ORDER BY created_at,id",
            (r,n)->new Turn(r.getString(1),r.getString(2),r.getString(3),r.getString(4),r.getString(5),r.getTimestamp(6).toInstant(),
                diagnostic(r.getString(1),r.getString(2),r.getString(4)),savedFollowUp(r.getString(7))),id);
        var snapshot=adjustments.decode(row.adjustment);
        var draft=row.draft==null?null:adjustments.parse(snapshot,row.draft);
        var coverage=coverage(row);
        return new Session(id,row.mode,row.recommendedMode,row.version,draft,row.applied==null?null:json(row.applied),row.expiresAt,turns,adjustments.view(snapshot),row.review==null?null:json(row.review),requirements(row),longPlans.view(id),Boolean.TRUE.equals(db.queryForObject("SELECT outline_only FROM ai_sessions WHERE id=?",Boolean.class,id)),
            displayTitle(row.title,turns.isEmpty()?null:turns.getFirst().message()),coverage,
            coverage==null||draft==null?null:AiPlanCoverage.evaluate(coverage,draft),stored(row.coverageIssue,CoverageIssue.class),
            draft==null?null:stored(row.planOverview,AiPlanOverview.View.class),row.review==null?memory(row.id):null);
    }
    private <T> T stored(String value,Class<T> type) {
        if(value==null) return null;
        try { return mapper.treeToValue(json(value),type); }
        catch (com.fasterxml.jackson.core.JsonProcessingException invalid) { throw new IllegalStateException("Invalid saved AI planning metadata",invalid); }
    }
    private AiPlanCoverage.Rule coverage(Row row) { return stored(row.coverage,AiPlanCoverage.Rule.class); }
    private AiConversationMemory.Facts memory(String id) {
        var saved=stored(db.queryForObject("SELECT planning_memory_json FROM ai_sessions WHERE id=?",String.class,id),AiConversationMemory.Facts.class);
        return saved==null?AiConversationMemory.empty():saved;
    }

    private String lastProposal(String id) {
        var proposals=db.query("SELECT reply_text FROM ai_jobs WHERE session_id=? AND state='SUCCEEDED' ORDER BY created_at DESC,id DESC LIMIT 1",
            (rs,n)->rs.getString(1),id);
        return proposals.isEmpty()?null:proposals.getFirst();
    }
    private static boolean supportsCoverage(Row row) { return "PLAN".equals(row.mode) && row.adjustment==null && row.review==null; }
    private void requireCoverage(Row row,AiDrafts.Draft draft) {
        var rule=coverage(row);
        if(rule!=null && !AiPlanCoverage.evaluate(rule,draft).complete()) throw new ConflictException("草稿还未满足已确认的日期、频率或每日时间上限。");
    }
    @Transactional
    public Session rename(String owner,String id,long version,String title) {
        var row=owned(owner,id,true);
        analysisOnly(row);
        if (row.version!=version) throw new ConflictException("对话已变化，请刷新后重试改名。");
        String normalized=oneLine(title);
        if (normalized.isEmpty() || normalized.length()>80) throw new IllegalArgumentException("对话标题需要 1 至 80 字。");
        db.update("UPDATE ai_sessions SET conversation_title=?,version=version+1 WHERE id=?",normalized,id);
        return read(owner,id);
    }
    private static String oneLine(String text) {
        return text==null?"":text.replaceAll("[\\p{Cc}\\p{Z}\\s]+"," ").strip();
    }
    private static String displayTitle(String title,String firstMessage) {
        if (title!=null) return title;
        String hint=oneLine(firstMessage);
        if(hint.isEmpty()) return "新对话";
        int count=hint.codePointCount(0,hint.length());
        return count<=32?hint:hint.substring(0,hint.offsetByCodePoints(0,32))+"…";
    }
    private Diagnostic diagnostic(String job,String state,String reply){
        var reasons=db.query("SELECT reason FROM ai_job_attempts WHERE job_id=? ORDER BY attempt_no DESC",(r,n)->r.getString(1),job);
        String reason=reasons.isEmpty()?null:reasons.getFirst();
        if(reason!=null)try{AiFailure.Reason.valueOf(reason);}catch(IllegalArgumentException invalid){reason=null;}
        var details=db.query("SELECT attempt_no,state,reason,input_chars,output_chars,input_tokens,output_tokens,started_at,completed_at,validation_hint,validation_path FROM ai_job_attempts WHERE job_id=? ORDER BY attempt_no",(r,n)->new AttemptInfo(r.getInt(1)+1,r.getString(2),r.getString(3),(Integer)r.getObject(4),(Integer)r.getObject(5),(Long)r.getObject(6),(Long)r.getObject(7),r.getTimestamp(9)==null?null:Math.max(0,Duration.between(r.getTimestamp(8).toInstant(),r.getTimestamp(9).toInstant()).toMillis()),r.getString(10),r.getString(11)),job);
        String request=db.queryForObject("SELECT reservation_id FROM ai_jobs WHERE id=?",String.class,job);
        return new Diagnostic(request,reason,reasons.size(),"RUNNING".equals(state)&&reasons.size()>1,"FAILED".equals(state)&&reply!=null,details);
    }
    private String requirements(Row row){
        if(row.requirements!=null)return row.requirements;
        // Old sessions are readable without migration-time copying of private text.
        return String.join("\n",db.query("SELECT user_message FROM ai_jobs WHERE session_id=? ORDER BY created_at,id",(r,n)->r.getString(1),row.id));
    }
    @Transactional public Session saveRequirements(String owner,String id,long version,String text){
        if(text==null||text.length()>8000)throw new IllegalArgumentException("需求笔记最多8000字，请整理后保存。");
        lock();var row=owned(owner,id,true);editable(row,version);analysisOnly(row);
        db.update("UPDATE ai_sessions SET requirements_text=?,version=version+1 WHERE id=?",text,id);return read(owner,id);
    }
    @Transactional
    public Session choose(String owner,String id,long version,AiDrafts.Mode mode) {
        lock();var row=owned(owner,id,true);editable(row,version);
        analysisOnly(row);
        if(row.adjustment!=null) throw new ConflictException("已有对象的调整不能切换模式。");
        if(row.draft!=null && !mode.name().equals(row.mode)) throw new ConflictException("已有草稿不能直接换模式，请新建对话。");
        if (mode.name().equals(row.mode)) {
            db.update("UPDATE ai_sessions SET version=version+1 WHERE id=?",id);
        } else {
            db.update("UPDATE ai_sessions SET selected_mode=?,plan_coverage_json=NULL,plan_coverage_issue_json=NULL,plan_overview_json=NULL,version=version+1 WHERE id=?",mode.name(),id);
        }
        return read(owner,id);
    }
    @Transactional
    public Session saveDraft(String owner,String id,long version,String source) {
        lock();var row=owned(owner,id,true);editable(row,version);
        analysisOnly(row);
        longPlans.assertOrdinaryEdit(id);
        var draft=adjustments.parse(adjustments.decode(row.adjustment),source);
        if(row.mode==null || !draft.mode().name().equals(row.mode)) throw new IllegalArgumentException("请先选择草稿对应的模式。");
        draft=revision(draft,row.version+1);
        db.update("UPDATE ai_sessions SET draft_json=?,plan_coverage_issue_json=NULL,version=version+1 WHERE id=?",write(draft),id);return read(owner,id);
    }
    @Transactional
    public JsonNode apply(String owner,String id,long version,boolean confirmed) {
        if(!confirmed) throw new IllegalArgumentException("请先确认预览内容。");
        lock();var row=owned(owner,id,true);
        analysisOnly(row);
        // Replay returns the same result, including after a lost response. Never create twice.
        if(row.applied!=null) return json(row.applied);
        editable(row,version);
        if(row.draft==null || row.mode==null) throw new IllegalArgumentException("请先生成并保存草稿。");
        longPlans.assertOrdinaryEdit(id);
        if(Boolean.TRUE.equals(db.queryForObject("SELECT outline_only FROM ai_sessions WHERE id=?",Boolean.class,id)) && (longPlans.view(id)==null||!longPlans.view(id).complete()))throw new ConflictException("这只是大纲，请核对覆盖范围并完成所有细化批次后再生成真实内容。");
        var snapshot=adjustments.decode(row.adjustment);
        var draft=adjustments.parse(snapshot,row.draft);
        if(!draft.mode().name().equals(row.mode)) throw new ConflictException("草稿模式已变化。");
        requireCoverage(row,draft);
        var result=snapshot==null?applier.apply(owner,draft):adjustments.apply(owner,snapshot,draft);
        String encoded=write(result);db.update("UPDATE ai_sessions SET applied_json=?,version=version+1 WHERE id=?",encoded,id);
        return json(encoded);
    }
    @Transactional public Session startLongPlan(String owner,String id,long version,String coverage,boolean confirmed){
        lock();var row=owned(owner,id,true);editable(row,version);analysisOnly(row);
        if(row.draft==null)throw new IllegalArgumentException("请先生成或导入完整大纲，再逐项核对日期、阶段和依赖。");
        var snapshot=adjustments.decode(row.adjustment);adjustments.assertCurrent(owner,snapshot);
        var draft=adjustments.parse(snapshot,row.draft);
        requireCoverage(row,draft);
        longPlans.start(id,draft,snapshot==null?Set.of():snapshot.protectedItems(),coverage,confirmed,row.expiresAt);
        db.update("UPDATE ai_sessions SET version=version+1 WHERE id=?",id);return read(owner,id);
    }
    @Transactional public Session saveBatch(String owner,String id,long version,String source){
        lock();var row=owned(owner,id,true);editable(row,version);analysisOnly(row);
        if(longPlans.automaticallyRunning(id))throw new ConflictException("请先暂停自动分批，再手动修改。");
        var snapshot=adjustments.decode(row.adjustment);adjustments.assertCurrent(owner,snapshot);
        var merged=longPlans.merge(id,null,adjustments.parse(snapshot,row.draft),json(source),adjustments,snapshot);
        requireCoverage(row,merged);
        longPlans.complete(id);db.update("UPDATE ai_sessions SET draft_json=?,plan_coverage_issue_json=NULL,version=version+1 WHERE id=?",write(revision(merged,row.version+1)),id);return read(owner,id);
    }
    @Transactional public Session automateLongPlan(String owner,String id,long version,boolean enabled,boolean confirmed) {
        lock();var row=owned(owner,id,true);analysisOnly(row);
        if(longPlans.view(id)==null || row.applied!=null)throw new ConflictException("请先核对大纲并开启分批细化。");
        if(enabled){
            editable(row,version);
            if(!confirmed)throw new IllegalArgumentException("请确认自动分批的预算与每日额度。");
            if(!available())throw new AiFailure(AiFailure.Code.DISABLED,false);
        }
        longPlans.setAutomation(id,enabled);
        db.update("UPDATE ai_sessions SET version=version+1 WHERE id=?",id);
        return read(owner,id);
    }
    @Transactional public void queueAutomaticBatch() {
        lock();
        db.update("UPDATE ai_long_plans SET auto_state='PAUSED' WHERE auto_state='RUNNING' AND expires_at<=?",now());
        var limits=runtime.current().limits();
        if(!available() || db.queryForObject("SELECT COUNT(*) FROM ai_jobs WHERE state IN ('QUEUED','RUNNING')",Integer.class)>=limits.maxConcurrent()+limits.queueCapacity())return;
        var ready=db.query("""
            SELECT s.id,s.owner_id,s.version FROM ai_long_plans p
            JOIN ai_sessions s ON s.id=p.session_id JOIN users u ON u.id=s.owner_id
            WHERE p.auto_state='RUNNING' AND s.applied_json IS NULL AND u.enabled=true
              AND s.expires_at>? AND NOT EXISTS (
                SELECT 1 FROM ai_jobs j WHERE j.owner_id=s.owner_id AND j.state IN ('QUEUED','RUNNING')
              )
              AND p.expires_at>?
            ORDER BY p.created_at,s.id LIMIT 1
            """,(rs,n)->new AutomaticBatch(rs.getString(1),rs.getString(2),rs.getLong(3)),now(),now());
        if(ready.isEmpty())return;
        var next=ready.getFirst();
        String owner=next.owner();
        var quota=quotas.usage(owner);
        if(quota.paused() || quota.remaining()==0){
            longPlans.pauseAutomation(next.session());
            return;
        }
        try {
            enqueue(owner,next.session(),next.version(),"auto-batch-"+UUID.randomUUID(),"细化当前批次",Intent.BATCH,null,true);
        } catch(ConflictException | IllegalArgumentException rejected) {
            longPlans.pauseAutomation(next.session());
        }
    }
    /** External collaboration services join this same lock before read-only preflight or mutation. */
    Session verifyEditable(String owner,String id,long version){lock();var row=owned(owner,id,true);editable(row,version);analysisOnly(row);longPlans.assertOrdinaryEdit(id);return read(owner,id);}
    AiDrafts.Draft validateExternal(String owner,String id,String source){var row=owned(owner,id,false);var snapshot=adjustments.decode(row.adjustment);adjustments.assertCurrent(owner,snapshot);return adjustments.parse(snapshot,source);}
    boolean unfinishedOutline(String owner,String id){if(id==null)return false;var rows=db.query("SELECT outline_only FROM ai_sessions WHERE id=? AND owner_id=?",(r,n)->r.getBoolean(1),id,owner);var flow=longPlans.view(id);return !rows.isEmpty()&&(rows.getFirst()||flow!=null)&& (flow==null||!flow.complete());}
    @Transactional
    public void delete(String owner,String id,long version) {
        lock();var row=owned(owner,id,true);
        if(row.version!=version) throw new ConflictException("对话已变化，请刷新后删除。");
        if(db.queryForObject("SELECT COUNT(*) FROM ai_jobs WHERE session_id=? AND state IN ('QUEUED','RUNNING')",Integer.class,id)>0) throw new ConflictException("请求正在处理，暂不能删除。");
        db.update("DELETE FROM ai_sessions WHERE id=?",id);
    }
    @Transactional
    public Job enqueue(String owner,String id,long version,String operation,String message) {
        return enqueue(owner,id,version,operation,message,Intent.AUTO);
    }
    @Transactional
    public Job enqueue(String owner,String id,long version,String operation,String message,Intent requestedIntent) {
        return enqueue(owner,id,version,operation,message,requestedIntent,null);
    }
    @Transactional
    public Job enqueue(String owner,String id,long version,String operation,String message,Intent requestedIntent,AiPlanCoverage.Rule requestedCoverage) {
        return enqueue(owner,id,version,operation,message,requestedIntent,requestedCoverage,false);
    }

    private Job enqueue(String owner,String id,long version,String operation,String message,Intent requestedIntent,AiPlanCoverage.Rule requestedCoverage,boolean automatic) {
        Intent intent=requestedIntent==null?Intent.AUTO:requestedIntent;
        boolean natural=intent==Intent.CONVERSATION;
        if(!available()) throw new AiFailure(AiFailure.Code.DISABLED,false);
        if(message==null || message.isBlank() || message.length()>8000) throw new IllegalArgumentException("请缩短消息后重试。");
        if(operation==null || !operation.matches("[A-Za-z0-9._:-]{8,100}")) throw new IllegalArgumentException("请求标识无效。");
        lock();var policy=runtime.current();var limits=policy.limits();var row=owned(owner,id,true);
        var selected=requestedCoverage==null?null:AiPlanCoverage.validate(requestedCoverage);
        if(selected!=null && (!supportsCoverage(row) || !Set.of(Intent.GENERATE,Intent.REVISE,Intent.OUTLINE).contains(intent))) {
            throw new IllegalArgumentException("覆盖规则用于新建周期计划的草稿生成与修改。");
        }
        String fingerprint=hash(id+"\n"+version+"\n"+message+(intent==Intent.AUTO?"":"\n"+intent.name())+(selected==null?"":"\n"+write(selected)));
        var prior=db.query("SELECT id,state,error_code,fingerprint FROM ai_jobs WHERE owner_id=? AND operation_key=?",
            (r,n)->new String[]{r.getString(1),r.getString(2),r.getString(3),r.getString(4)},owner,operation);
        if(!prior.isEmpty()) { var first=prior.getFirst();if(!fingerprint.equals(first[3])) throw new ConflictException("同一请求标识不能用于不同内容。");return new Job(first[0],first[1],first[2]); }
        editable(row,version);
        var today=LocalDate.now(AiQuotaService.ZONE);
        var facts=memory(id);
        if(natural){
            if(row.review!=null) intent=Intent.DIALOGUE;
            else{
                facts=AiConversationMemory.update(facts,message,today);
                var action=AiConversationMemory.action(facts,row.mode,row.recommendedMode,message,lastProposal(id),row.draft!=null);
                intent=action.intent();
                if(row.mode==null && action.mode()!=null){
                    db.update("UPDATE ai_sessions SET selected_mode=? WHERE id=?",action.mode(),id);
                    row=owned(owner,id,true);
                }
                if(intent==Intent.GENERATE && supportsCoverage(row)){
                    selected=AiConversationMemory.delegatedCoverage(facts,message,today);
                    var generationRule=selected==null?coverage(row):selected;
                    if(generationRule!=null && AiPlanCoverage.expectedDays(generationRule)>=40) intent=Intent.OUTLINE;
                }
                if(intent==Intent.REVISE && supportsCoverage(row) && coverage(row)!=null)
                    selected=AiConversationMemory.reviseCoverage(coverage(row),facts);
            }
        }
        if(intent!=Intent.DIALOGUE&&intent!=Intent.BATCH)longPlans.assertOrdinaryEdit(id);
        if(intent==Intent.BATCH && !automatic && longPlans.automaticallyRunning(id))throw new ConflictException("自动分批正在运行，请先暂停。");
        if(intent==Intent.OUTLINE&&longPlans.view(id)!=null)throw new ConflictException("已有分批流程不能重新生成大纲，请保留已完成批次。");
        if(row.review!=null && intent!=Intent.AUTO && intent!=Intent.DIALOGUE)throw new IllegalArgumentException("复盘分析不能生成草稿。");
        if((intent==Intent.GENERATE||intent==Intent.REVISE||intent==Intent.OUTLINE||intent==Intent.BATCH) && row.mode==null)throw new IllegalArgumentException("请先选择规划模式。");
        if(intent==Intent.REVISE && row.draft==null)throw new IllegalArgumentException("请先准备草稿再修改。");
        // AUTO is the old-client protocol: do not introduce a note-editor requirement there.
        String notes=intent==Intent.AUTO?"":requirements(row);
        String nextNotes = natural || automatic || Set.of(
            "请细化本批内容，保持日期、标识和依赖不变。",
            "请根据需求笔记生成覆盖全部范围的简短大纲，待我分批细化。",
            "请根据需求笔记生成完整草稿供我核对。",
            "请根据当前需求修订草稿，保留未要求修改的内容。").contains(message)
            ? notes : notes.isBlank() ? message : notes + "\n" + message;
        if(intent!=Intent.AUTO && row.review==null && nextNotes.length()>8000)throw new IllegalArgumentException("需求笔记已满，请先整理并保存，尚未调用AI或扣次数。");
        adjustments.assertCurrent(owner,adjustments.decode(row.adjustment));
        if(db.queryForObject("SELECT COUNT(*) FROM ai_jobs WHERE owner_id=? AND state IN ('QUEUED','RUNNING')",Integer.class,owner)>0) throw new TooManyRequestsException("你已有一个 AI 请求正在处理，请在最近对话中等待结果。");
        if(db.queryForObject("SELECT COUNT(*) FROM ai_jobs WHERE session_id=?",Integer.class,id)>=100) throw new ConflictException("本次对话已达 100 轮，请保存草稿或新建对话。");
        if(db.queryForObject("SELECT COUNT(*) FROM ai_jobs WHERE state IN ('QUEUED','RUNNING')",Integer.class)>=limits.maxConcurrent()+limits.queueCapacity()) throw new AiFailure(AiFailure.Code.BUSY,false);
        var priorCoverage=coverage(row);
        var rule=selected==null?priorCoverage:selected;
        var issue=Objects.equals(rule,priorCoverage)?stored(row.coverageIssue,CoverageIssue.class):null;
        String context=intent==Intent.BATCH?longPlans.context(id,adjustments.parse(adjustments.decode(row.adjustment),row.draft),notes,message):context(row,message,intent,notes,limits.maxInputChars(),rule,issue,natural,facts,selected!=null && natural);
        if(intent==Intent.BATCH && rule!=null){
            var batchContext=(com.fasterxml.jackson.databind.node.ObjectNode)json(context);
            batchContext.set("planCoverage",mapper.valueToTree(rule));
            if(issue!=null)batchContext.set("planCoverageIssue",mapper.valueToTree(issue.report()));
            context=write(batchContext);
        }
        if(context.length()>limits.maxInputChars())throw new IllegalArgumentException("本批内容和需求超过AI上下文上限，请缩短笔记或手动细化；尚未调用或扣次数。");
        var reservation=quotas.reserve(owner,operation,fingerprint);
        if(!reservation.acquired()) throw new ConflictException("该请求已经处理，不能重复调用模型。");
        String job=UUID.randomUUID().toString();
        db.update("INSERT INTO ai_jobs(id,session_id,owner_id,operation_key,fingerprint,reservation_id,state,user_message,context_json,created_at,updated_at,request_intent) VALUES (?,?,?,?,?,?,'QUEUED',?,?,?,?,?)",job,id,owner,operation,fingerprint,reservation.id(),message,context,now(),now(),intent.name());
        db.update("UPDATE ai_jobs SET runtime_input_chars=?,runtime_output_tokens=?,runtime_total_output_tokens=?,runtime_timeout_seconds=?,runtime_version=? WHERE id=?",limits.maxInputChars(),limits.maxOutputTokens(),limits.totalOutputTokens(),limits.timeoutSeconds(),policy.version(),job);
        if(intent==Intent.BATCH)longPlans.reserve(id,job);
        db.update("UPDATE ai_sessions SET requirements_text=?,plan_coverage_json=?,plan_coverage_issue_json=?,version=version+1 WHERE id=?",
            intent==Intent.AUTO?row.requirements:row.review==null?nextNotes:notes,rule==null?null:write(rule),issue==null?null:write(issue),id);
        if(natural && row.review==null)db.update("UPDATE ai_sessions SET planning_memory_json=? WHERE id=?",write(facts),id);
        return new Job(job,"QUEUED",null);
    }
    private static boolean supportsFollowUp(Row row, Intent intent) {
        return row.review == null && (intent == Intent.DIALOGUE || intent == Intent.GENERATE || intent == Intent.REVISE);
    }
    private static boolean supportsPlanWorkdays(Row row,Intent intent,AiPlanCoverage.Rule rule) {
        return (intent==Intent.GENERATE || intent==Intent.OUTLINE && rule!=null) && supportsCoverage(row) && row.draft==null;
    }
    private static boolean supportsPlanOverview(Row row,Intent intent) {
        return supportsCoverage(row) && (intent==Intent.GENERATE || intent==Intent.REVISE || intent==Intent.OUTLINE);
    }
    private FollowUp savedFollowUp(String raw) {
        return raw == null ? null : parseFollowUp(json(raw));
    }
    private static FollowUp parseFollowUp(JsonNode node) {
        if (!node.isObject() || node.size() != 2 || !node.path("question").isTextual()) return null;
        String question = node.path("question").textValue().strip();
        JsonNode options = node.path("options");
        if (question.isEmpty() || question.length() > 160 || !options.isArray() || options.size() < 2 || options.size() > 4) return null;
        List<String> labels = new ArrayList<>();
        Set<String> distinct = new HashSet<>();
        for (JsonNode option : options) {
            if (!option.isTextual()) return null;
            String label = option.textValue().strip();
            if (label.isEmpty() || label.length() > 80 || !distinct.add(label.toLowerCase(Locale.ROOT))) return null;
            labels.add(label);
        }
        return new FollowUp(question, List.copyOf(labels));
    }
    private String context(Row row,String message,Intent intent,String notes,int maxInputChars,AiPlanCoverage.Rule rule,CoverageIssue issue,
                           boolean natural,AiConversationMemory.Facts facts,boolean delegated) {
        var history=db.query("SELECT user_message,reply_text,follow_up_json FROM ai_jobs WHERE session_id=? AND state='SUCCEEDED' AND request_intent<>'BATCH' ORDER BY created_at DESC,id DESC LIMIT 6",
            (r,n)->{
                String assistant = r.getString(2);
                var followUp = savedFollowUp(r.getString(3));
                if (followUp != null) assistant += "\n追问：" + followUp.question();
                return Map.of("user",r.getString(1),"assistant",assistant);
            },row.id);
        var turns=new ArrayList<>(history);Collections.reverse(turns);
        Map<String,Object> context=new LinkedHashMap<>();context.put("today",LocalDate.now(AiQuotaService.ZONE).toString());context.put("selectedMode",row.mode);context.put("currentDraft",row.draft==null?null:json(row.draft));context.put("history",turns);context.put("message",message);
        context.put("requestIntent",intent.name());context.put("requirements",notes);
        if (natural && row.review==null) {
            context.put("planningMemory",facts);
            context.put("clarificationsRemaining",2-facts.clarifications());
            if(delegated)context.put("planningAssumptions","用户委托安排。请明确列出本次采用的具体起止、周频率、每日上限和休息日。若用户只说上旬、中旬、下旬，具体结束日期属于可修改的假设。");
            if(intent==Intent.DIALOGUE && row.adjustment==null && row.draft!=null) {
                var draft=adjustments.parse(null,row.draft);
                context.put("currentDraft",Map.of("title",draft.title(),"mode",draft.mode(),"itemCount",draft.items().size()));
            }
        }
        if (supportsFollowUp(row, intent) && (!natural || facts.clarifications()<2)) context.put("interactiveFollowUp", true);
        if (row.review==null && row.title==null) context.put("needConversationTitle",true);
        if (supportsPlanWorkdays(row,intent,rule)) context.put("planWorkdayNumbers",true);
        if (supportsPlanOverview(row,intent)) context.put("planOverviewRequested",true);
        if(rule!=null && intent!=Intent.DIALOGUE) {
            context.put("planCoverage",rule);
            if(issue!=null)context.put("planCoverageIssue",issue.report());
        }
        context.put("conversationStartedOn",db.queryForObject("SELECT created_at FROM ai_sessions WHERE id=?",Timestamp.class,row.id).toInstant().atZone(AiQuotaService.ZONE).toLocalDate().toString());
        var snapshot=adjustments.decode(row.adjustment);
        if(snapshot!=null) {
            context.put("intent","ADJUST_EXISTING");context.put("existingItemIds",snapshot.items().keySet());context.put("existingStageIds",snapshot.stages().keySet());context.put("protectedItemIds",snapshot.protectedItems());
            if(row.draft==null) context.put("currentDraft",snapshot.original());
        }
        if(row.review!=null){context.put("intent","REVIEW_ANALYSIS");context.put("review",json(row.review));}
        String result=write(context);
        while(result.length()>maxInputChars && !turns.isEmpty()) { turns.removeFirst();result=write(context); }
        if(result.length()>maxInputChars) throw new IllegalArgumentException("消息和草稿超过当前 AI 上下文限制，请手动编辑或缩短内容后重试。");
        return result;
    }
    @Transactional
    public Work claim() {
        lock();
        if(!available() || db.queryForObject("SELECT COUNT(*) FROM ai_jobs WHERE state='RUNNING'",Integer.class)>=runtime.current().limits().maxConcurrent()) return null;
        var ids=db.query("SELECT id FROM ai_jobs WHERE state='QUEUED' ORDER BY created_at,id LIMIT 1",(r,n)->r.getString(1));if(ids.isEmpty()) return null;
        var id=ids.getFirst();var policy=runtime.current();var limits=policy.limits();
        db.update("UPDATE ai_jobs SET runtime_input_chars=?,runtime_output_tokens=?,runtime_total_output_tokens=?,runtime_timeout_seconds=?,runtime_version=? WHERE id=? AND runtime_version IS NULL",limits.maxInputChars(),limits.maxOutputTokens(),limits.totalOutputTokens(),limits.timeoutSeconds(),policy.version(),id);
        var work=work(id);
        db.update("UPDATE ai_jobs SET state='RUNNING',updated_at=? WHERE id=?",now(),work.id);return work;
    }
    boolean runnable(Work work){return work.intent!=Intent.BATCH||longPlans.runnable(work.sessionId);}
    @Transactional
    public Work downgradeToOutline(Work work) {
        if(work.intent!=Intent.GENERATE || !("PLAN".equals(work.mode) || "ROUTE".equals(work.mode)))return null;
        lock();var row=owned(work.owner,work.sessionId,true);
        var original=(com.fasterxml.jackson.databind.node.ObjectNode)json(work.context);
        if(row.draft!=null || row.review!=null || row.adjustment!=null)return null;
        original.put("requestIntent",Intent.OUTLINE.name());
        String encoded=write(original);
        return new Work(work.id,work.owner,work.sessionId,work.reservation,encoded,work.mode,Intent.OUTLINE,work.limits);
    }
    private Work work(String id) {var fallback=runtime.current().limits();return db.queryForObject("SELECT j.id,j.owner_id,j.session_id,j.reservation_id,j.context_json,s.selected_mode,j.request_intent,j.runtime_input_chars,j.runtime_output_tokens,j.runtime_total_output_tokens,j.runtime_timeout_seconds FROM ai_jobs j JOIN ai_sessions s ON s.id=j.session_id WHERE j.id=?",(r,n)->new Work(r.getString(1),r.getString(2),r.getString(3),r.getString(4),r.getString(5),r.getString(6),Intent.valueOf(r.getString(7)),r.getObject(8)==null?fallback:new AiRuntimePolicy.Limits(fallback.maxConcurrent(),fallback.queueCapacity(),r.getInt(8),r.getInt(9),r.getInt(10),r.getInt(11))),id); }
    @Transactional
    public void succeed(Work work,AiProvider.Result result) {
        lock();var row=owned(work.owner,work.sessionId,true);
        if(work.intent==Intent.DIALOGUE && row.review==null){
            var dialogue=AiOutputText.dialogue(mapper,result.text());
            completeReply(work,row,result,dialogue.options(),dialogue.body(),recommendation(dialogue.options()),null);
            return;
        }
        boolean legacy=work.intent==Intent.AUTO || row.review!=null;
        var output=readEnvelope(result.text(),legacy);
        var recommended=recommendation(output);
        if(legacy && recommended==null && !output.path("recommendedMode").isNull()){
            throw AiFailure.validation(AiFailure.Reason.ENVELOPE_INVALID,"$.recommendedMode","推荐模式未使用有效的规划类型。");
        }
        var draft=validatedDraft(work,row,output.get("draft"));
        String body=replyBody(output.path("message"));
        if(body==null){
            if(legacy || draft==null)throw AiFailure.validation(AiFailure.Reason.ENVELOPE_INVALID,"$.message","模型没有返回可读的回复正文。");
            body="草稿已生成，请核对后再确认。";
        }
        completeReply(work,row,result,output,body,recommended,draft);
    }
    private JsonNode readEnvelope(String source,boolean legacy) {
        JsonNode output;
        try { output=json(source); }
        catch (AiFailure invalid) {
            throw AiFailure.validation(AiFailure.Reason.JSON_INVALID,"$","模型返回的草稿回复无法按 JSON 读取。");
        }
        if(output==null || !output.isObject())throw AiFailure.validation(AiFailure.Reason.ENVELOPE_INVALID,"$","草稿回复需要是一个 JSON 对象。");
        if(!output.has("draft"))throw AiFailure.validation(AiFailure.Reason.ENVELOPE_INVALID,"$.draft","模型回复缺少草稿字段。");
        if(legacy && !output.has("recommendedMode")){
            throw AiFailure.validation(AiFailure.Reason.ENVELOPE_INVALID,"$.recommendedMode","模型回复缺少推荐模式字段。");
        }
        var fields=output.fieldNames();
        while(fields.hasNext()){
            if(!Set.of("message","recommendedMode","draft","followUp","conversationTitle","planOverview").contains(fields.next())){
                throw AiFailure.validation(AiFailure.Reason.ENVELOPE_INVALID,"$","草稿回复带有无法识别的外层字段。");
            }
        }
        return output;
    }
    private static String replyBody(JsonNode node){
        return node.isTextual()&&!node.textValue().isBlank()&&node.textValue().length()<=4000?node.textValue():null;
    }
    private static String recommendation(JsonNode output){
        var value=output.path("recommendedMode");
        if(!value.isTextual())return null;
        try{return AiDrafts.Mode.valueOf(value.textValue()).name();}
        catch(IllegalArgumentException invalid){return null;}
    }
    private AiDrafts.Draft validatedDraft(Work work,Row row,JsonNode candidate) {
        var rule=coverage(row);
        AiDrafts.Draft draft;
        try {
            var snapshot = adjustments.decode(row.adjustment);
            if (work.intent == Intent.BATCH) {
                draft = longPlans.merge(row.id, work.id, adjustments.parse(snapshot,row.draft), candidate, adjustments, snapshot);
            } else if (work.intent == Intent.DIALOGUE || candidate.isNull()) {
                draft = null;
            } else {
                if(snapshot==null && row.review==null && work.intent!=Intent.AUTO){
                    candidate=AiModelDraft.fill(candidate,work.mode,rule,row.draft==null);
                }
                if (supportsPlanWorkdays(row,work.intent,rule)) candidate=AiPlanCalendar.resolve(candidate,rule!=null);
                if (rule!=null && "PLAN".equals(candidate.path("mode").asText())) {
                    var proposed=AiDrafts.parseCoverageCandidate(write(candidate),mapper,validator);
                    var report=AiPlanCoverage.evaluate(rule,proposed);
                    if(!report.complete()) throw new AiPlanCoverage.Mismatch(report);
                }
                draft = adjustments.parse(snapshot, write(candidate));
            }
        } catch (AiFailure invalid) {
            if (invalid.reason() == AiFailure.Reason.DRAFT_INVALID) throw invalid;
            throw AiFailure.invalidDraft("请检查草稿字段是否齐全、日期和用时类型是否正确，以及事项与阶段标识是否有效。");
        } catch (IllegalArgumentException invalid) {
            throw AiFailure.invalidDraft("请检查周期、事项及依赖是否满足已确认的规划模式。");
        }
        if(row.review!=null&&draft!=null)throw AiFailure.validation(AiFailure.Reason.ENVELOPE_INVALID,"$.draft","复盘回复返回了不适用的规划草稿。");
        if(draft!=null && (work.mode==null || !draft.mode().name().equals(work.mode))) {
            throw AiFailure.validation(AiFailure.Reason.MODE_MISMATCH,"$.draft.mode","模型返回的草稿与已选规划模式不同。");
        }
        if(draft!=null && rule!=null && work.intent==Intent.BATCH) {
            var report=AiPlanCoverage.evaluate(rule,draft);
            if(!report.complete()) throw new AiPlanCoverage.Mismatch(report);
        }
        return draft;
    }
    private void completeReply(Work work,Row row,AiProvider.Result result,JsonNode output,String body,String recommendation,AiDrafts.Draft draft){
        if(!"RUNNING".equals(db.queryForObject("SELECT state FROM ai_jobs WHERE id=?",String.class,work.id))) return;
        if(work.intent==Intent.BATCH)longPlans.complete(row.id);
        var titleNode=output.path("conversationTitle");
        String suggestion=row.review==null && titleNode.isTextual()?oneLine(titleNode.textValue()):"";
        String autoTitle=suggestion.isEmpty()||suggestion.length()>80?null:suggestion;
        db.update("UPDATE ai_sessions SET recommended_mode=?,draft_json=?,conversation_title=COALESCE(conversation_title,?),version=version+1 WHERE id=?",
            recommendation,draft==null?row.draft:write(revision(draft,row.version+1)),autoTitle,row.id);
        if(draft!=null && work.intent!=Intent.BATCH) {
            var overview=supportsPlanOverview(row,work.intent)?AiPlanOverview.fromReply(output.path("planOverview"),draft):null;
            db.update("UPDATE ai_sessions SET plan_overview_json=? WHERE id=?",overview==null?null:write(overview),row.id);
        }
        if(draft!=null)db.update("UPDATE ai_sessions SET plan_coverage_issue_json=NULL WHERE id=?",row.id);
        if(draft!=null && work.intent!=Intent.BATCH)db.update("UPDATE ai_sessions SET outline_only=? WHERE id=?",work.intent==Intent.OUTLINE,row.id);
        var original=json(work.context);
        var remaining=original.path("clarificationsRemaining");
        var followUp = draft == null && supportsFollowUp(row, work.intent) && remaining.asInt(2)>0 ? parseFollowUp(output.path("followUp")) : null;
        if(followUp!=null && !remaining.isMissingNode()) db.update("UPDATE ai_sessions SET planning_memory_json=? WHERE id=?",
            write(memory(row.id).withClarification()),row.id);
        db.update("UPDATE ai_jobs SET state='SUCCEEDED',context_json=NULL,reply_text=?,follow_up_json=?,input_tokens=?,output_tokens=?,updated_at=? WHERE id=?",
            body,followUp==null?null:write(followUp),result.inputTokens(),result.outputTokens(),now(),work.id);
        usageMetadata(work,"SUCCEEDED",null,result.inputTokens(),result.outputTokens());
        quotas.settle(work.owner,work.reservation,"SUCCEEDED");
    }
    @Transactional public void retainReadableReply(Work work,AiProvider.Result result){
        if(result==null||result.text()==null||result.text().length()>128000)return;
        JsonNode value;
        try{value=json(AiOutputText.unwrap(result.text()));}catch(AiFailure invalid){return;}
        if(!value.isObject()||!value.path("message").isTextual()||value.path("message").asText().isBlank()||value.path("message").asText().length()>4000)return;
        // Text is displayed escaped as untrusted prose, never interpreted as a validated draft.
        db.update("UPDATE ai_jobs SET reply_text=? WHERE id=? AND owner_id=? AND state='RUNNING'",value.path("message").asText(),work.id,work.owner);
    }
    @Transactional
    public void failCoverage(Work work,AiFailure failure,AiPlanCoverage.Report report) {
        lock();
        String state=db.queryForObject("SELECT state FROM ai_jobs WHERE id=?",String.class,work.id);
        if(!"RUNNING".equals(state)) return;
        var row=owned(work.owner,work.sessionId,true);
        db.update("UPDATE ai_sessions SET plan_coverage_issue_json=? WHERE id=?",write(new CoverageIssue(work.intent,report)),row.id);
        fail(work,failure);
    }
    @Transactional
    public void fail(Work work,AiFailure failure) {
        lock();String state=db.queryForObject("SELECT state FROM ai_jobs WHERE id=?",String.class,work.id);
        if(!"RUNNING".equals(state) && !"QUEUED".equals(state)) return;
        db.update("UPDATE ai_jobs SET state=?,context_json=NULL,error_code=?,updated_at=? WHERE id=?",failure.uncertain()?"UNKNOWN":"FAILED",failure.code().name(),now(),work.id);
        if(work.intent==Intent.BATCH)longPlans.pauseAutomation(work.sessionId);
        db.update("UPDATE ai_sessions SET version=version+1 WHERE id=?",work.sessionId);
        usageMetadata(work,failure.uncertain()?"UNKNOWN":"FAILED",failure.code().name(),null,null);
        quotas.settle(work.owner,work.reservation,failure.uncertain()?"UNKNOWN":"RELEASED");
    }
    private void usageMetadata(Work work,String state,String code,Long input,Long output) {
        var attempts=db.queryForMap("SELECT COUNT(*) AS n,COUNT(input_tokens) AS known,COALESCE(SUM(input_tokens),0) AS ins,COALESCE(SUM(output_tokens),0) AS outs FROM ai_job_attempts WHERE job_id=?",work.id);
        boolean complete=input!=null && output!=null;
        if(((Number)attempts.get("n")).longValue()>0){
            complete=((Number)attempts.get("known")).longValue()==((Number)attempts.get("n")).longValue();
            input=((Number)attempts.get("known")).longValue()>0?((Number)attempts.get("ins")).longValue():null;
            output=input==null?null:((Number)attempts.get("outs")).longValue();
        }
        var created=db.queryForObject("SELECT created_at FROM ai_jobs WHERE id=?",Timestamp.class,work.id).toInstant();
        var completed=Instant.now();
        db.update("UPDATE ai_quota_requests SET terminal_state=?,failure_code=?,input_tokens=?,output_tokens=?,token_usage_complete=?,completed_at=?,duration_ms=? WHERE id=? AND owner_id=?",
            state,code,input,output,complete,Timestamp.from(completed),Math.max(0,Duration.between(created,completed).toMillis()),work.reservation,work.owner);
    }
    @Transactional
    public void maintain() {
        lock();
        var stale=db.query("SELECT id,updated_at,runtime_timeout_seconds FROM ai_jobs WHERE state='RUNNING'",(r,n)->new Object[]{r.getString(1),r.getTimestamp(2).toInstant(),r.getObject(3)}).stream().filter(r->((Instant)r[1]).isBefore(Instant.now().minusSeconds((r[2]==null?120:((Number)r[2]).longValue())+30))).map(r->(String)r[0]).toList();
        for(String id:stale) fail(work(id),new AiFailure(AiFailure.Code.TIMEOUT,true));
        if(!available()) for(String id:db.query("SELECT id FROM ai_jobs WHERE state='QUEUED'",(r,n)->r.getString(1))) fail(work(id),new AiFailure(AiFailure.Code.DISABLED,false));
        db.update("DELETE FROM ai_sessions WHERE expires_at<? AND id NOT IN (SELECT session_id FROM ai_jobs WHERE state IN ('QUEUED','RUNNING'))",now());
        // Bounded cleanup. Expired/deleted conversations cannot be replayed; current quota is untouched.
        var expired=db.query("SELECT id FROM ai_quota_requests WHERE quota_day<? AND id NOT IN (SELECT reservation_id FROM ai_jobs) LIMIT 200",
            (r,n)->r.getString(1),LocalDate.now(AiQuotaService.ZONE).minusDays(90));
        for(String id:expired) db.update("DELETE FROM ai_quota_requests WHERE id=?",id);
    }
    private static AiDrafts.Draft revision(AiDrafts.Draft d,long revision) { return new AiDrafts.Draft(1,d.mode(),revision,d.title(),d.startDate(),d.endDate(),d.restDays(),d.stages(),d.items()); }
    private void analysisOnly(Row row){if(row.review!=null)throw new ConflictException("复盘分析只提供建议，不能从此会话生成或修改计划。周节奏调整须另开已有对象调整并重新预览确认。");}
    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ) public Session createReview(String owner,ReflectionDtos.Analyse r){
        if(!r.consent())throw new IllegalArgumentException("请先核对预览并同意将本次选中的汇总和文字发送给DeepSeek。");
        lock();var preview=reflections.preview(owner,r.kind(),r.start(),r.includeNotes(),r.relatedMode(),r.relatedId());
        if(!MessageDigest.isEqual(preview.fingerprint().getBytes(StandardCharsets.US_ASCII),r.fingerprint().getBytes(StandardCharsets.US_ASCII)))throw new ConflictException("复盘数据已变化，请重新预览后再同意；尚未调用AI或扣次数。");
        var session=create(owner,null,true);db.update("update ai_sessions set review_context_json=? where id=?",preview.contentJson(),session.id());return read(owner,session.id());
    }
    @Transactional(readOnly=true) public List<Map<String,Object>> reviewList(String owner){
        enabledUser(owner);return db.query("select id,version,created_at,expires_at,review_context_json from ai_sessions where owner_id=? and review_context_json is not null and expires_at>? order by created_at desc,id limit 20",(r,n)->{
            JsonNode review=json(r.getString(5));return Map.<String,Object>of("id",r.getString(1),"version",r.getLong(2),"createdAt",r.getTimestamp(3).toInstant(),"expiresAt",r.getTimestamp(4).toInstant(),"kind",review.path("kind").asText(),"start",review.path("facts").path("start").asText());},owner,now());
    }
    private JsonNode json(String source) { try { return mapper.copy().enable(com.fasterxml.jackson.core.JsonParser.Feature.STRICT_DUPLICATE_DETECTION,com.fasterxml.jackson.core.JsonParser.Feature.AUTO_CLOSE_SOURCE).enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).readTree(source); } catch(Exception invalid) { throw new AiFailure(AiFailure.Code.INVALID_OUTPUT); } }
    private String write(Object value) { try{return mapper.writeValueAsString(value);}catch(Exception invalid){throw new AiFailure(AiFailure.Code.INVALID_OUTPUT);} }
    private static String hash(String source) { try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(source.getBytes(StandardCharsets.UTF_8)));}catch(Exception impossible){throw new IllegalStateException("SHA-256 unavailable");} }
    private static Timestamp now() { return Timestamp.from(Instant.now()); }
}
