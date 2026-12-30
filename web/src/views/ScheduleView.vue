<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch, type ComponentPublicInstance } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, apiMessage, currentQueueOwner,serverScope } from '@/api/client';
import {formatLedgerSeconds, scheduleCarryoverParams, schedulePages, scheduleWeek, SCHEDULE_PAGE_SIZE, validScheduleDate} from '@/scheduleWindow';
import LocalBadge from '@/components/LocalBadge.vue';
import AppSheet from '@/components/AppSheet.vue';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import { provideStarboundFields } from '@/ui-foundation/starboundFields';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import { useMobileLayout } from '@/useMobileLayout';
import { requiresConnection } from '@/connectionState';
import { isPlanRestDay, restDaySummary } from '@/restDays';
import {usesAndroidPilotLayout,usesWebPilotLayout,usesWorkspaceLayout,usesWebWorkspaceLayout} from '@/workspaceLayout';
import { localDate, shiftDate } from '@/todos';
import type { Milestone, Plan, Progress, Task, PageResponse } from '@/types';

const route = useRoute();
const narrow = useMobileLayout();
const mobile = computed(() => narrow.value || usesAndroidPilotLayout(route.path));
const router = useRouter();
const desk = computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout(route.path));
const starSchedule = provideStarboundFields(() => usesWebPilotLayout(route.path) || usesAndroidPilotLayout(route.path));
const plans = ref<Plan[]>([]);
const planId = ref(typeof route.query.plan === 'string' ? route.query.plan : '');
const anchor = ref(validScheduleDate(route.query.date) ? route.query.date : localDate());
const tasks = ref<Task[]>([]);
const milestones = ref<Milestone[]>([]);
const error = ref('');
const notice = ref('');
const loading = ref(false);
const ready = ref(false);
const busy = ref(false);
const selected = ref<Task | null>(null);
const inspector = ref<HTMLElement | ComponentPublicInstance>();
const milestoneOwners = ref<Record<string,string>>({});
const pendingPlacements = new Map<string,Task>();
let scheduleRequest=0;
onUnmounted(()=>{scheduleRequest++;});
let pendingFocus = typeof route.query.task==='string' ? route.query.task : '';
const draft = reactive({ status: 'PENDING', note: '', deferTo: '', manualMinutes: 0 as number | '', acceptanceChecks: [] as boolean[] });

function dateFrom(value: string) { return new Date(`${value}T00:00:00`); }
function duration(seconds: number) { const h = Math.floor(seconds / 3600); const m = Math.floor(seconds % 3600 / 60); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }
function dayLabel(value: string) { return dateFrom(value).toLocaleDateString('zh-CN', { weekday: 'short' }); }
function dayKind(value:string){
  if(!desk.value) return isPlanRestDay(value,activePlan.value?.restDays)?'休息日 / 可补做':'计划日';
  const rows=eligiblePlans.value.filter(plan=>plan.startDate<=value && plan.endDate>=value);
  const rest=rows.filter(plan=>isPlanRestDay(value,plan.restDays)).length;
  return !rows.length?'无周期安排':rest===rows.length?'休息日 · 可补做':rest?'部分计划休息':'计划日';
}
const week = computed(()=>scheduleWeek(anchor.value));
const firstDay = computed(()=>desk.value?week.value.from:anchor.value);
const dates = computed(() => Array.from({ length: 7 }, (_, index) => shiftDate(firstDay.value, index)));
const activePlan = computed(() => plans.value.find(plan => plan.id === planId.value) ?? null);
const eligiblePlans = computed(()=>activePlan.value?[activePlan.value]:desk.value?plans.value.filter(plan=>!plan.archived):[]);
const planNames = computed(()=>new Map(plans.value.map(plan=>[plan.id,plan.name])));
const planOptions = computed(()=>[{value:'',label:'全部计划'},...plans.value.filter(plan=>!plan.archived).map(plan=>({value:plan.id,label:plan.name}))]);
const stateNames:Record<string,string>={PENDING:'待开始',RUNNING:'进行中',PAUSED:'已暂停',PARTIAL:'部分完成',SKIPPED:'已跳过',COMPLETED:'已完成'};
const stateOptions = computed(()=>Object.entries(stateNames).filter(([value])=>value!=='RUNNING'||selected.value?.progress.status==='RUNNING').map(([value,label])=>({value,label})));
function visibleStatus(status:string){return status==='DEFERRED'?'PENDING':status;}
function stateLabel(status:string){return stateNames[visibleStatus(status)]??'状态待确认';}
const manualTarget = computed(() => typeof draft.manualMinutes==='number' && Number.isSafeInteger(draft.manualMinutes) && draft.manualMinutes>=0 && draft.manualMinutes<=1440 ? draft.manualMinutes*60 : null);
const milestonesByDate = computed(() => {
  const groups = new Map<string, Milestone[]>();
  for (const milestone of milestones.value) {
    const rows = groups.get(milestone.date) ?? [];
    rows.push(milestone); groups.set(milestone.date, rows);
  }
  return groups;
});
const tasksByDate = computed(() => {
  const groups = new Map(dates.value.map(date => [date, [] as Task[]]));
  for (const task of tasks.value) {
    const scheduled = task.progress.deferTo || task.date;
    groups.get(scheduled)?.push(task);
  }
  for (const rows of groups.values()) rows.sort((a, b) => (a.startTime ?? '99:99').localeCompare(b.startTime ?? '99:99') || a.sortOrder - b.sortOrder);
  return groups;
});
const selectedDay = computed(() => selected.value ? (selected.value.progress.deferTo || selected.value.date) : '');
const canComplete = computed(() => draft.acceptanceChecks.every(Boolean));

