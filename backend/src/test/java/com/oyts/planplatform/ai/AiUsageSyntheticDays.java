package com.oyts.planplatform.ai;

import java.sql.Timestamp;
import java.time.LocalDate;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;

/** Isolated terminal request metadata only; no conversations, jobs or provider calls. */
final class AiUsageSyntheticDays {
    private AiUsageSyntheticDays(){}
    static void seed(JdbcTemplate db,String target,String other){
        LocalDate today=LocalDate.now(AiQuotaService.ZONE);
        for(int i=0;i<53;i++){
            LocalDate day=today.minusDays(i%9);
            var timestamp=Timestamp.from(day.atStartOfDay(AiQuotaService.ZONE).toInstant().plusSeconds(3600+i));
            String owner=i%3==2?other:target;
            String state=i%3==0?"SUCCEEDED":i%3==1?"RELEASED":"UNKNOWN";
            String terminal=i%3==1&&i%2==1?null:state.equals("RELEASED")?"FAILED":state;
            db.update("INSERT INTO ai_quota_requests(id,owner_id,operation_key,fingerprint,quota_day,state,created_at,updated_at,terminal_state,completed_at,input_tokens,output_tokens,duration_ms) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                UUID.randomUUID().toString(),owner,"synthetic-usage-filter-"+i,"a".repeat(64),day,state,timestamp,timestamp,terminal,timestamp,i%3==0?50L:null,i%3==0?22L:null,i%3==0?600L:null);
        }
    }
}
