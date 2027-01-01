import type { AiCoverageRule, AiDraft, AiSession } from './aiPlanning';
import { validScheduleDate } from './scheduleWindow';
import { shiftDate } from './todos';

export interface AiCoverageRequirements extends Partial<AiCoverageRule> {
  goal?: string;
  durationDays?: number;
  approximateDeadline?: string;
  durationMonths?: number;
}

const digits = '零一二三四五六七八九';
const amount = String.raw`(?:\d+(?:\.\d+)?|[零一二两三四五六七八九十百]+)`;
const date = String.raw`(?:\d{4}-\d{1,2}-\d{1,2}|\d{4}年\s*\d{1,2}月\s*\d{1,2}日)`;
const dateRange = new RegExp(`(${date})\\s*(?:开始)?\\s*(?:到|至|~|～|—)\\s*(${date})`);
const startDate = new RegExp(`(?:从|开始日期[：:]?\\s*)\\s*(${date})(?:\\s*(?:起|开始))?|(${date})\\s*(?:起|开始)`);
const endDate = new RegExp(`(?:到|截至|结束日期[：:]?)\\s*(${date})|(${date})\\s*(?:结束|截止)`);
const duration = new RegExp(`(?:用|为期|持续|周期(?:为|是|改成)?[：:]?|计划跨度[：:]?)?\\s*(${amount})\\s*(?:个\\s*)?(星期|周|天)(?![一二三四五六日天末\\d次]|\\s*(?:左右|上下|以上|以内))`);
const hours = new RegExp(`(${amount})\\s*个?\\s*(半)?\\s*小时(?:\\s*(${amount})\\s*分钟)?`);
const minutes = new RegExp(`(${amount})\\s*分钟`);
const weekly = new RegExp(`每周\\s*(?:只|固定)?(?:安排|学习|复习|练习|排)?\\s*(${amount})\\s*(?:次|天)`);
const weekdays = /(?:周|星期)([一二三四五六日天])(?:[、和及与](?:(?:周|星期)?[一二三四五六日天]))*(?:(?:都|固定)?休息|不安排)/;

function numberOf(value: string) {
  if (/^\d/.test(value)) return Number(value);
  let sum = 0, digit = 0;
  for (const char of value.replace(/两/g, '二')) {
    if (char === '十' || char === '百') {
      sum += (digit || 1) * (char === '十' ? 10 : 100);
      digit = 0;
    } else digit = digits.indexOf(char);
  }
  return sum + digit;
}

function isoDate(value: string) {
  const [year, month, day] = value.match(/\d+/g) ?? [];
  const normalized = `${year}-${month?.padStart(2, '0')}-${day?.padStart(2, '0')}`;
  return validScheduleDate(normalized) ? normalized : undefined;
}

export function shiftCoverageDate(value: string, offset: number) {
  if (!validScheduleDate(value)) return '';
  const shifted = shiftDate(value, offset);
  return validScheduleDate(shifted) ? shifted : '';
}

