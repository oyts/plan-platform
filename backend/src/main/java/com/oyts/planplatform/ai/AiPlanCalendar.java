package com.oyts.planplatform.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.util.HashSet;
import java.util.Set;

/** Converts new model-generated plans to the ordinary draft format. */
final class AiPlanCalendar {
    private static final Set<String> COMPACT_FIELDS = Set.of("format", "mode", "title", "startDate", "endDate", "restDays", "items");

    private AiPlanCalendar() {}

    static JsonNode resolve(JsonNode draft) {
        return resolve(draft,false);
    }

    static JsonNode resolve(JsonNode draft,boolean reportingCoverage) {
        if ("PLAN_COMPACT_V1".equals(draft.path("format").asText())) draft = expand(draft);
        if (!"PLAN".equals(draft.path("mode").asText()) || !draft.path("items").isArray()) return draft;
        var resolved = (ObjectNode)draft.deepCopy();
        // These fields have no scheduling meaning in a new periodic plan.
        if (!resolved.has("revision")) resolved.put("revision", 0);
        if (!resolved.has("stages")) resolved.putArray("stages");
        for (var row : resolved.path("items")) {
            if (!(row instanceof ObjectNode item)) continue;
            if (!item.has("stageId")) item.putNull("stageId");
            if (!item.has("prerequisites")) item.putArray("prerequisites");
            if (!item.has("note")) item.put("note", "");
        }
        boolean usesWorkdays = false;
        for (var item : resolved.path("items")) usesWorkdays |= item.has("workday");
        if (!usesWorkdays) return resolved;

        LocalDate start = date(draft.path("startDate"),"$.draft.startDate");
        LocalDate end = date(draft.path("endDate"),"$.draft.endDate");
        if (end.isBefore(start)) throw invalidRange();
        var restDays = readRestDays(draft.path("restDays"));
        int number = 0;
        for (var item : resolved.path("items")) {
            number++;
            if (!item.has("workday")) continue;
            var workday = item.path("workday");
            String path="$.draft.items["+(number-1)+"].workday";
            if (!workday.isIntegralNumber() || !workday.canConvertToInt() || workday.intValue() < 1 || item.hasNonNull("dueDate")) {
                throw AiFailure.invalidDraft(path,"第" + number + "项需要一个有效工作日序号或明确日期。");
            }
            LocalDate date;
            try {
                date = resolveWorkday(start, restDays, workday.intValue());
            } catch (DateTimeException invalid) {
                throw invalidRange();
            }
            if (date.isAfter(end) && (!reportingCoverage || date.getYear()>9999)) {
                throw AiFailure.invalidDraft(path,"第" + number + "项的工作日序号超出了周期结束日。");
            }
            var object = (ObjectNode)item;
            object.remove("workday");
            object.put("dueDate", date.toString());
        }
        return resolved;
    }

    private static ObjectNode expand(JsonNode draft) {
        var fields = new HashSet<String>();
        draft.fieldNames().forEachRemaining(fields::add);
        var input = draft.path("items");
        if (!fields.equals(COMPACT_FIELDS) || !"PLAN".equals(draft.path("mode").textValue())
            || !input.isArray() || input.size() > 100) {
            var missing=COMPACT_FIELDS.stream().filter(field->!draft.has(field)).sorted().findFirst();
            throw AiFailure.invalidDraft(missing.map(field->"$.draft."+field).orElse("$.draft"),
                "简明周期草稿需要完整的日期、休息日和最多 100 条事项。");
        }

        var result = ((ObjectNode)draft).objectNode();
        result.put("schemaVersion", 1);
        for (var field : new String[]{"mode", "title", "startDate", "endDate", "restDays"}) {
            result.set(field, draft.get(field));
        }
        var items = result.putArray("items");
        int number = 0;
        for (var row : input) {
            number++;
            var when = row.path(0);
            String path="$.draft.items["+(number-1)+"]";
            if(!row.isArray()||(row.size()!=3&&row.size()!=4))throw AiFailure.invalidDraft(path,"第"+number+"项缺少日期、名称或用时。");
            if(!when.isTextual()&&!when.isIntegralNumber())throw AiFailure.invalidDraft(path+"[0]","第"+number+"项的日期或工作日序号无效。");
            if(!row.path(1).isTextual())throw AiFailure.invalidDraft(path+"[1]","第"+number+"项缺少有效名称。");
            if(!row.path(2).isIntegralNumber()||!row.path(2).canConvertToInt())throw AiFailure.invalidDraft(path+"[2]","第"+number+"项的预计用时需要整数分钟。");
            if(row.size()==4&&!row.path(3).isTextual())throw AiFailure.invalidDraft(path+"[3]","第"+number+"项的说明需要是文字。");
            var item = items.addObject();
            item.put("localId", "task-" + number);
            item.set(when.isTextual() ? "dueDate" : "workday", when);
            item.set("title", row.get(1));
            item.set("plannedMinutes", row.get(2));
            if (row.size() == 4) item.set("note", row.get(3));
        }
        return result;
    }

    private static LocalDate date(JsonNode value,String path) {
        if (!value.isTextual()) throw AiFailure.invalidDraft(path,"请提供有效的周期日期。");
        try {
            return LocalDate.parse(value.textValue());
        } catch (DateTimeException invalid) {
            throw AiFailure.invalidDraft(path,"请提供有效的周期日期。");
        }
    }

    private static Set<Integer> readRestDays(JsonNode value) {
        Set<Integer> days = new HashSet<>();
        if (!value.isArray()) throw AiFailure.invalidDraft("$.draft.restDays","休息日需要使用星期数字数组。");
        for (var day : value) {
            if (!day.isIntegralNumber() || !day.canConvertToInt() || day.intValue() < 1 || day.intValue() > 7 || !days.add(day.intValue())) {
                throw AiFailure.invalidDraft("$.draft.restDays","休息日需要使用互不重复的星期数字 1 至 7。");
            }
        }
        if (days.size() == 7) throw AiFailure.invalidDraft("$.draft.restDays","每周至少需要一个可安排事项的日期。");
        return days;
    }

    private static LocalDate resolveWorkday(LocalDate start, Set<Integer> restDays, int workday) {
        int perWeek = 7 - restDays.size();
        int offset = (workday - 1) % perWeek;
        LocalDate date = start.plusWeeks((workday - 1L) / perWeek);
        for (int i = 0; i < 7; i++, date = date.plusDays(1)) {
            if (!restDays.contains(date.getDayOfWeek().getValue()) && offset-- == 0) return date;
        }
        throw invalidRange();
    }

    private static AiFailure invalidRange() {
        return AiFailure.invalidDraft("$.draft.endDate","请提供有效且有序的周期起止日期。");
    }
}
