import { describe, expect, it } from 'vitest';
import { aiCoverageRequirements, shiftCoverageDate } from './aiCoverageRequirements';
import type { AiSession } from './aiPlanning';

const session: AiSession = {
  id: 'synthetic', mode: 'PLAN', recommendedMode: 'PLAN', version: 1, draft: null, applied: null, expiresAt: '',
  turns: [{ id: 'turn', state: 'SUCCEEDED', message: '我想用六周学习 Agent 开发，周末休息，每天最多三个半小时。',
    reply: '2027-01-06 开始，每周安排 4 次，每天安排 90 分钟。', error: null, createdAt: '' }],
};

describe('AI requirements card', () => {
  it('takes stated constraints from user text without deriving a schedule from available time', () => {
    expect(aiCoverageRequirements(session, null, '')).toMatchObject({ durationDays: 42, restDays: [6, 7], dailyMinutes: 210 });
    expect(aiCoverageRequirements(session, null, '').frequency).toBeUndefined();
    expect(aiCoverageRequirements(session, null, '').startDate).toBeUndefined();
    expect(shiftCoverageDate('2027-01-04', 41)).toBe('2027-02-14');
  });

  it('handles clear corrections, full dates and weekday lists', () => {
    const notes = { ...session, requirementsText: '2027年1月4日至2027年2月14日，每周安排四次，周二、周五休息，每天最多2小时15分钟。\n改成每周安排三次，每天最多半小时。' };
    expect(aiCoverageRequirements(notes, null, '')).toMatchObject({
      startDate: '2027-01-04', endDate: '2027-02-14', frequency: 'WEEKLY', weeklyDays: 3, restDays: [2, 5], dailyMinutes: 30,
    });
  });

  it('preserves explicit confirmation over old notes and accepts a newer composer correction', () => {
    const coverage = { startDate: '2027-01-04', endDate: '2027-01-10', frequency: 'WORKDAYS', weeklyDays: null, restDays: [], dailyMinutes: 45 } as const;
    const confirmed = { ...session, coverage: { ...coverage, restDays: [] } };
    expect(aiCoverageRequirements(confirmed, null, '')).toMatchObject(coverage);
    expect(aiCoverageRequirements(confirmed, null, '').durationDays).toBeUndefined();
    expect(aiCoverageRequirements(confirmed, null, '每周安排2次，周日休息。')).toMatchObject({ frequency: 'WEEKLY', weeklyDays: 2, restDays: [7], dailyMinutes: 45 });
  });

  it('leaves alternatives, invalid dates and questions for the user to resolve', () => {
    const result = aiCoverageRequirements(null, null, '每周安排3次还是4次？每天最多两小时可以吗？每天最多2到3小时。2027-02-30开始。');
    expect(result).toMatchObject({ startDate: undefined });
    expect(result.frequency).toBeUndefined();
    expect(result.dailyMinutes).toBeUndefined();
  });

  it('uses structured conditions, keeps approximate deadlines unconfirmed and accepts new user edits', () => {
    const remembered: AiSession = {
      ...session, requirementsText: '每天最多两小时。',
      conversationFacts: {
        goal:'备考申论和行测', start:null, end:null, approximateDeadline:'2027年3月中旬',
        durationWeeks:null, durationMonths:null, weeklyDays:5,dailyMinutes:30,restDays:[],openEnded:false,clarifications:0,
      },
    };
    expect(aiCoverageRequirements(remembered,null,'')).toMatchObject({goal:'备考申论和行测',weeklyDays:5,dailyMinutes:30,restDays:[],approximateDeadline:'2027年3月中旬'});
    expect(aiCoverageRequirements(remembered,null,'')).not.toHaveProperty('endDate','2027-03-15');
    expect(aiCoverageRequirements(remembered,null,'每天最多45分钟。').dailyMinutes).toBe(45);
  });
});
