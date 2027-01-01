package com.oyts.planplatform.ai;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonMappingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.Validator;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.util.*;

/** Versioned, untrusted model output. Parsing never writes business data. */
public final class AiDrafts {
    private AiDrafts() {}
    public enum Mode { PLAN, ROUTE, TODO }
    public enum ChangeType { ADD, MODIFY }
    public record Stage(@NotBlank @Pattern(regexp="[A-Za-z0-9_-]{1,40}") String localId,
                        @NotBlank @Size(max=120) String title) {}
    public record Item(@NotBlank @Pattern(regexp="[A-Za-z0-9_-]{1,40}") String localId,
                       @NotBlank @Size(max=180) String title, @NotNull @Size(max=2000) String note,
                       LocalDate dueDate, @Min(0) @Max(1440) int plannedMinutes, String stageId,
                       @NotNull @Size(max=100) List<@NotBlank String> prerequisites) {}
    public record Draft(@Min(1) @Max(1) int schemaVersion, @NotNull Mode mode, @Min(0) long revision,
                        @NotBlank @Size(max=120) String title, LocalDate startDate, LocalDate endDate,
                        @NotNull @Size(max=7) List<@NotNull @Min(1) @Max(7) Integer> restDays,
                        @NotNull @Size(max=30) List<@NotNull @Valid Stage> stages,
                        @NotNull @Size(min=1,max=100) List<@NotNull @Valid Item> items) {}
    public record Change(@NotNull ChangeType type, @NotBlank @Size(max=100) String target,
                         @NotNull @Valid Item item) {}
    public record Patch(@Min(1) @Max(1) int schemaVersion, @Min(0) long draftRevision,
                        @NotNull @Size(min=1,max=100) List<@NotNull @Valid Change> changes,
                        @NotNull @Size(max=100) Map<@NotBlank String,@NotNull @Min(0) Long> baseVersions) {}
    public static Draft parseDraft(String json, ObjectMapper mapper, Validator validator) {
        return parseDraft(json,mapper,validator,Set.of());
    }
    // Existing rows may predate the rest-day setting. The adjustment service separately
    // validates whether a retained date is truly unchanged; new items get no exception.
    static Draft parseDraft(String json, ObjectMapper mapper, Validator validator, Set<String> retainedIds) {
        return parseDraft(json,mapper,validator,retainedIds,true);
    }
    // Only a temporary candidate used to report calendar violations. Saving and applying still use the strict parser.
    static Draft parseCoverageCandidate(String json,ObjectMapper mapper,Validator validator) {
        return parseDraft(json,mapper,validator,Set.of(),false);
    }
    private static Draft parseDraft(String json,ObjectMapper mapper,Validator validator,Set<String> retainedIds,boolean checkDates) {
        Draft draft = parse(json, Draft.class, mapper, validator);
        Set<String> stageIds = new HashSet<>();
        for (int i=0;i<draft.stages.size();i++) {
            if(!stageIds.add(draft.stages.get(i).localId)) throw AiFailure.invalidDraft("$.draft.stages["+i+"].localId","阶段标识重复。");
        }
        if (new HashSet<>(draft.restDays).size() != draft.restDays.size()) throw AiFailure.invalidDraft("$.draft.restDays","休息日有重复。");
        switch (draft.mode) {
            case PLAN -> {
                if (draft.startDate==null) throw AiFailure.invalidDraft("$.draft.startDate","周期计划缺少开始日期。");
                if (draft.endDate==null || draft.endDate.isBefore(draft.startDate)) throw AiFailure.invalidDraft("$.draft.endDate","周期计划的结束日期缺失或早于开始日期。");
                if (!draft.stages.isEmpty()) throw AiFailure.invalidDraft("$.draft.stages","周期计划返回了目标路线专用的阶段字段。");
            }
            case ROUTE -> { if (draft.startDate != null || draft.endDate != null || !draft.restDays.isEmpty()) invalid(); }
            case TODO -> { if (draft.startDate != null || draft.endDate != null || !draft.restDays.isEmpty() || !draft.stages.isEmpty()) invalid(); }
        }
        Map<String,Item> items = new HashMap<>();
        Map<String,Integer> positions=new HashMap<>();
        int number = 0;
        for (Item item : draft.items) {
            number++;
            String path="$.draft.items["+(number-1)+"]";
            if (draft.mode != Mode.TODO && item.plannedMinutes < 1) throw AiFailure.invalidDraft(path+".plannedMinutes","第"+number+"项的预计用时至少为 1 分钟。");
            if (items.put(item.localId,item) != null) throw AiFailure.invalidDraft(path+".localId","第"+number+"项的标识重复。");
            positions.put(item.localId,number-1);
            if (draft.mode != Mode.ROUTE && item.stageId != null) throw AiFailure.invalidDraft(path+".stageId","第"+number+"项包含目标路线专用的阶段引用。");
            if (draft.mode != Mode.ROUTE && !item.prerequisites.isEmpty()) throw AiFailure.invalidDraft(path+".prerequisites","第"+number+"项包含目标路线专用的前置依赖。");
            if (draft.mode == Mode.ROUTE && item.dueDate != null) throw AiFailure.invalidDraft(path+".dueDate","第"+number+"项包含目标路线不使用的固定日期。");
            if (draft.mode == Mode.ROUTE && item.stageId != null && !stageIds.contains(item.stageId)) throw AiFailure.invalidDraft(path+".stageId","第"+number+"项引用了不存在的阶段。");
            if (draft.mode == Mode.TODO && item.dueDate == null) throw AiFailure.invalidDraft(path+".dueDate","第"+number+"项缺少确认的待办日期。");
            if (draft.mode == Mode.PLAN && (item.dueDate == null || checkDates && !retainedIds.contains(item.localId) && (item.dueDate.isBefore(draft.startDate) || item.dueDate.isAfter(draft.endDate)))) {
                throw AiFailure.invalidDraft(path+".dueDate","第" + number + "项缺少周期范围内的有效日期。");
            }
            if (draft.mode == Mode.PLAN && checkDates && !retainedIds.contains(item.localId) && draft.restDays.contains(item.dueDate.getDayOfWeek().getValue())) {
                throw AiFailure.invalidDraft(path+".dueDate","第" + number + "项落在休息日，请安排在周期内的工作日。");
            }
            if (new HashSet<>(item.prerequisites).size() != item.prerequisites.size()) throw AiFailure.invalidDraft(path+".prerequisites","第"+number+"项的前置依赖重复。");
        }
        Set<String> visiting = new HashSet<>(), done = new HashSet<>();
        for (Item item : draft.items) visit(item.localId, items, positions, visiting, done);
        return draft;
    }
    public static Patch parsePatch(String json, ObjectMapper mapper, Validator validator) {
        Patch patch = parse(json, Patch.class, mapper, validator);
        Set<String> targets = new HashSet<>();
        for (Change change : patch.changes) {
            if (!targets.add(change.target) || change.type == ChangeType.MODIFY && !patch.baseVersions.containsKey(change.target)) invalid();
        }
        return patch;
    }
    private static void visit(String id, Map<String,Item> items, Map<String,Integer> positions, Set<String> visiting, Set<String> done) {
        if (done.contains(id)) return;
        int index=positions.get(id);
        String path="$.draft.items["+index+"].prerequisites";
        if(!visiting.add(id))throw AiFailure.invalidDraft(path,"第"+(index+1)+"项的前置依赖形成循环。");
        for(String dependency:items.get(id).prerequisites){
            if(!items.containsKey(dependency))throw AiFailure.invalidDraft(path,"第"+(index+1)+"项引用了不存在的前置事项。");
            visit(dependency,items,positions,visiting,done);
        }
        visiting.remove(id); done.add(id);
    }
    private static <T> T parse(String json, Class<T> type, ObjectMapper source, Validator validator) {
        if (json == null || json.length() > 128000) invalid();
        T result;
        try {
            ObjectMapper mapper = source.copy().enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES,
                DeserializationFeature.FAIL_ON_TRAILING_TOKENS, DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES,
                DeserializationFeature.FAIL_ON_MISSING_CREATOR_PROPERTIES)
                .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT)
                .enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION);
            mapper.coercionConfigFor(com.fasterxml.jackson.databind.type.LogicalType.Integer)
                .setCoercion(com.fasterxml.jackson.databind.cfg.CoercionInputShape.String, com.fasterxml.jackson.databind.cfg.CoercionAction.Fail);
            result = mapper.readValue(json,type);
        } catch (JsonMappingException failure) {
            String path = "";
            for (var reference : failure.getPath()) {
                String field = reference.getFieldName();
                if (field == null && reference.getIndex() >= 0) path += "[" + reference.getIndex() + "]";
                else if (field != null && DRAFT_FIELDS.contains(field)) path += (path.isEmpty() ? "" : ".") + field;
            }
            throw AiFailure.invalidDraft(position(type,path),path.isEmpty() ? "草稿缺少必填字段或字段类型不正确。" : "字段 " + path + " 缺失或类型不正确。");
        } catch (Exception failure) { throw new AiFailure(AiFailure.Code.INVALID_OUTPUT); }
        if (result == null) invalid();
        var violations = validator.validate(result);
        if (!violations.isEmpty()) {
            var fields = new TreeSet<String>();
            for (var violation : violations) {
                var path = new StringBuilder();
                for (var node : violation.getPropertyPath()) {
                    if (node.getIndex() != null) path.append('[').append(node.getIndex()).append(']');
                    if (node.getName() != null && DRAFT_FIELDS.contains(node.getName())) {
                        if (!path.isEmpty()) path.append('.');
                        path.append(node.getName());
                    }
                }
                if (!path.isEmpty()) fields.add(path.toString());
            }
            var path=fields.isEmpty()?"":fields.first();
            throw AiFailure.invalidDraft(position(type,path),path.isEmpty() ? "草稿的必填值、范围或长度不符合要求。" : "字段 " + path + " 的值或长度超出允许范围。");
        }
        return result;
    }
    private static final Set<String> DRAFT_FIELDS = Set.of("schemaVersion","mode","revision","title","startDate","endDate","restDays","stages","items","localId","note","dueDate","plannedMinutes","stageId","prerequisites","draftRevision","changes","type","target","item","baseVersions");
    private static String position(Class<?> type,String path) {
        String root=type==Patch.class?"$.patch":"$.draft";
        return path.isEmpty()?root:root+(path.startsWith("[")?"":".")+path;
    }
    private static void invalid() { throw new AiFailure(AiFailure.Code.INVALID_OUTPUT); }
}