function readRequirements(text: string) {
  const result: AiCoverageRequirements = {};
  for (const line of text.normalize('NFKC').split(/(?<=[。；;！？!?])|\n/)) {
    if (/[?？]$|不确定|没(?:有)?决定|待定|二选一|还是|或者|是否|可不可以/.test(line.trim())) continue;
    for (const clause of line.split(/[,，]/)) {
      const part = clause.trim().replace(/[。;!]+$/, '');
      if (!part || /^(?:如果|假设|或|比如|例如|不要|暂不|可能|大概想)/.test(part)) continue;
      const range = part.match(dateRange);
      if (range) {
        const from = isoDate(range[1]), to = isoDate(range[2]);
        if (from && to && from <= to) Object.assign(result, { startDate: from, endDate: to });
      } else {
        const from = part.match(startDate), to = part.match(endDate);
        if (from) result.startDate = isoDate(from[1] || from[2]);
        if (to) result.endDate = isoDate(to[1] || to[2]);
      }

      const perWeek = part.match(weekly);
      if (perWeek) {
        const days = numberOf(perWeek[1]);
        if (Number.isInteger(days) && days >= 1 && days <= 7) Object.assign(result, { frequency: 'WEEKLY', weeklyDays: days });
      } else if (/(?:每(?:个)?(?:工作日|学习日)|每(?:天|日)都)\s*(?:都|均)?\s*(?:安排|学习|复习|练习|排|做)(?!不)/.test(part)) {
        Object.assign(result, { frequency: 'WORKDAYS', weeklyDays: null });
      }

      const rest = part.match(weekdays);
      if (/(?:不设|不安排|取消|没有)(?:固定)?休息日|每天都不休息/.test(part)) result.restDays = [];
      else if (/周末(?:固定|都)?(?:休息|不安排)/.test(part)) result.restDays = [6, 7];
      else if (rest) result.restDays = [...new Set([...rest[0].replace(/星期|周/g, '').matchAll(/[一二三四五六日天]/g)]
        .map(([day]) => day === '日' || day === '天' ? 7 : digits.indexOf(day)))].sort();

      const daily = part.match(/(?:每(?:天|日|个工作日)|工作日)([^，,。；;]{0,44})/)?.[1];
      if (daily && !/或|到[\s\d一二三四五六七八九十]|至[\s\d一二三四五六七八九十]|[\d一二三四五六七八九十][-~～][\d一二三四五六七八九十]/.test(daily)) {
        const timeHours = daily.match(hours), timeMinutes = daily.match(minutes);
        const total = timeHours ? (numberOf(timeHours[1]) + (timeHours[2] ? 0.5 : 0)) * 60 + (timeHours[3] ? numberOf(timeHours[3]) : 0)
          : /半小时/.test(daily) ? 30 : timeMinutes ? numberOf(timeMinutes[1]) : 0;
        if (Number.isInteger(total) && total >= 1 && total <= 1440) result.dailyMinutes = total;
      }

      const span = !/每周|周末|星期[一二三四五六日天]|第\s*[\d一二三四五六七八九十]+\s*[周天]/.test(part) && part.match(duration);
      if (span) {
        const days = numberOf(span[1]) * (span[2] === '天' ? 1 : 7);
        if (Number.isInteger(days) && days >= 1 && days <= 715) result.durationDays = days;
      }
      const goal = part.match(/^(?:规划目标|学习目标|目标)[：:]\s*(.{1,240})$/)?.[1]
        ?? part.match(/^(?:我想|我希望|我需要|想|希望|我要)?\s*(?:用[\d一二两三四五六七八九十]+\s*(?:周|天)\s*)?(学习|复习|备考|练习|准备|完成|掌握)(.{1,220})$/)?.[0];
      if (goal && !/每天|每周|休息日/.test(goal)) result.goal = goal.trim();
    }
  }
  return result;
}

export function aiCoverageRequirements(session: AiSession | null, draft: AiDraft | null, input: string): AiCoverageRequirements {
  const facts = session?.conversationFacts;
  const prior = readRequirements(session?.requirementsText?.trim() || (!facts && session?.turns.map(turn => turn.message).join('\n')) || '');
  const current = readRequirements(input);
  const confirmed = session?.coverage;
  const fromFacts: AiCoverageRequirements = facts ? {
    ...(facts.start && validScheduleDate(facts.start) ? {startDate:facts.start} : {}),
    ...(facts.openEnded ? {endDate:undefined,durationDays:undefined} : facts.end && validScheduleDate(facts.end) ? {endDate:facts.end} : {}),
    ...(facts.approximateDeadline ? {approximateDeadline:facts.approximateDeadline} : {}),
    ...(facts.durationWeeks ? {durationDays:facts.durationWeeks * 7} : {}),
    ...(facts.durationMonths ? {durationMonths:facts.durationMonths} : {}),
    ...(facts.weeklyDays !== null ? {frequency:'WEEKLY',weeklyDays:facts.weeklyDays} : {}),
    ...(facts.dailyMinutes !== null ? {dailyMinutes:facts.dailyMinutes} : {}),
    ...(facts.restDays !== null ? {restDays:facts.restDays} : {}),
  } : {};
  const initial: AiCoverageRequirements = {
    startDate: draft?.startDate ?? undefined,
    endDate: draft?.endDate ?? undefined,
    restDays: draft?.restDays,
    ...prior,
    ...fromFacts,
    ...confirmed,
    ...current,
    goal: current.goal ?? facts?.goal ?? prior.goal ?? draft?.title,
  };
  if ((confirmed || draft?.endDate) && !current.durationDays) initial.durationDays = undefined;
  if (current.durationDays && !current.endDate) initial.endDate = undefined;
  if (initial.startDate && initial.endDate && initial.startDate > initial.endDate) {
    if (current.endDate && !current.startDate) initial.startDate = undefined;
    else initial.endDate = undefined;
  }
  return initial;
}
