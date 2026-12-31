package com.oyts.planplatform.ai;

import com.fasterxml.jackson.databind.*;
import com.oyts.planplatform.auth.*;
import com.oyts.planplatform.common.*;
import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.jdbc.core.JdbcTemplate;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@SpringBootTest(properties={"app.ai.enabled=true","app.ai.api-key-file=/synthetic","app.ai.worker-enabled=false"})
class AiIntentIntegrationTest {
    @Autowired AiConversationService ai;@Autowired AiQuotaService quotas;@Autowired AiAttempts attempts;@Autowired AiProperties config;
    @Autowired UserAccountRepository users;@Autowired JdbcTemplate db;@Autowired ObjectMapper json;
    @MockBean AiProvider provider;String owner,other;
    String user(){return users.saveAndFlush(new UserAccount("intent-"+UUID.randomUUID()+"@example.test","unused-hash","意图合成验收")).getId();}
    @BeforeEach void setup(){db.update("DELETE FROM ai_sessions");db.update("DELETE FROM ai_quota_audit");db.update("DELETE FROM ai_quota_requests");db.update("DELETE FROM ai_user_quota");db.update("UPDATE ai_quota_policy SET daily_limit=0,version=0 WHERE id=1");owner=user();other=user();quotas.changePolicy(owner,100,0);reset(provider);}
    @AfterEach void clean(){db.update("DELETE FROM ai_sessions");}
    String reply(String draft){return "{\"message\":\"请核对建议，尚未创建真实计划。\",\"recommendedMode\":null,\"draft\":"+draft+"}";}
    AiConversationService.Session send(AiConversationService.Session s,String text,AiConversationService.Intent intent,String output){
        return send(s,text,intent,output,null);
    }
    AiConversationService.Session send(AiConversationService.Session s,String text,AiConversationService.Intent intent,String output,AiPlanCoverage.Rule coverage){
        when(provider.generate(any())).thenReturn(new AiProvider.Result(output,100,200));
        ai.enqueue(owner,s.id(),s.version(),UUID.randomUUID().toString(),text,intent,coverage);
        var w=ai.claim();assertNotNull(w);
        try(var guard=new AiExecutionGuard(1,0)){var runner=new AiJobRunner(ai,provider,guard,config,attempts,false,true);try{runner.run(w);}finally{runner.close();}}
        return ai.read(owner,s.id());
    }
    String draft(AiDrafts.Mode mode)throws Exception{
        LocalDate from=LocalDate.of(2026,10,20),to=from.plusMonths(2);
        return json.writeValueAsString(new AiDrafts.Draft(1,mode,0,"合成规划",mode==AiDrafts.Mode.PLAN?from:null,mode==AiDrafts.Mode.PLAN?to:null,
            mode==AiDrafts.Mode.PLAN?List.of(7):List.of(),mode==AiDrafts.Mode.ROUTE?List.of(new AiDrafts.Stage("s1","基础")):List.of(),
            List.of(new AiDrafts.Item("one","第一步","仅用于合成测试",mode==AiDrafts.Mode.ROUTE?null:from,mode==AiDrafts.Mode.PLAN?120:30,mode==AiDrafts.Mode.ROUTE?"s1":null,List.of()))));
    }
    @Test void naturalConversationRoutesExplicitIntentWithoutTreatingAdviceOrProhibitionAsConsent(){
        var today=LocalDate.of(2026,12,31);
        var facts=AiConversationMemory.update(AiConversationMemory.empty(),
            "我要学习申论和行测，应对2027年3月中旬的考试，每周学习五天，每天半小时，剩下的你帮我安排",today);
        assertEquals("申论和行测",facts.goal());
        var rule=AiConversationMemory.delegatedCoverage(facts,"剩下的你帮我安排",today);
        assertEquals(LocalDate.of(2027,3,15),rule.endDate());
        assertEquals(5,rule.weeklyDays());
        assertEquals(30,rule.dailyMinutes());
        assertTrue(AiPlanCoverage.expectedDays(rule)>=40);
        var proposed="是否为你生成计划？";
        for(var text:List.of("好的，生成吧","我确认","就按照这个来","可以，开始安排","开始生成","直接生成吧")){
            assertEquals(AiConversationService.Intent.GENERATE,AiConversationMemory.action(facts,"PLAN",null,text,proposed,false).intent(),text);
        }
        for(var text:List.of("暂不生成计划","能不能先不帮我安排","我想知道怎么生成计划","我确认")){
            assertEquals(AiConversationService.Intent.DIALOGUE,AiConversationMemory.action(facts,"PLAN",null,text,null,false).intent(),text);
        }
        for(var text:List.of("周末不要安排","第三周任务太多了")){
            assertEquals(AiConversationService.Intent.REVISE,AiConversationMemory.action(facts,"PLAN",null,text,null,true).intent(),text);
        }
        facts=AiConversationMemory.update(facts,"每天改为45分钟，每周改成四天",today);
        assertEquals(4,facts.weeklyDays());
        assertEquals(45,facts.dailyMinutes());
        assertEquals(30,AiConversationMemory.update(facts,"一次半个小时",today).dailyMinutes());
    }

