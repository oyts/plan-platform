package com.oyts.planplatform.ai;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.regex.Pattern;

/** Facts extracted from user text only. Later explicit values replace earlier values. */
final class AiConversationMemory {
    private static final Pattern GENERATE = Pattern.compile("生成.{0,10}(草稿|计划|路线)|制定.{0,10}计划|帮我安排|你来安排|你帮我安排|你决定|按这个(?:生成|制定|安排)|出一份|^(?:好[的呀]?|可以)?[，, ]*(?:开始|直接)?(?:生成|开始安排)[吧呀。！! ]*$");
    private static final Pattern NEGATE = Pattern.compile("(?:不(?:要|用)?|别)(?:急着|立刻|再|先|帮我){0,2}(?:生成|制定)|(?:^|先|暂时|现在|还)(?:不(?:要|用)?|别)(?:急着|立刻|再|先|帮我){0,2}安排|只(?:想|是)?(?:讨论|了解|聊聊|给建议)|不要.{0,6}草稿|(?:怎么|如何|怎样).{0,8}(?:生成|制定|安排)");
    private static final Pattern KEEP = Pattern.compile("^(好[的呀]?[,，、。 ]*)?(?:好[的呀]?|可以|就这样|就?按(?:照)?这个(?:来)?|没问题|确定|我?确认)[。！! ]*$");
    private static final Pattern REVISE = Pattern.compile("改成|改为|换成|把.+(?:改|调整)|重新(?:生成|安排)|修订|补齐|调(?:长|短|整)|延到|周末.{0,4}(?:休息|不要安排)|第[一二三四五六七八九十0-9]+周.{0,8}(?:太多|太少|太紧|太松)");
    private static final Pattern WEEKLY = Pattern.compile("每周\\s*(?:改成|改为)?\\s*(?:学习|安排|练习|做)?\\s*([1-7一二两三四五六七])\\s*(?:天|次)");
    private static final Pattern MINUTES = Pattern.compile("(?:每天|每次|一次)\\s*(?:改成|改为)?\\s*(?:最多|只(?:有|能)|大约|约|不超过|学习|投入)?\\s*(半个?小时|一个半小时|[0-9]{1,4}\\s*(?:分钟|个?半小时|个?小时)|[一二两三四五六七八九十]\\s*(?:个?半小时|个?小时))");
    private static final Pattern EARLY_MID_LATE = Pattern.compile("(?:(20[0-9]{2})\\s*年)?\\s*(1[0-2]|[1-9])\\s*月\\s*(上旬|中旬|下旬)");
    private static final Pattern DATE = Pattern.compile("(?<![0-9])(20[0-9]{2})[-年](1[0-2]|0?[1-9])[-月]([0-3]?[0-9])日?");
    private static final Pattern DURATION = Pattern.compile("(?<![第0-9])([1-9][0-9]?|[一二两三四五六七八九十])(个月|个?周)(?![一二三四五六日天])");
    private static final Pattern REST = Pattern.compile("(周六(?:、|和|与|及|\\s|，)*周日|周末)\\s*(?:都)?(?:休息|不要安排|不安排)|(?:休息日(?:是|改为|改成)?|只在)\\s*(周日|周六)|(?<!不)(周日|周六)\\s*休息|不(?:再)?设休息日|每天都(?:学习|安排|练习)");
    private static final Pattern GOAL = Pattern.compile("(?:目标(?:改为|改成|是)|(?:我)?(?:想|要|准备)(?:先)?(?:学习|复习|备考)|应对)([^。！？；，,\n]{2,100})");

    record Facts(String goal, LocalDate start, LocalDate end, String approximateDeadline, Integer durationWeeks, Integer durationMonths,
                 Integer weeklyDays, Integer dailyMinutes, List<Integer> restDays,
                 boolean openEnded, int clarifications) {
        Facts withClarification() {
            return new Facts(goal, start, end, approximateDeadline, durationWeeks, durationMonths, weeklyDays, dailyMinutes,
                restDays, openEnded, Math.min(2, clarifications + 1));
        }
    }

    record Action(AiConversationService.Intent intent, String mode) {}

    static Facts empty() { return new Facts(null, null, null, null, null, null, null, null, null, false, 0); }

    private AiConversationMemory() {}

