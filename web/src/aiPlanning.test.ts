import { expect, it } from 'vitest';
import { aiInitialMode, aiPending, aiAppliedPath, aiState, aiExternalPrompt, aiNativeResumePath, aiOutlineCoverage, type AiDraft, type AiSession } from './aiPlanning';
it('validates the three explicit entry modes without falling back to a different mode', () => {
  expect(aiInitialMode('plan')).toBe('PLAN'); expect(aiInitialMode('ROUTE')).toBe('ROUTE'); expect(aiInitialMode('TODO')).toBe('TODO');
  expect(aiInitialMode('other')).toBeNull(); expect(aiInitialMode(['PLAN'])).toBeNull();
});
it('only polls admitted unfinished requests and distinguishes uncertain results', () => {
  expect(aiPending(null)).toBe(false);
  for (const state of ['QUEUED', 'RUNNING', 'FAILED', 'UNKNOWN', 'SUCCEEDED']) expect(aiPending({ turns: [{ state }] } as AiSession)).toBe(['QUEUED', 'RUNNING'].includes(state));
  expect(aiState('UNKNOWN')).toContain('暂时占用'); expect(aiState('FAILED')).toContain('退回');
});
it('refuses external or unexpected apply-result navigation', () => {
  const id = '00000000-0000-0000-0000-000000000001';
  for (const path of ['/todos', `/plans/${id}`, `/mainlines?line=${id}`]) expect(aiAppliedPath(path)).toBe(path);
  for (const path of ['//evil.test', 'javascript:alert(1)', '/members', 'https://plan.zijun701.cn/todos', null]) expect(aiAppliedPath(path)).toBeNull();
});
it('supplies a clearly labelled external AI JSON format without real user data', () => {
  for (const mode of ['PLAN', 'ROUTE', 'TODO'] as const) { const prompt = aiExternalPrompt(mode); expect(prompt).toContain(`"mode": "${mode}"`); expect(prompt).toContain('格式示例，不是我的真实计划'); expect(prompt).toContain('不要声称已创建'); }
});
it('retains an exact native AI reply link with its session only', () => {
  const session='00000000-0000-0000-0000-000000000001', turn='00000000-0000-0000-0000-000000000002';
  const path=`/ai?session=${session}&turnId=${turn}`;
  expect(aiNativeResumePath('#'+path)).toBe(path);
  expect(aiNativeResumePath(`#/ai?turnId=${turn}`)).toBeNull();
  expect(aiNativeResumePath(`#${path}&turnId=${turn}`)).toBeNull();
});
it('prefills an outline from actual counts and confirmed constraints', () => {
  const draft:AiDraft={schemaVersion:1,mode:'PLAN',title:'申论与行测',revision:0,startDate:'2027-01-04',endDate:'2027-03-15',restDays:[6,7],stages:[],
    items:Array.from({length:53},(_,i)=>({localId:String(i),title:'练习',note:'',dueDate:'2027-01-04',plannedMinutes:30,stageId:null,prerequisites:[]}))};
  const summary=aiOutlineCoverage(draft,{frequency:'WEEKLY',startDate:'2027-01-04',endDate:'2027-03-15',weeklyDays:5,dailyMinutes:30,restDays:[6,7]});
  for(const value of ['申论与行测','53 项','2027-01-04 至 2027-03-15','每周安排 5 天','每天最多 30 分钟','星期六、星期日']) expect(summary).toContain(value);
  expect(aiOutlineCoverage(draft)).not.toContain('每天最多');
});
