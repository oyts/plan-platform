package com.oyts.planplatform.ai;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/** Optional explanation for a periodic draft, separate from the executable plan. */
final class AiPlanOverview {
    private AiPlanOverview() {}

    record Phase(String title,String focus,String outcome,List<String> itemIds) {}
    record View(String approach,List<Phase> phases) {}

    static View fromReply(JsonNode value,AiDrafts.Draft draft) {
        if (draft == null || draft.mode() != AiDrafts.Mode.PLAN
            || !hasFields(value,Set.of("approach","phases"))) return null;

        var approach = text(value.path("approach"),220);
        var phases = value.path("phases");
        if (approach == null || !phases.isArray() || phases.isEmpty() || phases.size()>8) return null;

        int previous = 0;
        var result = new ArrayList<Phase>();
        for (var phase : phases) {
            if(!hasFields(phase,Set.of("title","focus","outcome","throughItem"))) return null;
            String title=text(phase.path("title"),60), focus=text(phase.path("focus"),180), outcome=text(phase.path("outcome"),180);
            var last=phase.path("throughItem");
            if(title==null || focus==null || outcome==null || !last.isIntegralNumber() || !last.canConvertToInt()) return null;
            int end=last.intValue();
            if(end<=previous || end>draft.items().size()) return null;
            var ids=draft.items().subList(previous,end).stream().map(AiDrafts.Item::localId).toList();
            result.add(new Phase(title,focus,outcome,ids));
            previous=end;
        }
        return previous==draft.items().size()?new View(approach,List.copyOf(result)):null;
    }

    private static boolean hasFields(JsonNode value,Set<String> expected) {
        if(!value.isObject() || value.size()!=expected.size())return false;
        return expected.stream().allMatch(value::hasNonNull);
    }

    private static String text(JsonNode value,int max) {
        if(!value.isTextual())return null;
        var text=value.textValue().strip();
        return text.isEmpty() || text.length()>max?null:text;
    }
}
