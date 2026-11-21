package com.oyts.planplatform;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties="app.security.registration-enabled=true")
@AutoConfigureMockMvc(print=MockMvcPrint.NONE)
class PcScheduleIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired JdbcTemplate jdbc;

    private JsonNode send(MockHttpServletRequestBuilder request,String token,Object body,int statusCode) throws Exception {
        if(token!=null)request.header("Authorization","Bearer "+token);
        if(body!=null)request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        return mapper.readTree(mvc.perform(request).andExpect(status().is(statusCode)).andReturn().getResponse().getContentAsByteArray());
    }

    private String account() throws Exception {
        return send(post("/api/auth/register"),null,Map.of("email","pc-schedule-"+UUID.randomUUID()+"@example.test","password","LocalSchedule123!","displayName","日程合成测试"),201).path("accessToken").asText();
    }

    private String plan(String account,LocalDate start,LocalDate end) throws Exception {
        return send(post("/api/plans"),account,Map.of("name","周期合成样本","startDate",start.toString(),"endDate",end.toString()),201).path("id").asText();
    }

    private JsonNode task(String account,String plan,LocalDate date) throws Exception {
        return task(account,plan,date,List.of("通过"));
    }
    private JsonNode task(String account,String plan,LocalDate date,List<String> acceptance) throws Exception {
        return send(post("/api/plans/"+plan+"/tasks"),account,Map.of("title","练习","date",date.toString(),"plannedMinutes",40,"category","STUDY","acceptance",acceptance,"required",true),201);
    }

    private long version(JsonNode progress) { return progress.path("version").asLong(); }
    private MockHttpServletRequestBuilder carryover(boolean all) {
        var request=get("/api/tasks/carryover").param("from","2026-11-16").param("to","2026-11-22");
        return all?request.param("includePlaced","true"):request;
    }

    @Test void carriedTaskRemainsAfterStartingAndCompletingOnlyWhenOptedIn() throws Exception {
        var user=account();
        var original=LocalDate.of(2026,11,12);
        var rescheduled=LocalDate.of(2026,11,20);
        var plan=plan(user,original,rescheduled.plusDays(2));
        var task=task(user,plan,original);
        String id=task.path("id").asText(),path="/api/tasks/"+id;
        var placed=send(post(path+"/defer"),user,Map.of("deferTo",rescheduled.toString(),"version",version(task.path("progress"))),200);
        assertThat(placed.path("status").asText()).isEqualTo("DEFERRED");
        assertThat(send(carryover(false),user,null,200).size()).isEqualTo(1);
        var started=send(post(path+"/timer/start").param("version",Long.toString(version(placed))),user,null,200);
        assertThat(started.path("startedAt").asText()).isNotBlank();
        assertThat(send(carryover(false),user,null,200)).isEmpty();
        var active=send(carryover(true),user,null,200).get(0);
        assertThat(active.path("id").asText()).isEqualTo(id);
        assertThat(active.path("date").asText()).isEqualTo(original.toString());
        assertThat(active.path("progress").path("status").asText()).isEqualTo("RUNNING");
        assertThat(send(carryover(true),account(),null,200)).isEmpty();
        var completed=send(post(path+"/complete").param("keepPlacement","true"),user,Map.of(
            "acceptanceChecks",List.of(true),"note","完成合成补做","version",version(started)),200);
        assertThat(completed.path("deferTo").asText()).isEqualTo(rescheduled.toString());
        assertThat(send(carryover(true),user,null,200).get(0).path("progress").path("status").asText()).isEqualTo("COMPLETED");
        assertThat(send(carryover(false),user,null,200)).isEmpty();

        var older=task(user,plan,original);
        var oldPath="/api/tasks/"+older.path("id").asText();
        var oldPlaced=send(post(oldPath+"/defer"),user,Map.of("deferTo",rescheduled.toString(),"version",version(older.path("progress"))),200);
        var oldComplete=send(post(oldPath+"/complete"),user,Map.of("acceptanceChecks",List.of(true),"version",version(oldPlaced)),200);
        assertThat(oldComplete.path("deferTo").isNull()).isTrue();
    }

    @Test void signedTimedAdjustmentsAgreeInTaskStatsLedgerAndRestoredBackup() throws Exception {
        var user=account();
        var now=LocalDate.now(java.time.ZoneId.of("Asia/Shanghai"));
        var plan=plan(user,now,now);
        var task=task(user,plan,now);
        String path="/api/tasks/"+task.path("id").asText()+"/manual-time";
        var up=send(post(path),user,Map.of("seconds",900,"version",version(task.path("progress"))),200);
        var down=send(post(path),user,Map.of("seconds",-600,"version",version(up)),200);
        assertThat(down.path("accumulatedSeconds").asLong()).isEqualTo(300);
        send(post(path),user,Map.of("seconds",30,"version",version(up)),409);
        var zero=send(post(path),user,Map.of("seconds",-300,"version",version(down)),200);
        var same=send(post(path),user,Map.of("seconds",0,"version",version(zero)),200);
        assertThat(same.path("accumulatedSeconds").asLong()).isZero();
        var read=send(get("/api/plans/"+plan+"/tasks"),user,null,200).get(0);
        assertThat(read.path("progress").path("accumulatedSeconds").asLong()).isZero();
        var stats=send(get("/api/plans/"+plan+"/stats").param("from",now.toString()).param("to",now.toString()),user,null,200);
        assertThat(stats.path("actualSeconds").asLong()).isZero();
        var ledger=send(get("/api/time-entries").param("from",now.minusDays(1).toString()).param("to",now.plusDays(1).toString()),user,null,200);
        assertThat(ledger.path("totalElements").asInt()).isEqualTo(3);
        assertThat(ledger.path("content").findValues("seconds").stream().map(JsonNode::asLong)).containsExactlyInAnyOrder(900L,-600L,-300L);
        var backup=send(get("/api/data/backup"),user,null,200);
        var checksum=send(post("/api/data/preview"),user,backup,200).path("checksum").asText();
        var recipient=account();
        send(post("/api/data/restore"),recipient,Map.of("backup",backup,"checksum",checksum,"operationKey",UUID.randomUUID().toString(),"confirmed",true),200);
        var restored=send(get("/api/data/backup"),recipient,null,200).path("records");
        assertThat(restored.path("time_entries").findValues("seconds").stream().map(JsonNode::asLong)).containsExactlyInAnyOrder(900L,-600L,-300L);
        assertThat(restored.path("task_progress").get(0).path("accumulated_seconds").asLong()).isZero();
    }

    private MockHttpServletRequestBuilder acceptanceResult(JsonNode task) {
        return post("/api/tasks/"+task.path("id").asText()+"/complete")
            .param("useAcceptanceResult","true").param("taskVersion",task.path("version").asText());
    }

    @Test void acceptanceResultClosesActiveTimerAndPreservesProgressUntilFullyCompleted() throws Exception {
        var user=account();
        var today=LocalDate.now(java.time.ZoneId.of("Asia/Shanghai"));
        var plan=plan(user,today,today);
        var task=task(user,plan,today,List.of("验收一","验收二"));
        String id=task.path("id").asText();
        var started=send(post("/api/tasks/"+id+"/timer/start").param("version",task.path("progress").path("version").asText()),user,null,200);
        assertThat(jdbc.update("UPDATE task_progress SET started_at=? WHERE task_id=?",Timestamp.from(Instant.now().minusSeconds(7)),id)).isEqualTo(1);
        var zeroChecks=Map.of("acceptanceChecks",List.of(false,false),"note","第一轮","version",version(started));
        send(acceptanceResult(task),account(),zeroChecks,404);
        send(acceptanceResult(task),user,Map.of("acceptanceChecks",List.of(false),"version",version(started)),400);
        send(acceptanceResult(task),user,Map.of("acceptanceChecks",java.util.Arrays.asList(true,null),"version",version(started)),400);
        send(post("/api/tasks/"+id+"/complete").param("useAcceptanceResult","true").param("taskVersion","999"),user,zeroChecks,409);
        var ledgerBefore=send(get("/api/time-entries").param("from",today.minusDays(1).toString()).param("to",today.plusDays(1).toString()),user,null,200);
        assertThat(ledgerBefore.path("totalElements").asInt()).isZero();
        var partial=send(acceptanceResult(task),user,zeroChecks,200);
        assertThat(partial.path("status").asText()).isEqualTo("PARTIAL");
        assertThat(partial.path("startedAt").isNull() && partial.path("completedAt").isNull()).isTrue();
        assertThat(partial.path("note").asText()).isEqualTo("第一轮");
        assertThat(partial.path("acceptanceChecks").toString()).isEqualTo("[false,false]");
        long seconds=partial.path("accumulatedSeconds").asLong();
        assertThat(seconds).isGreaterThanOrEqualTo(7);
        send(acceptanceResult(task),user,zeroChecks,409);
        var ledger=send(get("/api/time-entries").param("from",today.minusDays(1).toString()).param("to",today.plusDays(1).toString()),user,null,200);
        assertThat(ledger.path("totalElements").asInt()).isEqualTo(1);
        assertThat(ledger.path("content").get(0).path("seconds").asLong()).isEqualTo(seconds);
        var dashboard=send(get("/api/dashboard/today"),user,null,200);
        assertThat(dashboard.path("completed").asInt()).isZero();
        assertThat(dashboard.path("actualSeconds").asLong()).isEqualTo(seconds);
        var resumed=send(post("/api/tasks/"+id+"/timer/start").param("version",Long.toString(version(partial))),user,null,200);
        assertThat(resumed.path("status").asText()).isEqualTo("RUNNING");
        var some=send(acceptanceResult(task),user,Map.of("acceptanceChecks",List.of(true,false),"note","第二轮","version",version(resumed)),200);
        assertThat(some.path("status").asText()).isEqualTo("PARTIAL");
        assertThat(some.path("acceptanceChecks").toString()).isEqualTo("[true,false]");
        var all=send(acceptanceResult(task),user,Map.of("acceptanceChecks",List.of(true,true),"note","完成","version",version(some)),200);
        assertThat(all.path("status").asText()).isEqualTo("COMPLETED");
        assertThat(all.path("completedAt").isNull()).isFalse();
        var empty=task(user,plan,today,List.of());
        var noCriteria=send(acceptanceResult(empty),user,Map.of("acceptanceChecks",List.of(),"version",version(empty.path("progress"))),200);
        assertThat(noCriteria.path("status").asText()).isEqualTo("COMPLETED");
        var legacy=task(user,plan,today,List.of("一项"));
        var ordinary=send(post("/api/tasks/"+legacy.path("id").asText()+"/complete"),user,Map.of("acceptanceChecks",List.of(false),"version",version(legacy.path("progress"))),200);
        assertThat(ordinary.path("status").asText()).isEqualTo("COMPLETED");
        assertThat(send(get("/api/dashboard/today"),user,null,200).path("completed").asInt()).isEqualTo(3);
    }
}
