package com.oyts.planplatform.ai;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.*;

final class AiPlanCoverage {
    private AiPlanCoverage() {}

    enum Frequency { WORKDAYS, WEEKLY }

    record Rule(Frequency frequency, LocalDate startDate, LocalDate endDate, List<Integer> restDays,
                @JsonDeserialize(using=AiJsonIntegers.IntValue.class) Integer weeklyDays,
                @JsonDeserialize(using=AiJsonIntegers.IntValue.class) Integer dailyMinutes) {
        boolean isRestDay(LocalDate date) { return restDays.contains(date.getDayOfWeek().getValue()); }
    }
    record Week(LocalDate weekStart, int scheduled, int expected) {}
    record DailyMinutes(LocalDate date, int minutes) {}
    record Report(boolean complete, int scheduledDays, int expectedDays, boolean calendarChanged, List<LocalDate> missingDates,
                  List<Week> weeks, List<LocalDate> restDates, List<LocalDate> outsideDates,
                  List<DailyMinutes> overLimit) {}
    static final class Mismatch extends RuntimeException {
        private final Report report;
        Mismatch(Report report) { this.report = report; }
        Report report() { return report; }
        AiFailure diagnostic() {
            if(report.calendarChanged())return AiFailure.coverage("$.draft","周期日期或休息日与已确认的安排不同。");
            if(!report.restDates().isEmpty())return AiFailure.coverage("$.draft.items[*].dueDate","草稿在已确认的休息日安排了事项。");
            if(!report.outsideDates().isEmpty())return AiFailure.coverage("$.draft.items[*].dueDate","有事项落在已确认的周期之外。");
            if(!report.overLimit().isEmpty())return AiFailure.coverage("$.draft.items[*].plannedMinutes","同日事项的总用时超过确认的上限。");
            if(!report.missingDates().isEmpty())return AiFailure.coverage("$.draft.items[*].dueDate","草稿漏排了已确认的工作日。");
            return AiFailure.coverage("$.draft.items[*].dueDate","草稿的每周安排天数与确认频率不同。");
        }
    }

    static Rule validate(Rule rule) {
        if (rule.frequency() == null || rule.startDate() == null || rule.endDate() == null
            || rule.endDate().isBefore(rule.startDate()) || rule.startDate().getYear() < 1 || rule.endDate().getYear() > 9999) {
            throw new IllegalArgumentException("请确认有效的周期日期和安排频率。");
        }
        // A seven-day week needs at least one scheduled day; this also bounds enumeration before checking capacity.
        if (ChronoUnit.DAYS.between(rule.startDate(), rule.endDate()) > 714) {
            throw new IllegalArgumentException("当前范围至少需要超过 100 个安排日，请缩短周期或拆成多份规划。");
        }
        if (rule.restDays() == null || rule.restDays().size() > 6 || rule.restDays().stream().anyMatch(day -> day == null || day < 1 || day > 7)
            || new HashSet<>(rule.restDays()).size()!=rule.restDays().size()) {
            throw new IllegalArgumentException("请选择有效的每周休息日，并保留至少一个工作日。");
        }
        if (rule.dailyMinutes() == null || rule.dailyMinutes() < 1 || rule.dailyMinutes() > 1440) {
            throw new IllegalArgumentException("请输入 1 至 1440 的每日分钟上限。");
        }
        if (rule.frequency() == Frequency.WEEKLY && (rule.weeklyDays() == null || rule.weeklyDays() < 1 || rule.weeklyDays() > 7-rule.restDays().size())) {
            throw new IllegalArgumentException("每周安排天数应在 1 和该周可用工作日数之间。");
        }
        var normalized = new Rule(rule.frequency(),rule.startDate(),rule.endDate(),rule.restDays().stream().sorted().toList(),
            rule.frequency() == Frequency.WEEKLY ? rule.weeklyDays() : null, rule.dailyMinutes());
        var workdays = workdays(normalized);
        int needed = workdays.values().stream().mapToInt(days -> expected(normalized,days)).sum();
        if (needed == 0 || needed > 100) throw new IllegalArgumentException("周期内需有 1 至 100 个安排日，请调整周期或频率。");
        return normalized;
    }

    static int expectedDays(Rule rule) {
        return workdays(rule).values().stream().mapToInt(days -> expected(rule,days)).sum();
    }

    static Report evaluate(Rule rule, AiDrafts.Draft draft) {
        var byDate = new TreeMap<LocalDate,Integer>();
        for (var item : draft.items()) byDate.merge(item.dueDate(),item.plannedMinutes(),Integer::sum);
        var missing = new ArrayList<LocalDate>();
        var weeks = new ArrayList<Week>();
        int expectedDays = 0;
        int scheduledDays = 0;
        for (var entry : workdays(rule).entrySet()) {
            var days = entry.getValue();
            int expected = expected(rule,days);
            int scheduled = (int)days.stream().filter(byDate::containsKey).count();
            expectedDays += expected;
            scheduledDays += scheduled;
            if (rule.frequency() == Frequency.WORKDAYS) {
                days.stream().filter(day -> !byDate.containsKey(day)).forEach(missing::add);
            } else if (scheduled != expected) {
                weeks.add(new Week(entry.getKey(),scheduled,expected));
            }
        }
        var outside = byDate.keySet().stream().filter(date -> date.isBefore(rule.startDate()) || date.isAfter(rule.endDate())).toList();
        var rest = byDate.keySet().stream().filter(rule::isRestDay).filter(date -> !outside.contains(date)).toList();
        var over = byDate.entrySet().stream().filter(entry -> entry.getValue()>rule.dailyMinutes())
            .map(entry -> new DailyMinutes(entry.getKey(),entry.getValue())).toList();
        boolean changed = !rule.startDate().equals(draft.startDate()) || !rule.endDate().equals(draft.endDate())
            || !new HashSet<>(rule.restDays()).equals(new HashSet<>(draft.restDays()));
        boolean complete = !changed && missing.isEmpty() && weeks.isEmpty() && rest.isEmpty() && outside.isEmpty() && over.isEmpty();
        return new Report(complete,scheduledDays,expectedDays,changed,missing,weeks,rest,outside,over);
    }

    private static int expected(Rule rule, List<LocalDate> days) {
        return rule.frequency() == Frequency.WORKDAYS ? days.size() : Math.min(rule.weeklyDays(),days.size());
    }

    private static Map<LocalDate,List<LocalDate>> workdays(Rule rule) {
        var calendar = new LinkedHashMap<LocalDate,List<LocalDate>>();
        rule.startDate().datesUntil(rule.endDate().plusDays(1)).filter(date -> !rule.isRestDay(date)).forEach(date ->
            calendar.computeIfAbsent(date.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)), key -> new ArrayList<>()).add(date));
        return calendar;
    }
}