async function loadPlans() {
  plans.value = (await api.get<Plan[]>('/plans')).data;
  if (!plans.value.some(plan => plan.id === planId.value && (!desk.value || !plan.archived))) planId.value = desk.value?'':plans.value[0]?.id ?? '';
}
async function loadSchedule() {
  const request=++scheduleRequest;
  const ids=eligiblePlans.value.map(plan=>plan.id);
  if (!ids.length) { tasks.value=[];milestones.value=[];selected.value=null;loading.value=false;return; }
  loading.value = true; error.value = '';
  const owner=currentQueueOwner(),scope=serverScope(),id=planId.value,from=dates.value[0],to=dates.value[6], placed=desk.value;
  const matching=new Set(ids);
  const context=()=>request===scheduleRequest&&owner===currentQueueOwner()&&scope===serverScope()&&id===planId.value&&from===dates.value[0]&&placed===desk.value;
  try {
    const fetchPlans=async()=>{
      const rows:{id:string;planned:Task[];milestones:Milestone[]}[]=[];
      for(let start=0;start<ids.length;start+=4){
        if(!context())return rows;
        const group=await Promise.all(ids.slice(start,start+4).map(async key=>{
          const [planned,marks]=await Promise.all([
            schedulePages<Task>(async page=>{
              if(!context())throw Error('日程范围已变化。');
              return (await api.get<PageResponse<Task>>(`/plans/${key}/tasks/page`,{params:{from,to,page,size:SCHEDULE_PAGE_SIZE}})).data;
            }),
            api.get<Milestone[]>(`/plans/${key}/milestones`),
          ]);
          return {id:key,planned,milestones:marks.data};
        }));
        rows.push(...group);
      }
      return rows;
    };
    const [rows, carryover] = await Promise.all([
      fetchPlans(),
      api.get<Task[]>('/tasks/carryover', { params: scheduleCarryoverParams(from,to,placed) }),
    ]);
    if(!context())return;
    const found=new Map<string,Task>();
    for(const task of [...rows.flatMap(row=>row.planned),...carryover.data].filter(task=>!placed||matching.has(task.planId))){
      const existing=found.get(task.id);
      if(!existing||task.progress.version>=existing.progress.version)found.set(task.id,task);
    }
    if(placed){
      // A 0.1.26 server lists only DEFERRED. Keep acknowledged changes visible in
      // this open page until a server with placement-aware carryover is available.
      for(const [key,task] of pendingPlacements){
        const fresh=found.get(key);
        if(fresh&&fresh.progress.version>=task.progress.version){pendingPlacements.delete(key);continue;}
        const day=task.progress.deferTo||task.date;
        if(matching.has(task.planId)&&day>=from&&day<=to)found.set(key,task);
      }
    }
    tasks.value = [...found.values()];
    milestones.value = rows.flatMap(row=>row.milestones);
    milestoneOwners.value = Object.fromEntries(rows.flatMap(row=>row.milestones.map(mark=>[mark.id,row.id])));
    if (selected.value) selected.value = tasks.value.find(task => task.id === selected.value?.id) ?? null;
    const focused = tasks.value.find(task => task.id===pendingFocus);
    if (focused) { pendingFocus=''; select(focused); }
  } catch (exception) {
    if(context()){
      tasks.value=[];milestones.value=[];selected.value=null;
      error.value=apiMessage(exception)+(placed&&!id&&requiresConnection()?' 可以切换到已预加载的单个计划。':'');
    }
  }
  finally { if(request===scheduleRequest)loading.value = false; }
}
function select(task: Task) {
  if(busy.value)return;
  const newTask=selected.value?.id!==task.id;
  selected.value = task;
  notice.value = '';
  draft.status = desk.value ? visibleStatus(task.progress.status) : task.progress.status;
  draft.note = task.progress.note ?? '';
  draft.deferTo = task.progress.deferTo ?? '';
  draft.manualMinutes = desk.value?'':0;
  draft.acceptanceChecks = task.acceptance.map((_, index) => task.progress.acceptanceChecks[index] ?? false);
  if(desk.value && newTask)void nextTick(()=>{if(inspector.value instanceof HTMLElement)inspector.value.scrollTop=0;});
}
function refreshSelection(task:Task,result:Progress,syncDraft=true){
  if(!desk.value||selected.value?.id!==task.id)return;
  const saved={...task,progress:result};
  selected.value=saved;
  if(result.deferTo)pendingPlacements.set(task.id,saved);
  else pendingPlacements.delete(task.id);
  if(syncDraft)draft.status=visibleStatus(result.status);
}
function navigateWeek(date:string){
  if(busy.value)return;
  if(!desk.value){anchor.value=date;return;}
  const {task: _task, ...query}=route.query;
  void router.replace({query:{...query,date}});
}
function changePlan(id:string){
  if(busy.value||planId.value===id)return;
  const {task: _task, ...query}=route.query;
  void router.replace({query:{...query,plan:id||undefined}});
}
async function saveState() {
  const task=selected.value;
  if (!task || busy.value || requiresConnection()) return;
  busy.value = true; error.value = ''; notice.value='';
  try {
    let progress:Progress;
    if (draft.status === 'COMPLETED') {
      if (!canComplete.value) throw new Error('请先确认全部验收标准，再完成任务。');
      progress=(await api.post<Progress>(`/tasks/${task.id}/complete`, { note: draft.note, acceptanceChecks: draft.acceptanceChecks, version: task.progress.version },
        desk.value&&task.progress.deferTo?{params:{keepPlacement:true}}:undefined)).data;
    } else {
      if(desk.value && task.progress.status==='RUNNING'&&draft.status!=='RUNNING')throw new Error('请先暂停正在运行的计时，再修改执行状态。');
      const unchangedCarry=desk.value && task.progress.status==='DEFERRED' && draft.status==='PENDING';
      progress=(await api.put<Progress>(`/tasks/${task.id}/progress`, { status: unchangedCarry?'DEFERRED':draft.status,
        note: draft.note, acceptanceChecks: draft.acceptanceChecks, deferTo: desk.value?task.progress.deferTo:null,
        skipReason: desk.value?task.progress.skipReason:'', version: task.progress.version })).data;
    }
    refreshSelection(task,progress);
    if(desk.value)notice.value=task.progress.deferTo && !progress.deferTo
      ? '已保存；当前服务器将已完成的补做任务归回原计划日期。' : '执行状态已保存。';
    await loadSchedule();
  } catch (exception) { error.value = apiMessage(exception); }
  finally { busy.value = false; }
}
async function deferTask() {
  const task=selected.value;
  if (!task || !validScheduleDate(draft.deferTo) || draft.deferTo<task.date || busy.value || requiresConnection() || desk.value&&task.progress.status==='RUNNING') return;
  busy.value = true; error.value = ''; notice.value='';
  try {
    const progress=(await api.post<Progress>(`/tasks/${task.id}/defer`, { deferTo: draft.deferTo, note: draft.note, version: task.progress.version })).data;
    refreshSelection(task,progress);
    if(desk.value)notice.value=`已安排在 ${draft.deferTo} 补做。`;
    await loadSchedule();
  } catch (exception) { error.value = apiMessage(exception); }
  finally { busy.value = false; }
}
async function addManualTime() {
  const task=selected.value, value=manualTarget.value;
  if (!task || busy.value || requiresConnection() || value===null || (desk.value ? task.progress.status==='RUNNING' : !value)) return;
  const seconds=desk.value?value-task.progress.accumulatedSeconds:value;
  if(desk.value&&seconds===0){notice.value='实际用时未变更。';return;}
  busy.value = true; error.value = ''; notice.value='';
  try {
    const result=(await api.post<Progress>(`/tasks/${task.id}/manual-time`, { seconds, version: task.progress.version })).data;
    refreshSelection(task,result,false);
    draft.manualMinutes = desk.value?'':0;
    if(desk.value)notice.value=`实际用时已更新为 ${formatLedgerSeconds(result.accumulatedSeconds)}。`;
    await loadSchedule();
  } catch (exception) { error.value = apiMessage(exception); }
  finally { busy.value = false; }
}
async function timer(type: 'start' | 'pause', progress: Progress) {
  const task=selected.value;
  if (!task || busy.value || requiresConnection()) return;
  busy.value = true; error.value = ''; notice.value='';
  try {
    const result=(await api.post<Progress>(`/tasks/${task.id}/timer/${type}`, null, { params: { version: progress.version } })).data;
    refreshSelection(task,result);
    if(desk.value)notice.value=type==='start'?'计时已开始。':'计时已暂停。';
    await loadSchedule();
  }
  catch (exception) { error.value = apiMessage(exception); }
  finally { busy.value = false; }
}

