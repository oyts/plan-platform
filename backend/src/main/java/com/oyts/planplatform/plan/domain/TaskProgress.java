package com.oyts.planplatform.plan.domain;

import com.oyts.planplatform.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OneToOne;
import jakarta.persistence.Table;
import java.time.Instant;
import java.time.LocalDate;

@Entity
@Table(name = "task_progress")
public class TaskProgress extends BaseEntity {
    public enum Status { PENDING, RUNNING, PAUSED, COMPLETED, PARTIAL, SKIPPED, DEFERRED }

    @OneToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "task_id", nullable = false, unique = true)
    private PlanTask task;
    @Column(nullable = false, length = 30)
    private String status = Status.PENDING.name();
    @Column(name = "accumulated_seconds", nullable = false)
    private long accumulatedSeconds;
    private Instant startedAt;
    private Instant completedAt;
    @Column(name="ever_started",nullable=false) private boolean everStarted;
    @Column(name = "acceptance_json", nullable = false, columnDefinition = "text")
    private String acceptanceJson = "[]";
    @Column(nullable = false, length = 2000)
    private String note = "";
    private LocalDate deferTo;
    @Column(name = "skip_reason", nullable = false, length = 1000)
    private String skipReason = "";

    protected TaskProgress() {}
    public TaskProgress(PlanTask task) { this.task = task; }

    public void start(Instant now) { status = Status.RUNNING.name(); startedAt = now; everStarted=true; }
    public long pause(Instant now) {
        everStarted=true;
        long added = startedAt == null ? 0 : Math.max(0, java.time.Duration.between(startedAt, now).getSeconds());
        accumulatedSeconds += added;
        status = Status.PAUSED.name();
        startedAt = null;
        return added;
    }
    public void recordCompletion(String note, String acceptanceJson, Instant now, boolean keepPlacement, boolean partial) {
        everStarted=true;
        if (Status.RUNNING.name().equals(status)) pause(now);
        status = (partial ? Status.PARTIAL : Status.COMPLETED).name();
        this.note = note == null ? "" : note.trim();
        this.acceptanceJson = acceptanceJson;
        this.completedAt = partial ? null : now;
        if (partial) this.skipReason = "";
        if (!keepPlacement) this.deferTo = null;
    }
    public void update(Status status, String note, String acceptanceJson, LocalDate deferTo, String skipReason) {
        if (status == Status.RUNNING || status == Status.PAUSED || status == Status.PARTIAL || status == Status.COMPLETED) everStarted=true;
        this.status = status.name();
        this.note = note == null ? "" : note.trim();
        this.acceptanceJson = acceptanceJson;
        this.deferTo = deferTo;
        this.skipReason = skipReason == null ? "" : skipReason.trim();
        if (status != Status.RUNNING) startedAt = null;
        if (status != Status.COMPLETED) completedAt = null;
    }
    public void addSeconds(long seconds) { accumulatedSeconds = Math.max(0, accumulatedSeconds + seconds); if(seconds>0)everStarted=true; }
    public void importState(Status status, long accumulatedSeconds, Instant startedAt, Instant completedAt,
                            String acceptanceJson, String note, LocalDate deferTo, String skipReason) {
        this.status = status.name();
        this.accumulatedSeconds = Math.max(0, accumulatedSeconds);
        this.startedAt = startedAt;
        if(startedAt!=null||accumulatedSeconds>0||status==Status.RUNNING||status==Status.PAUSED||status==Status.PARTIAL||status==Status.COMPLETED)everStarted=true;
        this.completedAt = completedAt;
        this.acceptanceJson = acceptanceJson == null ? "[]" : acceptanceJson;
        this.note = note == null ? "" : note.trim();
        this.deferTo = deferTo;
        this.skipReason = skipReason == null ? "" : skipReason.trim();
    }

    public PlanTask getTask() { return task; }
    public boolean isEverStarted() { return everStarted; }
    public void preserveStartedEvidence(boolean value) { everStarted=everStarted||value; }
    public Status getStatus() { return Status.valueOf(status); }
    public long getAccumulatedSeconds() { return accumulatedSeconds; }
    public Instant getStartedAt() { return startedAt; }
    public Instant getCompletedAt() { return completedAt; }
    public String getAcceptanceJson() { return acceptanceJson; }
    public String getNote() { return note; }
    public LocalDate getDeferTo() { return deferTo; }
    public String getSkipReason() { return skipReason; }
}