    static Facts update(Facts previous, String message, LocalDate today) {
        String goal = previous.goal();
        var goalMatcher = GOAL.matcher(message);
        if (goalMatcher.find() && (goal == null || message.contains("目标改"))) goal = goalMatcher.group(1).strip();
        var weekly = WEEKLY.matcher(message);
        Integer weeklyDays = weekly.find() ? Integer.valueOf(number(weekly.group(1))) : previous.weeklyDays();
        var minutes = MINUTES.matcher(message);
        Integer daily = previous.dailyMinutes();
        if (minutes.find()) {
            int amount = minutes(minutes.group(1).replaceAll("\\s+", ""));
            if (amount >= 1 && amount <= 1440) daily = amount;
        }
        LocalDate start = previous.start();
        LocalDate end = previous.end();
        Integer weeks = previous.durationWeeks();
        Integer months = previous.durationMonths();
        String approximate = previous.approximateDeadline();
        boolean open = previous.openEnded();
        var dates = DATE.matcher(message);
        while (dates.find()) {
            try {
                var date = LocalDate.of(Integer.parseInt(dates.group(1)), Integer.parseInt(dates.group(2)), Integer.parseInt(dates.group(3)));
                String before = message.substring(Math.max(0, dates.start()-12), dates.start());
                String after = message.substring(dates.end(), Math.min(message.length(), dates.end()+5));
                if (before.matches("(?s).*(从|开始(?:日)?(?:改为|改成)?|起始(?:日)?(?:改为|改成)?)\\s*$") || after.startsWith("开始")) start = date;
                else { end = date; approximate = null; open = false; }
            } catch (java.time.DateTimeException ignored) {
                // Keep the previous valid date when a new expression is not a calendar date.
            }
        }
        if (message.contains("从明天开始") || message.contains("明天开始")) start = today.plusDays(1);
        if (message.contains("从今天开始") || message.contains("今天开始")) start = today;
        var duration=DURATION.matcher(message);
        if(duration.find()) {
            int count=number(duration.group(1));
            if (count>0 && count<=52) {
                weeks=duration.group(2).endsWith("周")?count:null;
                months=duration.group(2).endsWith("月")?count:null;
                open=false;
            }
        }
        var approx = EARLY_MID_LATE.matcher(message);
        if (approx.find()) {
            int month = Integer.parseInt(approx.group(2));
            int year = approx.group(1) == null ? today.getYear() + (month < today.getMonthValue() ? 1 : 0) : Integer.parseInt(approx.group(1));
            approximate = year + "年" + month + "月" + approx.group(3);
            end = null;
            open = false;
        }
        if (message.matches("(?s).*(没有|不设|取消|不要设置)(固定)?(截止|结束)日期.*")) {
            end = null;
            approximate = null;
            weeks = null;
            months = null;
            open = true;
        }
        var rest = REST.matcher(message);
        List<Integer> days = previous.restDays();
        if (rest.find()) {
            String match = rest.group();
            days = match.contains("周末") || match.contains("周六") && match.contains("周日") ? List.of(6,7)
                : match.contains("周六") ? List.of(6) : match.contains("周日") ? List.of(7) : List.of();
        }
        return new Facts(goal, start, end, approximate, weeks, months, weeklyDays, daily, days, open, previous.clarifications());
    }

    static Action action(Facts facts, String mode, String recommendedMode, String message, String lastProposal, boolean hasDraft) {
        boolean accepted = KEEP.matcher(message.strip()).matches() && lastProposal != null
            && lastProposal.matches("(?s).*(可以|是否|要不要|确认|准备|建议).{0,35}(生成|安排|规划|周期计划|目标路线|今日待办).*");
        if (NEGATE.matcher(message).find() || !(accepted || GENERATE.matcher(message).find() || hasDraft && REVISE.matcher(message).find())) {
            return new Action(AiConversationService.Intent.DIALOGUE, mode);
        }
        if (mode == null) {
            if (facts.end() != null || facts.approximateDeadline() != null || facts.durationWeeks() != null || facts.durationMonths() != null) mode = "PLAN";
            else if (facts.openEnded()) mode = "ROUTE";
            else if (recommendedMode != null) mode = recommendedMode;
            else if (facts.goal() != null) mode = "ROUTE";
        }
        if (mode == null) return new Action(AiConversationService.Intent.DIALOGUE, null);
        return new Action(hasDraft ? AiConversationService.Intent.REVISE : AiConversationService.Intent.GENERATE, mode);
    }

    static AiPlanCoverage.Rule delegatedCoverage(Facts facts, String message, LocalDate today) {
        if (!message.matches("(?s).*(帮我安排|你来安排|你决定|剩下的).*$") || facts.dailyMinutes() == null || facts.weeklyDays() == null) return null;
        LocalDate end = facts.end();
        if (end == null && facts.approximateDeadline() != null) {
            var matcher = EARLY_MID_LATE.matcher(facts.approximateDeadline());
            if (matcher.matches()) {
                var month = YearMonth.of(Integer.parseInt(matcher.group(1)), Integer.parseInt(matcher.group(2)));
                end = month.atDay(switch (matcher.group(3)) { case "上旬" -> 10; case "中旬" -> 15; default -> month.lengthOfMonth(); });
            }
        }
        var start = facts.start() == null ? today : facts.start();
        if(end==null && facts.durationWeeks()!=null)end=start.plusWeeks(facts.durationWeeks()).minusDays(1);
        if(end==null && facts.durationMonths()!=null)end=start.plusMonths(facts.durationMonths()).minusDays(1);
        if (end == null) return null;
        var rest = facts.restDays() == null ? facts.weeklyDays() <= 5 ? List.of(6,7) : List.<Integer>of() : facts.restDays();
        try {
            return AiPlanCoverage.validate(new AiPlanCoverage.Rule(AiPlanCoverage.Frequency.WEEKLY, start, end, rest, facts.weeklyDays(), facts.dailyMinutes()));
        } catch (IllegalArgumentException invalid) { return null; }
    }

    static AiPlanCoverage.Rule reviseCoverage(AiPlanCoverage.Rule current,Facts facts) {
        return AiPlanCoverage.validate(new AiPlanCoverage.Rule(facts.weeklyDays()==null?current.frequency():AiPlanCoverage.Frequency.WEEKLY,
            facts.start()==null?current.startDate():facts.start(),
            facts.end()==null?current.endDate():facts.end(),
            facts.restDays()==null?current.restDays():facts.restDays(),
            facts.weeklyDays()==null?current.weeklyDays():facts.weeklyDays(),
            facts.dailyMinutes()==null?current.dailyMinutes():facts.dailyMinutes()));
    }

    private static int number(String raw) {
        if (Character.isDigit(raw.charAt(0))) return Integer.parseInt(raw);
        return " 一二三四五六七八九十".indexOf(raw.replace('两','二'));
    }

    private static int minutes(String value) {
        if (value.equals("半小时") || value.equals("半个小时")) return 30;
        int index = 0;
        while (index < value.length() && Character.isDigit(value.charAt(index))) index++;
        int n = number(index == 0 ? value.substring(0,1) : value.substring(0,index));
        return value.endsWith("分钟") ? n : 60*n + (value.contains("半") ? 30 : 0);
    }
}