watch(desk, async()=>{if(ready.value){await loadPlans();await loadSchedule();}});
watch(anchor, loadSchedule);
onMounted(async () => { loading.value=true;try { await loadPlans(); ready.value=true; await loadSchedule(); } catch (exception) { error.value = apiMessage(exception); loading.value=false; } });
</script>

<template>
  <div class="page schedule-page" :class="{ 'schedule-focus': desk, 'schedule-focus--star': starSchedule }">
    <header class="page-head schedule-head">
      <div><p v-if="!desk" class="eyebrow">SCHEDULE / DATE RAIL</p><h1>执行日程</h1><p>{{ desk ? '一周内的计划任务与补做安排。' : '原计划、补做任务和实际用时在同一条日期轨道上查看。' }}</p><p v-if="activePlan" class="helper-text">{{ restDaySummary(activePlan.restDays) }} · <router-link :to="`/plans/${planId}`">编辑计划设置</router-link></p></div>
      <ScheduleSelect v-if="desk" :touch="mobile && (usesWebWorkspaceLayout() || usesAndroidPilotLayout(route.path))" class="plan-picker" label="显示计划" :model-value="planId" :options="planOptions" :disabled="busy || !plans.length" @update:model-value="changePlan"/>
      <label v-else class="plan-picker">当前计划<select :value="planId" @change="changePlan(($event.target as HTMLSelectElement).value)"><option v-for="plan in plans" :key="plan.id" :value="plan.id">{{ plan.name }}</option></select></label>
    </header>
    <p v-if="error" class="error-text" role="alert">{{ error }}</p>
    <p v-if="!plans.length && !loading && !error" class="empty">先创建一个计划，才能开始安排日程。</p>
    <template v-else-if="plans.length">
      <section class="schedule-controls" aria-label="日期范围控制">
        <div v-if="desk" class="week-readout" aria-live="polite">
          <b>{{ week.year }} 年第 {{ week.week }} 周</b><span>{{ dates[0] }} 至 {{ dates[6] }}</span>
        </div>
        <button class="btn" type="button" :disabled="busy" @click="navigateWeek(shiftDate(firstDay, -7))">上一周</button>
        <button class="btn primary" type="button" :disabled="busy" @click="navigateWeek(localDate())">回到今天</button>
        <button class="btn" type="button" :disabled="busy" @click="navigateWeek(shiftDate(firstDay, 7))">下一周</button>
        <strong v-if="!desk">{{ dates[0] }} — {{ dates[6] }}</strong>
        <span v-if="!desk">{{ activePlan?.name }}</span>
      </section>
      <div class="schedule-layout">
        <section class="date-rail" aria-label="七日日程" :aria-busy="loading">
          <p v-if="desk && loading" class="rail-status" role="status">正在读取本周安排…</p>
          <article v-for="date in dates" :key="date" class="rail-day" :data-date="date" :class="{ 'rail-day--today': date === localDate(), 'rail-day--rest': dayKind(date).startsWith('休息日') }">
            <header><span>{{ dayLabel(date) }}</span><strong>{{ date.slice(5).replace('-', '.') }}</strong><small>{{ dayKind(date) }}</small>
              <em v-for="milestone in milestonesByDate.get(date)" :key="milestone.id" class="rail-milestone">{{ desk && !activePlan ? (planNames.get(milestoneOwners[milestone.id]) ?? '周期计划') + ' · ' : '' }}{{ milestone.name }}</em>
            </header>
            <div v-if="tasksByDate.get(date)?.length" class="rail-tasks">
              <button v-for="task in tasksByDate.get(date)" :key="task.id" class="rail-task" :class="{ active: selected?.id === task.id, deferred: Boolean(task.progress.deferTo) }" :data-progress="desk ? task.progress.status : undefined" :aria-pressed="desk ? selected?.id === task.id : undefined" :disabled="desk && (busy || loading)" type="button" @click="select(task)">
                <span>{{ task.startTime?.slice(0, 5) ?? '弹性' }}</span><b :style="{ background: task.tagColor ?? '#002FA7' }" /><strong>{{ task.title }}</strong>
                <small v-if="desk" class="rail-task-plan">{{ planNames.get(task.planId) ?? '周期计划' }}</small>
                <small>{{ desk ? stateLabel(task.progress.status) : task.progress.status }} · {{ duration(task.progress.accumulatedSeconds) }}</small>
                <em v-if="task.localState">{{ task.localState === 'PENDING' ? '本地修改 · 待同步' : '本地操作 · 待处理' }}</em><em v-if="task.progress.deferTo">补做自 {{ desk ? task.date : task.date.slice(5) }}</em>
              </button>
            </div>
            <p v-else class="rail-empty">{{ desk && loading ? '读取中…' : desk && error ? '本日日程尚未读取。' : dayKind(date).startsWith('休息日') ? '休息日可安排补做' : '没有安排任务' }}</p>
          </article>
        </section>
        <component :is="mobile ? AppSheet : 'aside'" ref="inspector" :class="{ 'schedule-inspector': !mobile }" :open="Boolean(selected)" :title="selected?.title || '任务详情'" title-id="schedule-task-title" :busy="busy" :fit-web-viewport="mobile && (usesWebWorkspaceLayout() || usesAndroidPilotLayout(route.path))" @close="selected = null">
          <div v-if="selected" :class="{ 'sheet-form': mobile }">
            <p v-if="!desk" class="eyebrow">TASK / INSPECTOR</p><span v-else class="inspector-plan">{{ planNames.get(selected.planId) }}</span><h2>{{ selected.title }}</h2><LocalBadge :state="selected.localState"/>
            <p class="inspector-meta">{{ selectedDay }} · {{ selected.tagName ?? selected.category }} · 计划 {{ selected.plannedMinutes }} 分钟</p>
            <p v-if="desk && selected.progress.deferTo" class="inspector-meta inspector-dates"><span>原安排 <time :datetime="selected.date">{{ selected.date }}</time></span><span>补做于 <time :datetime="selected.progress.deferTo">{{ selected.progress.deferTo }}</time></span></p>
            <a v-if="selected.resourceUrl" :class="desk?'btn inspector-resource':undefined" :href="selected.resourceUrl" target="_blank" rel="noreferrer">打开任务资料</a>
            <fieldset v-if="desk && selected.acceptance.length" class="inspector-checklist" :disabled="busy">
              <legend>验收标准</legend>
              <div><label v-for="(item,index) in selected.acceptance" :key="index"><input v-model="draft.acceptanceChecks[index]" type="checkbox"/><span>{{ item }}</span></label></div>
            </fieldset>
            <label v-else-if="selected.acceptance.length" class="inspector-label">验收标准
              <span v-for="(item, index) in selected.acceptance" :key="item" class="check acceptance-check"><input v-model="draft.acceptanceChecks[index]" type="checkbox" />{{ item }}</span>
            </label>
            <ScheduleSelect v-if="desk" :touch="mobile && (usesWebWorkspaceLayout() || usesAndroidPilotLayout(route.path))" v-model="draft.status" label="执行状态" :options="stateOptions" :disabled="busy"/>
            <label v-else>执行状态<select v-model="draft.status"><option value="PENDING">待开始</option><option value="RUNNING">进行中</option><option value="PAUSED">已暂停</option><option value="PARTIAL">部分完成</option><option value="SKIPPED">已跳过</option><option value="COMPLETED">已完成</option></select></label>
            <div v-if="desk" class="inspector-note">
              <label for="schedule-note">执行备注 <span>选填</span></label>
              <div class="inspector-note-size" :data-note="draft.note + ' '"><textarea id="schedule-note" v-model="draft.note" rows="2" maxlength="2000" :disabled="busy" placeholder="记录结果、阻塞或下次调整。"/></div>
            </div>
            <label v-else>执行备注<textarea v-model="draft.note" rows="3" placeholder="记录结果、阻塞或下次调整。" /></label>
            <div class="button-row"><button v-if="selected.progress.status !== 'RUNNING'" class="btn" :disabled="busy || requiresConnection()" @click="timer('start', selected.progress)">开始计时</button><button v-else class="btn" :disabled="busy || requiresConnection()" @click="timer('pause', selected.progress)">暂停计时</button><button class="btn primary" :disabled="busy || requiresConnection()" @click="saveState">保存状态</button></div>
            <div class="inspector-rule" />
            <ScheduleDatePicker v-if="desk" :touch="mobile && (usesWebWorkspaceLayout() || usesAndroidPilotLayout(route.path))" v-model="draft.deferTo" :min="selected.date" :disabled="busy"/>
            <label v-else>补做日期<input v-model="draft.deferTo" type="date" :min="selected.date" /></label>
            <button class="btn" :disabled="busy || !draft.deferTo || requiresConnection() || (desk && selected.progress.status==='RUNNING')" @click="deferTask">安排补做</button>
            <p class="helper-text">{{ desk ? '补做可安排在休息日，任务仍会保留原安排日期。' : '补做可以安排在休息日；原计划会标记为已延期，不会重复计入当天任务。' }}</p>
            <div v-if="desk" class="inspector-manual">
              <label>总实际用时（分钟）<input v-model.number="draft.manualMinutes" type="number" min="0" max="1440" step="1" inputmode="numeric"
                :disabled="busy || selected.progress.status==='RUNNING' || requiresConnection()" placeholder="输入分钟数"/></label>
              <p class="helper-text">当前记录：{{ formatLedgerSeconds(selected.progress.accumulatedSeconds) }}。{{ selected.progress.status==='RUNNING' ? '暂停计时后可修改。' : '保存会设为输入值；0 表示清零。' }}</p>
              <button class="btn" :disabled="busy || manualTarget===null || requiresConnection() || selected.progress.status==='RUNNING'" @click="addManualTime">更新实际用时</button>
            </div>
            <template v-else><label>补录实际分钟<input v-model.number="draft.manualMinutes" type="number" min="1" max="1440" /></label>
            <button class="btn" :disabled="busy || !draft.manualMinutes || requiresConnection()" @click="addManualTime">记入实际用时</button></template>
            <p v-if="desk && notice" class="inspector-notice" role="status">{{ notice }}</p>
          </div>
          <div v-else-if="!mobile" class="inspector-empty"><p v-if="!desk" class="eyebrow">TASK / INSPECTOR</p><h2>选择一个任务</h2><p>在左侧日程中点选任务，右侧会固定显示其状态、补做和计时操作。</p><p v-if="desk && notice" class="inspector-notice" role="status">{{ notice }}</p></div>
        </component>
      </div>
    </template>
    <p v-else-if="loading" class="loading" role="status">正在读取计划…</p>
  </div>