    @Test void fiftyNaturalTurnsKeepManualNotesAndLatestFactsWithBoundedContext(){
        var s=ai.create(owner,null,true);
        s=ai.saveRequirements(owner,s.id(),s.version(),"手工笔记：周末做完整复盘。");
        s=send(s,"我要学习申论和行测，每周学习五天，每天半小时",AiConversationService.Intent.CONVERSATION,"可以先看看题型。");
        for(int i=0;i<49;i++){
            s=send(s,"题型讨论 "+i,AiConversationService.Intent.CONVERSATION,"可以先从基础题练习。");
        }
        assertEquals(50,s.turns().size());
        s=send(s,"每天改为45分钟，每周改成四天",AiConversationService.Intent.CONVERSATION,"收到，已按新节奏讨论。");
        assertEquals(51,s.turns().size());
        assertEquals("手工笔记：周末做完整复盘。",s.requirementsText());
        assertEquals("申论和行测",s.conversationFacts().goal());
        assertEquals(4,s.conversationFacts().weeklyDays());
        assertEquals(45,s.conversationFacts().dailyMinutes());
        assertNull(s.draft());
    }
    @Test void dialogueCannotOverwriteDraftEvenIfModelSendsOne()throws Exception{
        var s=ai.create(owner,AiDrafts.Mode.TODO,true);s=ai.saveDraft(owner,s.id(),s.version(),draft(AiDrafts.Mode.TODO));var original=s.draft();
        s=send(s,"先讨论，不要修改草稿",AiConversationService.Intent.DIALOGUE,reply("{\"invalid\":true}"));
        assertEquals(original,s.draft());assertEquals("SUCCEEDED",s.turns().getLast().state());assertNull(s.recommendedMode());verify(provider,times(1)).generate(any());
    }
    @ParameterizedTest @ValueSource(strings={
        "先整理手边能马上开始的两项练习。",
        "{\"message\":\"先整理手边能马上开始的两项练习。\",\"recommendedMode\":\"周期计划\",\"extra\":true,\"followUp\":{\"question\":\"先练什么？\",\"options\":[\"一项\"]}}",
        "{\"message\":\"先整理手边能马上开始的两项练习。\",\"followUp\":{\"options\":["
    })
    void ordinaryDialogueAcceptsReadableBodyAndIgnoresInvalidMetadata(String output) {
        var session=ai.create(owner,null,true);
        var updated=send(session,"哪些练习现在能开始？",AiConversationService.Intent.DIALOGUE,output);
        var last=updated.turns().getLast();
        assertEquals("SUCCEEDED",last.state());
        assertEquals("先整理手边能马上开始的两项练习。",last.reply());
        assertNull(last.followUp());
        assertNull(updated.recommendedMode());
        assertNull(updated.draft());
        assertEquals(1,last.diagnostic().attempts());
        assertEquals(1,quotas.usage(owner).used());
        verify(provider,times(1)).generate(any());
    }
    @Test void validChoiceSurvivesAnInvalidRecommendation() {
        var session=ai.create(owner,null,true);
        var updated=send(session,"先讨论练习方向",AiConversationService.Intent.DIALOGUE,"""
            {"message":"先确定方向。","recommendedMode":"周期计划","followUp":{"question":"先练什么？","options":["写作","阅读"]}}
            """);
        assertNull(updated.recommendedMode());
        assertEquals(List.of("写作","阅读"),updated.turns().getLast().followUp().options());
    }
    @Test void keepsGuidedQuestionWithItsTurnAndIncludesItInLaterContext() throws Exception {
        var session = ai.create(owner, null, true);
        session = send(session, "每晚复习半小时，练习重点还没定", AiConversationService.Intent.DIALOGUE, """
            {"message":"可以先确定练习重点。","recommendedMode":"ROUTE","draft":null,
             "followUp":{"question":"先练什么？","options":["听力","口语","阅读","写作"]}}
            """);
        var followUp = ai.read(owner, session.id()).turns().getLast().followUp();
        assertNotNull(followUp);
        assertEquals(List.of("听力", "口语", "阅读", "写作"), followUp.options());
        assertNull(session.mode());
        assertNull(session.applied());
        ai.enqueue(owner, session.id(), session.version(), "custom-reply", "我想先练面试口语。", AiConversationService.Intent.DIALOGUE);
        var work = ai.claim();
        var context = json.readTree(work.context());
        assertTrue(context.path("interactiveFollowUp").asBoolean());
        assertTrue(context.path("history").path(0).path("assistant").asText().contains("先练什么？"));
        ai.succeed(work, new AiProvider.Result("""
            {"message":"可以从自我介绍开始。","recommendedMode":"ROUTE","draft":null,
             "followUp":{"question":"怎么练？","options":["重复","  重复  "]}}
            """, 100, 200));
        var updated = ai.read(owner, session.id());
        assertEquals("SUCCEEDED", updated.turns().getLast().state());
        assertNull(updated.turns().getLast().followUp());
        assertEquals(followUp, updated.turns().getFirst().followUp());
        assertNull(updated.draft());
        assertNull(updated.applied());
    }
    @ParameterizedTest @ValueSource(booleans={false,true})
    void resolvesAllThirtyWorkdaysForSixWeekPreviewWithoutCreatingAPlan(boolean compact) throws Exception {
        var session = ai.create(owner, AiDrafts.Mode.PLAN, true);
        String notes = "2026-12-23 至 2027-02-02 每个工作日学习，周六周日休息。";
        session = ai.saveRequirements(owner,session.id(),session.version(),notes);
        var draft = json.createObjectNode();
        if (compact) draft.put("format","PLAN_COMPACT_V1");
        else draft.put("schemaVersion",1);
        draft.put("mode","PLAN").put("title","六周实践")
            .put("startDate","2026-12-23").put("endDate","2027-02-02");
        draft.putArray("restDays").add(6).add(7);
        var items = draft.putArray("items");
        for (int day = 1; day <= 30; day++) {
            if (compact) {
                var item = items.addArray();
                if (day == 1) item.add("2026-12-23");
                else item.add(day);
                item.add("第" + day + "次实践").add(210);
                if (day == 1) item.add("阅读并练习");
            } else {
                var item = items.addObject().put("localId","day-" + day).put("title","第" + day + "次实践").put("plannedMinutes",210);
                if (day == 1) item.put("dueDate","2026-12-23");
                else item.put("workday",day);
            }
        }
        var complete = send(session,"请根据需求笔记生成完整草稿供我核对。", AiConversationService.Intent.GENERATE, reply(json.writeValueAsString(draft)));
        assertEquals("SUCCEEDED",complete.turns().getLast().state());
        assertEquals(notes,complete.requirementsText());
        assertNull(complete.applied());
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM plans WHERE owner_id=?",Integer.class,owner));
        var actual = complete.draft().items().stream().map(AiDrafts.Item::dueDate).toList();
        var expected = LocalDate.parse("2026-12-23").datesUntil(LocalDate.parse("2027-02-03"))
            .filter(day -> day.getDayOfWeek().getValue() < 6).toList();
        assertEquals(expected,actual);
        assertTrue(complete.draft().items().stream().allMatch(item -> item.plannedMinutes() == 210));
        verify(provider).generate(argThat(request -> request.message().contains("\"planWorkdayNumbers\":true")));
    }
    @Test void compactDateOnRestDayStaysInvalidAndExposesOnlyTheValidationHint() {
        var session = ai.create(owner, AiDrafts.Mode.PLAN, true);
        var rejected = send(session,"合成练习周六休息",AiConversationService.Intent.GENERATE,reply("""
            {"format":"PLAN_COMPACT_V1","mode":"PLAN","title":"合成练习","startDate":"2026-12-23",
            "endDate":"2027-02-02","restDays":[6,7],"items":[["2026-12-26","演示",210]]}
            """));
        assertNull(rejected.draft());
        assertEquals("FAILED",rejected.turns().getLast().state());
        assertEquals("第1项落在休息日，请安排在周期内的工作日。",rejected.turns().getLast().diagnostic().details().getLast().validationHint());
        assertEquals(0,quotas.usage(owner).used());
    }
    @Test void coverageReportsMissingDaysRestDaysAndDailyTotalsBeforeSaving() {
        var plan=ai.create(owner,AiDrafts.Mode.PLAN,true);
        var rule=new AiPlanCoverage.Rule(AiPlanCoverage.Frequency.WORKDAYS,LocalDate.parse("2026-12-23"),
            LocalDate.parse("2026-12-27"),List.of(6,7),null,60);
        var rejected=send(plan,"按确认的工作日排练习",AiConversationService.Intent.GENERATE,reply("""
            {"format":"PLAN_COMPACT_V1","mode":"PLAN","title":"练习","startDate":"2026-12-23",
            "endDate":"2026-12-27","restDays":[6,7],
            "items":[[1,"阅读",40],[1,"练习",40],[2,"总结",60],["2026-12-26","休息日任务",10]]}
            """),rule);
        var check=rejected.coverageIssue().report();
        assertEquals(List.of(LocalDate.parse("2026-12-25")),check.missingDates());
        assertEquals(List.of(LocalDate.parse("2026-12-26")),check.restDates());
        assertEquals(List.of(new AiPlanCoverage.DailyMinutes(LocalDate.parse("2026-12-23"),80)),check.overLimit());
        assertEquals("COVERAGE_MISMATCH",rejected.turns().getLast().error());
        assertEquals(2,rejected.turns().getLast().diagnostic().attempts());
        assertNull(rejected.draft());
        assertEquals(0,quotas.usage(owner).used());

        var corrected=send(rejected,"按确认规则补齐",AiConversationService.Intent.GENERATE,reply("""
            {"format":"PLAN_COMPACT_V1","mode":"PLAN","title":"练习","startDate":"2026-12-23",
            "endDate":"2026-12-27","restDays":[6,7],"items":[[1,"阅读",55],[2,"练习",60],[3,"总结",40]]}
            """),rule);
        assertTrue(corrected.draftCoverage().complete());
        assertNull(corrected.coverageIssue());
        assertNull(corrected.applied());
        verify(provider).generate(argThat(request -> request.message().contains("\"planCoverageIssue\"")));
        assertEquals(1,quotas.usage(owner).used());
    }
    @Test void confirmedSixWeekAgentPlanUsesEditedScheduleAndKeepsItAsDraft() throws Exception {
        var session=ai.create(owner,AiDrafts.Mode.PLAN,true);
        var start=LocalDate.parse("2027-01-04");
        var rule=new AiPlanCoverage.Rule(AiPlanCoverage.Frequency.WEEKLY,start,start.plusDays(41),List.of(6,7),3,200);
        var items=new ArrayList<List<Object>>();
        for(int week=0;week<6;week++){
            for(int day:List.of(0,2,4)){
                items.add(List.of(start.plusDays(week*7L+day).toString(),"Agent 工具调用练习 "+(items.size()+1),200));
            }
        }
        var output=reply(json.writeValueAsString(Map.of("format","PLAN_COMPACT_V1","title","Agent 开发六周练习","items",items)));
        var draft=send(session,"本轮确认的规划目标：学习 Agent 开发并交付一个工具调用练习",AiConversationService.Intent.GENERATE,output,rule);
        assertEquals("SUCCEEDED",draft.turns().getLast().state());
        assertEquals(rule,draft.coverage());
        assertTrue(draft.draftCoverage().complete());
        assertEquals(18,draft.draftCoverage().expectedDays());
        assertEquals(18,draft.draft().items().size());
        assertEquals(rule.restDays(),draft.draft().restDays());
        assertNull(draft.applied());
        assertEquals(1,quotas.usage(owner).used());
        verify(provider,times(1)).generate(argThat(request -> request.message().contains("交付一个工具调用练习")));
    }
    @Test void repairsConfirmedCoverageAndFillsServerFieldsWithoutAnotherDailyCharge() throws Exception {
        var session=ai.create(owner,AiDrafts.Mode.PLAN,true);
        var rule=new AiPlanCoverage.Rule(AiPlanCoverage.Frequency.WORKDAYS,LocalDate.parse("2026-12-23"),
            LocalDate.parse("2026-12-27"),List.of(6,7),null,60);
        when(provider.generate(any())).thenReturn(new AiProvider.Result("""
            {"draft":{"format":"PLAN_COMPACT_V1","title":"合成练习","items":[[1,"阅读",80],[2,"练习",40],["2026-12-26","偏离休息日",50]]}}
            """,100,200)).thenAnswer(call->{
                var repair=json.readTree(((AiProvider.Request)call.getArgument(0)).message());
                assertEquals("COVERAGE_MISMATCH",repair.path("reason").asText());
                assertEquals("$.draft.items[*].dueDate",repair.path("validationPath").asText());
                assertEquals("2026-12-26",repair.path("coverageIssues").path("restDates").get(0).asText());
                assertEquals(80,repair.path("coverageIssues").path("overLimit").get(0).path("minutes").asInt());
                assertEquals(1,quotas.usage(owner).pending());
                return new AiProvider.Result("""
                    {"draft":{"format":"PLAN_COMPACT_V1","title":"合成练习","items":[[1,"阅读",45],[2,"练习",40],[3,"总结",30]]}}
                    """,100,210);
            });
        ai.enqueue(owner,session.id(),session.version(),"coverage-repaired","生成确认范围的周期草稿",AiConversationService.Intent.GENERATE,rule);
        try(var guard=new AiExecutionGuard(1,0)){
            var runner=new AiJobRunner(ai,provider,guard,config,attempts,false,true);
            try{runner.run(ai.claim());}finally{runner.close();}
        }
        var verified=ai.read(owner,session.id());
        assertTrue(verified.draftCoverage().complete());
        assertEquals("草稿已生成，请核对后再确认。",verified.turns().getLast().reply());
        assertEquals(List.of(6,7),verified.draft().restDays());
        assertEquals(rule.startDate(),verified.draft().startDate());
        assertEquals(rule.endDate(),verified.draft().endDate());
        assertEquals("$.draft.items[*].dueDate",verified.turns().getLast().diagnostic().details().getFirst().fieldPath());
        assertEquals("ACCEPTED",verified.turns().getLast().diagnostic().details().getLast().state());
        assertNull(verified.applied());
        assertEquals(1,quotas.usage(owner).used());
        verify(provider,times(2)).generate(any());
    }
    @Test void missingServerIdsCannotSatisfyUnresolvedDependencies(){
        var route=ai.create(owner,AiDrafts.Mode.ROUTE,true);
        var updated=send(route,"生成两步练习",AiConversationService.Intent.GENERATE,"""
            {"draft":{"title":"路线","stages":[],"items":[{"title":"练习","plannedMinutes":10,"prerequisites":[]},
              {"title":"总结","plannedMinutes":20,"prerequisites":["auto-task-1"]}]}}
            """);
        var attempt=updated.turns().getLast().diagnostic().details().getLast();
        assertEquals("$.draft.items[1].prerequisites",attempt.fieldPath());
        assertTrue(attempt.validationHint().contains("不存在的前置事项"));
        assertNull(updated.draft());
        assertEquals(0,quotas.usage(owner).used());
    }
    @Test void weeklyCountsDistinctDatesAndClipsPartialWeeks() throws Exception {
        var plan=ai.create(owner,AiDrafts.Mode.PLAN,true);
        var draft=json.createObjectNode();
        draft.put("format","PLAN_COMPACT_V1").put("mode","PLAN").put("title","每周练习")
            .put("startDate","2026-12-24").put("endDate","2026-12-30");
        draft.putArray("restDays").add(6).add(7);
        var items=draft.putArray("items");
        for (int day : new int[]{1,1,2,3,4,5}) items.addArray().add(day).add("练习").add(20);
        var rule=new AiPlanCoverage.Rule(AiPlanCoverage.Frequency.WEEKLY,LocalDate.parse("2026-12-24"),
            LocalDate.parse("2026-12-30"),List.of(6,7),3,60);
        var checked=send(plan,"每周练习三天",AiConversationService.Intent.OUTLINE,reply(json.writeValueAsString(draft)),rule);
        assertTrue(checked.draftCoverage().complete());
        assertEquals(5,checked.draftCoverage().expectedDays());
        assertTrue(checked.outlineOnly());
        var invalid=new AiPlanCoverage.Rule(rule.frequency(),rule.startDate(),rule.endDate(),rule.restDays(),6,60);
        assertThrows(IllegalArgumentException.class,()->ai.enqueue(owner,checked.id(),checked.version(),"invalid-coverage","调整",AiConversationService.Intent.REVISE,invalid));
        verify(provider,times(1)).generate(any());
    }
    @Test void planOverviewBindsPhasesToRealItemsAndSurvivesManualEdits() throws Exception {
        var plan=ai.create(owner,AiDrafts.Mode.PLAN,true);
        var first=send(plan,"分阶段练习，先掌握构图，再完成作品",AiConversationService.Intent.GENERATE,"""
            {"message":"请核对规划。","recommendedMode":null,
             "draft":{"format":"PLAN_COMPACT_V1","mode":"PLAN","title":"构图练习","startDate":"2026-12-23",
              "endDate":"2027-01-12","restDays":[6,7],"items":[[1,"观察构图",30],[6,"草图练习",30],[11,"完成作品",30]]},
             "planOverview":{"approach":"先观察并练习，再独立完成一件作品。",
              "phases":[{"title":"构图入门","focus":"观察并练习构图","outcome":"完成一份构图草图","throughItem":2},
                 {"title":"独立创作","focus":"完成作品","outcome":"提交一份可说明构图取舍的作品","throughItem":3}]}}
            """);
        var overview=first.planOverview();
        assertNotNull(overview);
        assertEquals("先观察并练习，再独立完成一件作品。",overview.approach());
        assertEquals(List.of("task-1","task-2"),overview.phases().getFirst().itemIds());
        assertEquals(List.of("task-3"),overview.phases().getLast().itemIds());
        var altered=json.valueToTree(first.draft());
        ((com.fasterxml.jackson.databind.node.ObjectNode)altered.path("items").get(1)).put("title","完成两张构图草图");
        var updated=ai.saveDraft(owner,first.id(),first.version(),altered.toString());
        assertEquals(overview,updated.planOverview());
        assertEquals("完成两张构图草图",updated.draft().items().get(1).title());
        assertNull(updated.applied());
        verify(provider).generate(argThat(request->request.message().contains("\"planOverviewRequested\":true")));
    }
    @Test void missingOrMalformedOverviewDoesNotInvalidatePeriodDraft() throws Exception {
        var plan=ai.create(owner,AiDrafts.Mode.PLAN,true);
        var response=json.readTree(reply(draft(AiDrafts.Mode.PLAN)));
        ((com.fasterxml.jackson.databind.node.ObjectNode)response).set("planOverview",json.readTree("""
            {"approach":"从练习开始","phases":[{"title":"基础","focus":"完成学习","outcome":"完成练习","throughItem":99}]}
            """));
        var updated=send(plan,"生成周期草稿",AiConversationService.Intent.GENERATE,response.toString());
        assertEquals("SUCCEEDED",updated.turns().getLast().state());
        assertNull(updated.planOverview());
        assertNotNull(updated.draft());
        assertEquals(1,quotas.usage(owner).used());
    }
    @Test void dialogueTitleUsesItsReplyAndManualRenamePreservesNotesAndQuota() {
        var session = ai.create(owner, AiDrafts.Mode.PLAN, true);
        var legacy = send(session,"练习拍摄小品",AiConversationService.Intent.DIALOGUE,reply("null"));
        assertEquals("练习拍摄小品",ai.list(owner).getFirst().title());
        var named = send(legacy,"重点练习室内静物",AiConversationService.Intent.DIALOGUE,
            "{\"message\":\"可以从布光开始。\",\"recommendedMode\":null,\"draft\":null,\"conversationTitle\":\"室内静物摄影\"}");
        assertEquals("室内静物摄影",named.title());
        assertEquals(named.title(),ai.list(owner).getFirst().title());
        var renamed = ai.rename(owner,named.id(),named.version(),"  自选标题 摄影  ");
        assertEquals("自选标题 摄影",renamed.title());
        assertEquals(named.requirementsText(),renamed.requirementsText());
        assertEquals(named.turns(),renamed.turns());
        assertEquals(2,quotas.usage(owner).used());
        assertThrows(ConflictException.class,()->ai.rename(owner,named.id(),named.version(),"旧版本"));
        assertThrows(RuntimeException.class,()->ai.rename(other,named.id(),renamed.version(),"外部账号"));
        verify(provider,times(2)).generate(any());
        send(renamed,"补充练习目标",AiConversationService.Intent.DIALOGUE,
            "{\"message\":\"已记下。\",\"recommendedMode\":null,\"draft\":null,\"conversationTitle\":\"另一个标题\"}");
        assertEquals(renamed.title(),ai.list(owner).getFirst().title());
    }
    @Test void rejectsWorkdayBeyondEndAndExplainsTheProblemToBoundedRepair() throws Exception {
        var session = ai.create(owner, AiDrafts.Mode.PLAN, true);
        var draft = json.readTree(draft(AiDrafts.Mode.PLAN));
        var row = (com.fasterxml.jackson.databind.node.ObjectNode)draft.path("items").get(0);
        row.remove("dueDate");
        row.put("workday",999);
        when(provider.generate(any())).thenReturn(new AiProvider.Result(reply(draft.toString()),100,200)).thenAnswer(call -> {
            var repair = json.readTree(((AiProvider.Request)call.getArgument(0)).message());
            assertEquals("DRAFT_INVALID",repair.path("reason").asText());
            assertTrue(repair.path("validationHint").asText().contains("超出了周期结束日"));
            return new AiProvider.Result(reply(draft(AiDrafts.Mode.PLAN)),100,200);
        });
        ai.enqueue(owner,session.id(),session.version(),"plan-workday-repair","生成周期计划",AiConversationService.Intent.GENERATE);
        var work = ai.claim();
        try (var guard = new AiExecutionGuard(1,0)) {
            var runner = new AiJobRunner(ai,provider,guard,config,attempts,false,true);
            try { runner.run(work); } finally { runner.close(); }
        }
        var result = ai.read(owner,session.id());
        assertEquals("SUCCEEDED",result.turns().getLast().state());
        assertNull(result.applied());
        assertEquals(2,result.turns().getLast().diagnostic().attempts());
        assertEquals(1,quotas.usage(owner).used());
    }
    @Test void earlyRequirementsSurviveMoreThanSixTurnsAndEditsAreVersioned()throws Exception{
        var s=ai.create(owner,AiDrafts.Mode.PLAN,true);
        s=send(s,"我想学Java，两个月，每天两小时，星期日休息",AiConversationService.Intent.DIALOGUE,reply("null"));
        for(int i=0;i<7;i++)s=send(s,"补充练习偏好"+i,AiConversationService.Intent.DIALOGUE,reply("null"));
        assertTrue(s.requirementsText().contains("星期日休息"));
        ai.enqueue(owner,s.id(),s.version(),"final-generation","请生成",AiConversationService.Intent.GENERATE);var work=ai.claim();var context=json.readTree(work.context());
        assertTrue(context.path("requirements").asText().contains("每天两小时"));assertEquals(6,context.path("history").size());
        ai.fail(work,new AiFailure(AiFailure.Code.DISABLED,false));var latest=ai.read(owner,s.id());
        assertThrows(ConflictException.class,()->ai.saveRequirements(owner,latest.id(),latest.version()-1,"changed"));
        assertThrows(NotFoundException.class,()->ai.saveRequirements(other,latest.id(),latest.version(),"changed"));
        assertEquals("明确改为周六休息",ai.saveRequirements(owner,latest.id(),latest.version(),"明确改为周六休息").requirementsText());
    }
    @Test void intentMismatchAndNoteOverflowRejectBeforeQuotaAndSameKeyCannotChangeIntent(){
        var s=ai.create(owner,null,true);
        assertThrows(IllegalArgumentException.class,()->ai.enqueue(owner,s.id(),0,"no-mode-request","生成",AiConversationService.Intent.GENERATE));
        assertEquals(0,quotas.usage(owner).pending());
        ai.enqueue(owner,s.id(),0,"same-operation","补充",AiConversationService.Intent.DIALOGUE);
        assertThrows(ConflictException.class,()->ai.enqueue(owner,s.id(),0,"same-operation","补充",AiConversationService.Intent.AUTO));
        var w=ai.claim();ai.fail(w,new AiFailure(AiFailure.Code.DISABLED,false));var next=ai.read(owner,s.id());next=ai.saveRequirements(owner,s.id(),next.version(),"x".repeat(8000));
        var full=next;assertThrows(IllegalArgumentException.class,()->ai.enqueue(owner,full.id(),full.version(),"notes-overflow","y",AiConversationService.Intent.DIALOGUE));assertEquals(0,quotas.usage(owner).pending());
    }
    @Test void rejectedDraftRetainsReadableReplyAndNeverEnablesApply()throws Exception{
        var s=ai.create(owner,AiDrafts.Mode.PLAN,true);s=send(s,"开始生成",AiConversationService.Intent.GENERATE,reply("{}"));
        assertEquals("FAILED",s.turns().getLast().state());assertTrue(s.turns().getLast().reply().contains("请核对"));assertTrue(s.turns().getLast().diagnostic().replyOnly());
        assertEquals(2,s.turns().getLast().diagnostic().attempts());assertEquals("DRAFT_INVALID",s.turns().getLast().diagnostic().reason());assertNull(s.draft());
        var failed=s;assertThrows(IllegalArgumentException.class,()->ai.apply(owner,failed.id(),failed.version(),true));
    }
    @ParameterizedTest @EnumSource(AiDrafts.Mode.class)
    void syntheticModesDiscussGenerateAndReviseWithoutImplicitBusinessWrites(AiDrafts.Mode mode)throws Exception{
        for(String expression:List.of("零基础，每天两小时", "时间无所谓，在学校不能去健身房", "空闲才学习吉他，不知道何时结束", "今天有几个零散事项")){
            var s=ai.create(owner,mode,true);s=send(s,expression,AiConversationService.Intent.DIALOGUE,reply("null"));assertNull(s.draft());
            s=send(s,"请按已确认条件生成",AiConversationService.Intent.GENERATE,reply(draft(mode)));assertNotNull(s.draft());assertNull(s.applied());
            if(mode==AiDrafts.Mode.PLAN){assertEquals(List.of(7),s.draft().restDays());assertEquals(LocalDate.of(2026,12,20),s.draft().endDate());}
            if(mode==AiDrafts.Mode.ROUTE)assertNull(s.draft().endDate());
            s=send(s,"保持约束，调整节奏",AiConversationService.Intent.REVISE,reply(draft(mode)));assertNotNull(s.draft());assertNull(s.applied());
            ai.delete(owner,s.id(),s.version());
        }
    }
}
