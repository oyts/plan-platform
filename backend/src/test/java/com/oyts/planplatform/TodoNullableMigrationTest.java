package com.oyts.planplatform;

import java.sql.DriverManager;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationVersion;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class TodoNullableMigrationTest {
    @Test void preservesDatedRowsWhenUpgradingFromV34AndAllowsNullAfterwards() throws Exception {
        String url="jdbc:h2:mem:todo_migrate_"+UUID.randomUUID()+";MODE=MySQL;DATABASE_TO_LOWER=TRUE";
        try(var db=DriverManager.getConnection(url,"sa","");var sql=db.createStatement()) {
            var config=Flyway.configure().dataSource(url,"sa","").locations("classpath:db/migration","classpath:db/vendor/h2");
            config.target(MigrationVersion.fromVersion("34")).load().migrate();
            sql.executeUpdate("INSERT INTO users(id,email,password_hash,display_name,role,created_at,updated_at) VALUES('user','migration@example.test','test-only','合成','USER',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)");
            sql.executeUpdate("INSERT INTO todos(id,owner_id,title,due_date,created_at,updated_at) VALUES('dated','user','dated',DATE '2026-12-01',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)");
            assertThrows(java.sql.SQLException.class,()->sql.executeUpdate("INSERT INTO todos(id,owner_id,title,due_date,created_at,updated_at) VALUES('before','user','before',NULL,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"));
            config.target(MigrationVersion.LATEST).load().migrate();
            sql.executeUpdate("INSERT INTO todos(id,owner_id,title,due_date,created_at,updated_at) VALUES('undated','user','undated',NULL,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)");
            try(var rows=sql.executeQuery("SELECT due_date FROM todos ORDER BY id")) {
                assertTrue(rows.next());assertEquals("2026-12-01",rows.getDate(1).toString());
                assertTrue(rows.next());assertNull(rows.getDate(1));assertFalse(rows.next());
            }
        }
    }
}