</template>

<style scoped>
.schedule-focus .plan-picker { flex:0 1 16rem; min-width:min(100%,13rem); }
.schedule-focus .schedule-controls { align-items:center; padding:10px 13px; gap:8px; }
@media(max-width:700px),(max-height:500px) and (pointer:coarse) {
  .schedule-focus .schedule-controls {
    display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:6px;
  }
  .schedule-focus .schedule-controls>.week-readout { grid-column:1/-1; }
  .schedule-focus .schedule-controls>.btn { min-width:0; min-height:44px; padding-inline:5px; white-space:nowrap; }
  .schedule-focus--star .schedule-controls>.btn.primary::before { display:none; }
}
.week-readout { flex:1 0 auto; display:flex; align-items:baseline; flex-wrap:wrap; gap:4px 13px; padding-inline:4px; }
.week-readout b { color:#002fa7; }
.schedule-focus .week-readout span { display:inline; margin:0; color:var(--muted); font-size:.84rem; font-variant-numeric:tabular-nums; }
.schedule-focus .rail-day { grid-template-columns:clamp(83px,9vw,118px) minmax(0,1fr); min-height:0; }
.schedule-focus .rail-day>header { min-width:0; align-content:start; padding:13px 10px; }
.schedule-focus .rail-day>header strong { font-size:clamp(1.25rem,2.65vw,1.85rem); line-height:1.15; white-space:nowrap; }
.schedule-focus .rail-day>header :is(small,em) { overflow-wrap:anywhere; line-height:1.4; }
.schedule-focus .rail-day--today>header { background:#edf2fc; color:#002fa7; }
.schedule-focus .rail-day--today>header :is(span,small) { color:#002fa7; }
.schedule-focus .rail-day--today>header .rail-milestone { color:var(--blue); background:var(--paper); border-color:var(--blue); max-inline-size:100%; }
.schedule-focus .rail-day>header b { color:inherit; }
.schedule-focus .rail-tasks { grid-template-columns:repeat(auto-fit,minmax(min(100%,174px),1fr)); align-content:stretch; }
.schedule-focus .rail-task { --task-status-surface:#fff; align-content:start; gap:4px 7px; padding:10px 11px; grid-template-columns:max-content 4px minmax(0,1fr); overflow-wrap:anywhere; border-bottom:0; }
.schedule-focus .rail-task[data-progress="COMPLETED"] { --task-status-surface:#eef8f0; }
.schedule-focus .rail-task[data-progress="PARTIAL"] { --task-status-surface:#fff6df; }
.schedule-focus .rail-task:is(.deferred,:hover,:focus-visible,.active,[data-progress]) { background:var(--task-status-surface); }
.schedule-focus .rail-task>b { width:4px; height:20px; border-radius:2px; }
.schedule-focus .rail-task strong { white-space:normal; line-height:1.4; }
.schedule-focus .rail-task small { line-height:1.35; }
.schedule-focus .rail-task-plan { color:#002fa7; }
.schedule-focus .rail-task em { color:#52617a; }
.schedule-focus .rail-task:hover:not(:disabled) { box-shadow:inset 0 0 0 1px #a7b9e0; }
.schedule-focus .rail-task.active { box-shadow:inset 0 0 0 2px #758ec6; }
.schedule-focus .rail-task:focus-visible { outline:2px solid #002fa7; outline-offset:-3px; }
.rail-status { padding:8px 13px; margin:0; color:var(--muted); border-bottom:1px solid var(--line); }
.schedule-focus :is(.inspector-plan,.inspector-notice) { font-size:.78rem; color:#002fa7; }
.schedule-focus .inspector-notice { margin:0; }
.schedule-focus .schedule-inspector h2 { overflow-wrap:anywhere; line-height:1.3; font-size:1.23rem; }
.schedule-focus .inspector-resource { display:inline-flex; align-items:center; justify-content:center; min-height:36px; text-align:center; text-decoration:none; }
.schedule-focus .inspector-resource:focus-visible { outline:2px solid var(--blue); outline-offset:2px; }
.inspector-dates { display:flex; flex-wrap:wrap; column-gap:10px; font-variant-numeric:tabular-nums; }
.inspector-dates span { white-space:nowrap; }
.inspector-checklist { min-width:0; margin:0; padding:0; border:0; }
.inspector-checklist legend { margin:0 0 7px; padding:0; color:var(--ink); font-size:.84rem; font-weight:700; }
.inspector-checklist>div { border:1px solid var(--line); border-radius:6px; }
.inspector-checklist>div label { display:grid; grid-template-columns:17px minmax(0,1fr); align-items:start; gap:10px; line-height:22px; margin:0; padding:7px 9px; color:var(--ink); font-size:.85rem; font-weight:500; overflow-wrap:anywhere; cursor:pointer; }
.inspector-checklist label + label { border-top:1px solid var(--line); }
.inspector-checklist label:has(input:checked) { background:#edf2fc; }
.inspector-checklist input[type=checkbox] { width:17px; height:17px; min-height:0; padding:0; margin:2.5px 0 0; accent-color:#002fa7; }
.inspector-note>label { display:block; margin-bottom:7px; color:var(--ink); font-size:.84rem; font-weight:700; }
.inspector-note>label span { color:var(--muted); font-size:.76rem; font-weight:500; margin-inline-start:4px; }
.inspector-note-size { display:grid; max-height:min(10rem,29dvh); }
.inspector-note-size::after,.inspector-note-size textarea { grid-area:1/1; min-width:0; min-height:60px; max-height:min(10rem,29dvh); padding:9px 11px; border:1px solid var(--line-strong); font-family:inherit; font-size:.875rem; font-weight:400; line-height:1.5; white-space:pre-wrap; overflow-wrap:anywhere; scrollbar-gutter:stable; }
.inspector-note-size::after { content:attr(data-note); visibility:hidden; overflow:hidden; }
.inspector-note-size textarea { resize:none; overflow:auto; line-height:1.5; }
.inspector-manual { display:grid; gap:8px; }
.inspector-manual .btn { justify-self:start; }
.schedule-focus--star :is(.week-readout b,.rail-task-plan,.inspector-plan,.inspector-notice){color:var(--blue)}
.schedule-focus--star .rail-day--today>header{background:var(--blue-soft);color:var(--blue)}
.schedule-focus--star .rail-day--today>header :is(span,small){color:var(--blue)}
.schedule-focus--star .rail-task:not([data-progress="COMPLETED"],[data-progress="PARTIAL"]){--task-status-surface:var(--paper)}
.schedule-focus--star .rail-task em{color:var(--muted)}
.schedule-focus--star .rail-task:hover:not(:disabled):not(.active){box-shadow:inset 0 0 0 1px #baaccb}
.schedule-focus--star .rail-task.active,.schedule-focus--star .rail-task.active:hover{box-shadow:inset 0 0 0 2px var(--blue)}
.schedule-focus--star .rail-task:focus-visible{outline-color:#2557bd}
.schedule-focus--star .schedule-inspector{background:var(--paper);border-color:var(--line)}
.schedule-focus--star .inspector-checklist label:has(input:checked){background:var(--blue-soft)}
.schedule-focus--star .inspector-checklist input[type=checkbox]{accent-color:var(--blue)}
@media(min-width:701px) {
  .schedule-focus .schedule-layout { grid-template-columns:minmax(0,1fr) clamp(250px,27vw,318px); gap:16px; }
  .schedule-focus .schedule-inspector { position:sticky; top:86px; max-height:calc(100dvh - 103px); overflow:auto; padding:15px; }
}
@media(min-width:701px) and (max-width:1000px) {
  :global(html.desktop-client .workspace-shell:has(.schedule-focus) .site-header .workspace-switcher) { padding-inline:8px; }
  :global(html.desktop-client .workspace-shell:has(.schedule-focus) .site-header .workspace-toggle) { grid-template-columns:18px max-content 12px; gap:6px; padding-inline:8px; font-size:.82rem; }
  :global(html.desktop-client .workspace-shell:has(.schedule-focus) .site-header .workspace-toggle>span) { white-space:nowrap; }
}
@media(min-width:701px) and (max-width:900px) {
  .schedule-focus .schedule-inspector { top:112px; max-height:calc(100dvh - 126px); }
}
</style>
