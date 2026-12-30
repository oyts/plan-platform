<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { api, apiMessage, currentQueueOwner } from '@/api/client';
import LocalBadge from '@/components/LocalBadge.vue';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import { requiresConnection } from '@/connectionState';
import {useCompactWorkspacePilot,usesWebPilotLayout,usesWorkspaceLayout} from '@/workspaceLayout';
import {uiPreferences} from '@/uiPreferences';
import twinClasp from '@/ui-foundation/motifs/twin-clasp.svg';
import type { Progress, Task, Today } from '@/types';

const today = ref<Today | null>(null);
const error = ref('');
const busyId = ref('');
const completing = ref<Task | null>(null);
const completionChecks = ref<boolean[]>([]);
const completionNote = ref('');
const completionError = ref('');
const reviewDialog = ref<HTMLDialogElement>();
const reviewTitle = ref<HTMLElement>();
const reviewBody = ref<HTMLElement>();
const reviewViewport = ref<number>();
let returnFocus: HTMLElement | null = null;

const compactWorkspace = useCompactWorkspacePilot(() => '/');
const focusedToday = computed(() => usesWorkspaceLayout() || compactWorkspace.value);
watch(() => compactWorkspace.value && !!completing.value, (open, _, cleanup) => {
  const viewport = window.visualViewport;
  if (!open || !viewport) return;
  const fit = () => {
    reviewViewport.value = Math.floor(viewport.height);
    if (document.activeElement instanceof HTMLTextAreaElement && reviewBody.value?.contains(document.activeElement)) {
      const field = document.activeElement;
      requestAnimationFrame(() => { if (field === document.activeElement) field.scrollIntoView({ block: 'nearest' }); });
    }
  };
  fit();
  viewport.addEventListener('resize', fit);
  cleanup(() => viewport.removeEventListener('resize', fit));
});
type TaskFilter = 'open' | 'completed' | 'handled' | 'all';
type Operation = 'start' | 'pause' | 'complete';
const actions = ref<Record<string, Operation>>({});
const filter = ref<TaskFilter>('open');
const pageNumber = ref(1);
const pageSize = 6;
const now = ref(Date.now());
const timerChoice = ref('');
const feedback = ref('');
const justCompleted = ref('');
let tick: ReturnType<typeof setInterval> | undefined;
let feedbackTimeout: ReturnType<typeof setTimeout> | undefined;
let readSequence = 0;

const encouragements = [
  '从最顺手的一件事开始，给今天一个轻松的开头。',
  '今天的进展不必很大，值得做的事可以慢慢做好。',
  '留一点空白给自己，再把眼前这一步做好。',
  '如果计划多了，先选一件最值得推进的事。',
  '先开始十分钟，剩下的按你的节奏来。',
  '把难的事拆成一小步，也是在往前走。',
  '记下一件今天想做好的事，从它开始。',
  '忙的时候少做一点也可以，重要的是知道下一步。',
  '做完一件就歇一歇，给下一件事留些余力。',
  '不用把每个空档排满，专心做一件也很好。',
  '先做你能掌控的那部分，其他的留待下一步。',
  '把昨天没做完的先放一放，看看今天真正需要什么。',
  '每次认真做完一件小事，都在积累下一步的底气。',
  '按自己的节奏来，做得稳比排得多更重要。',
];
const encouragement = computed(() => {
  const ordinal = Math.floor(Date.parse(`${today.value?.date}T00:00:00Z`) / 86_400_000);
  return encouragements[(ordinal % encouragements.length + encouragements.length) % encouragements.length] ?? encouragements[0];
});
const taskStatuses: Record<string, string> = {
  PENDING: '未开始', RUNNING: '计时中', PAUSED: '已暂停', PARTIAL: '部分完成',
  COMPLETED: '已完成', SKIPPED: '已跳过', DEFERRED: '已顺延',
};
function taskGroup(task: Task): Exclude<TaskFilter, 'all'> {
  const state = task.progress.status;
  return state === 'COMPLETED' ? 'completed' : state === 'SKIPPED' || state === 'DEFERRED' ? 'handled' : 'open';
}
const counts = computed(() => {
  const result = { open: 0, completed: 0, handled: 0, all: 0 };
  for (const task of today.value?.tasks ?? []) { result[taskGroup(task)]++; result.all++; }
  return result;
});
const filters: { key: TaskFilter; label: string }[] = [
  { key: 'open', label: '待处理' }, { key: 'completed', label: '已完成' },
  { key: 'handled', label: '跳过或顺延' }, { key: 'all', label: '全部' },
];
const filteredTasks = computed(() => (today.value?.tasks ?? []).filter(task => filter.value === 'all' || taskGroup(task) === filter.value));
const pages = computed(() => Math.max(1, Math.ceil(filteredTasks.value.length / pageSize)));
const visibleTasks = computed(() => filteredTasks.value.slice((pageNumber.value - 1) * pageSize, pageNumber.value * pageSize));
watch(pages, value => { if (pageNumber.value > value) pageNumber.value = value; });
function setFilter(value: TaskFilter) { filter.value = value; pageNumber.value = 1; }
function plannedSlot(task: Task) {
  const start = task.startTime?.slice(0, 5), end = task.endTime?.slice(0, 5);
  if (start && end) return `${start} – ${end}`;
  if (start) return `${start} 开始`;
  if (end) return `${end} 结束`;
  return '未排时段';
}
const activeTimers = computed(() => (today.value?.tasks ?? []).filter(task => task.progress.status === 'RUNNING'));
const currentTimer = computed(() => activeTimers.value.find(task => task.id === timerChoice.value) ?? activeTimers.value[0]);
const starToday=computed(()=>(usesWorkspaceLayout()||compactWorkspace.value)&&uiPreferences.theme==='stars');
const cloudDayComplete=ref(false);
const starComplete=computed(()=>starToday.value&&cloudDayComplete.value&&!requiresConnection());
const featuredTask=computed(()=>currentTimer.value??today.value?.tasks.find(task=>['PAUSED','PARTIAL'].includes(task.progress.status))??today.value?.tasks.find(task=>task.progress.status==='PENDING'));
watch(() => [focusedToday.value, activeTimers.value.length] as const, ([enabled, count]) => {
  clearInterval(tick);
  if (enabled && count) {
    now.value = Date.now();
    tick = setInterval(() => { now.value = Date.now(); }, 250);
  }
}, { immediate: true });
function runningDelta(progress: Progress) {
  if (progress.status !== 'RUNNING' || !progress.startedAt) return 0;
  const at = Date.parse(progress.startedAt);
  return Number.isFinite(at) ? Math.max(0, Math.floor((now.value - at) / 1000)) : 0;
}
function elapsed(progress: Progress) { return progress.accumulatedSeconds + runningDelta(progress); }
const liveActual = computed(() => (today.value?.actualSeconds ?? 0) + activeTimers.value.reduce((sum, task) => sum + runningDelta(task.progress), 0));

function patchProgress(taskId: string, progress: Progress) {
  const state = today.value;
  const target = state?.tasks.find(task => task.id === taskId);
  if (!state || !target || progress.version < target.progress.version) return;
  const prev = target.progress;
  today.value = {
    ...state,
    tasks: state.tasks.map(task => task.id === taskId ? { ...task, progress } : task),
    completed: state.completed + Number(progress.status === 'COMPLETED') - Number(prev.status === 'COMPLETED'),
    actualSeconds: state.actualSeconds + progress.accumulatedSeconds - prev.accumulatedSeconds,
  };
}

function duration(seconds: number) {
  const absolute = Math.floor(Math.abs(seconds));
  const parts = [Math.floor(absolute / 3600), Math.floor(absolute % 3600 / 60), absolute % 60];
  return (seconds < 0 ? '−' : '') + parts.map(value => String(value).padStart(2, '0')).join(':');
}

async function load() {
  const seq = ++readSequence;
  try {
    const reply=await api.get<Today>('/dashboard/today');
    const next=reply.data;
    if (seq !== readSequence) return;
    const current = focusedToday.value && today.value?.date === next.date ? today.value.tasks : [];
    const byId = new Map(current.map(task => [task.id, task.progress]));
    today.value = next;
    for (const task of next.tasks) {
      const later = byId.get(task.id);
      if (later && later.version > task.progress.version) patchProgress(task.id, later);
    }
    cloudDayComplete.value=!reply.headers['x-plan-local-cache']&&next.total>0&&next.completed===next.total&&next.tasks.length===next.total&&
      next.tasks.every(task=>task.progress.status==='COMPLETED'&&!task.localState&&!task.localOnly)&&
      today.value.tasks.every(task=>task.progress.status==='COMPLETED');
  } catch (e) { if (seq === readSequence) {cloudDayComplete.value=false;error.value = apiMessage(e);} }
}

async function timer(taskId: string, type: 'start' | 'pause', progress: Progress) {
  if (actions.value[taskId] || requiresConnection()) return;
  actions.value[taskId] = type;
  busyId.value = taskId;
  error.value = '';
  if (focusedToday.value) feedback.value = '';
  try {
    const result = await api.post<Progress>(`/tasks/${taskId}/timer/${type}`, null, { params: { version: progress.version } });
    if (focusedToday.value) {
      now.value = Date.now();
      patchProgress(taskId, result.data);
      if (type === 'start') timerChoice.value = taskId;
      feedback.value = type === 'start' ? '计时已开始' : '计时已暂停';
    }
    await load();
  } catch (e) { error.value = apiMessage(e); }
  finally { delete actions.value[taskId]; if (busyId.value === taskId) busyId.value = ''; }
}

async function openCompletion(task: Task, event?: MouseEvent) {
  if (actions.value[task.id] || requiresConnection()) return;
  returnFocus = event?.currentTarget as HTMLElement | null;
  completionError.value = '';
  completing.value = task;
  completionChecks.value = task.acceptance.map((_, index) => task.progress.acceptanceChecks[index] ?? false);
  completionNote.value = task.progress.note ?? '';
  if (focusedToday.value) {
    await nextTick();
    if (completing.value?.id === task.id) {
      reviewDialog.value?.showModal();
      reviewTitle.value?.focus();
    }
  }
}

async function closeCompletion(force = false) {
  if (!force && completing.value && actions.value[completing.value.id] === 'complete') return;
  if (reviewDialog.value?.open) reviewDialog.value.close();
  completing.value = null;
  completionChecks.value = [];
  completionNote.value = '';
  completionError.value = '';
  const opener = returnFocus;
  returnFocus = null;
  if (focusedToday.value) {
    await nextTick();
    (opener?.isConnected ? opener : document.querySelector<HTMLElement>('.today-filter[aria-pressed="true"]'))?.focus({ preventScroll: true });
  }
}

const canComplete = computed(() => completionChecks.value.every(Boolean));
const recordingPartial = computed(() => focusedToday.value && !!completing.value?.acceptance.length && !canComplete.value);
const completionBusy = computed(() => !!completing.value && actions.value[completing.value.id] === 'complete');

async function completeTask() {
  const task = completing.value;
  if (!task || (!canComplete.value && !recordingPartial.value) || actions.value[task.id] || requiresConnection()) return;
  const partial = recordingPartial.value;
  const owner = currentQueueOwner();
  actions.value[task.id] = 'complete';
  busyId.value = task.id;
  error.value = '';
  completionError.value = '';
  try {
    let useAcceptanceResult = false;
    if (focusedToday.value) {
      // A legacy server can still record a full completion, but must never receive a partial one.
      const { data } = await api.get('/health');
      useAcceptanceResult = data?.service === 'plan-platform-api' && data?.capabilities?.acceptanceAwareCompletion === true;
      if (partial && !useAcceptanceResult) {
        throw new Error('当前服务器暂不支持部分完成。备注和勾选仍在这里，请更新服务器后再保存。');
      }
      if (!owner || currentQueueOwner() !== owner) throw new Error('账号或服务器已变化，请重新读取页面。');
    }
    const result = await api.post<Progress>(`/tasks/${task.id}/complete`, {
      note: completionNote.value,
      acceptanceChecks: completionChecks.value,
      version: task.progress.version,
    }, useAcceptanceResult ? { params: { useAcceptanceResult: true, taskVersion: task.version } } : undefined);
    if (focusedToday.value) {
      patchProgress(task.id, result.data);
      feedback.value = result.data.status === 'PARTIAL' ? '已保存为部分完成，可以继续计时。' : '任务已完成，进度已更新。';
      if (result.data.status === 'COMPLETED') {
        justCompleted.value = task.id;
        clearTimeout(feedbackTimeout);
        feedbackTimeout = setTimeout(() => { justCompleted.value = ''; }, 1100);
      }
    }
    await closeCompletion(true);
    await load();
  } catch (e) {
    if (focusedToday.value) completionError.value = apiMessage(e);
    else error.value = apiMessage(e);
  } finally { delete actions.value[task.id]; if (busyId.value === task.id) busyId.value = ''; }
}

onMounted(load);
onUnmounted(() => { clearInterval(tick); clearTimeout(feedbackTimeout); });
</script>

<template>
  <div v-if="today" class="page" :class="{ 'today-focus-page': focusedToday,'starbound-today-page':starToday,'compact-today-page':compactWorkspace }">
    <template v-if="starToday">
      <header class="star-today-heading">
        <div><p>{{today.date}} · {{new Date(today.date+'T00:00:00').toLocaleDateString('zh-CN',{weekday:'long'})}}</p><h1>今日控制台</h1></div>
      </header>
      <section class="star-journey star-journey--ip" aria-labelledby="star-current-task">
        <div class="star-trails" aria-hidden="true"><i></i><i></i></div>
        <div class="star-journey-work">
          <p v-if="featuredTask" class="star-stage">{{taskStatuses[featuredTask.progress.status]}}</p>
          <h2 id="star-current-task">{{featuredTask?.title ?? (starComplete?'今天的任务都已完成':today.tasks.length?'今天没有待处理的任务':'今天还没有任务')}}</h2>
          <p v-if="featuredTask">计划 {{featuredTask.plannedMinutes}} 分钟<span v-if="featuredTask.progress.status==='RUNNING'||featuredTask.progress.accumulatedSeconds"> · <span role="timer" aria-label="已记录用时">{{duration(elapsed(featuredTask.progress))}}</span></span></p>
          <p v-else-if="!today.tasks.length">可以前往「计划」添加任务。</p>
          <p v-else-if="counts.handled">已跳过或顺延 {{counts.handled}} 项。</p>
          <ScheduleSelect v-if="currentTimer&&activeTimers.length>1" class="star-timer-select" label="选择正在计时的任务" :model-value="currentTimer.id" :options="activeTimers.map(task=>({value:task.id,label:task.title}))" :touch="compactWorkspace" :workspace-theme="usesWebPilotLayout('/')" @update:model-value="timerChoice=$event"/>
          <div v-if="featuredTask" class="button-row star-action-row">
            <button class="btn star-main-action" type="button" :disabled="!!actions[featuredTask.id]||requiresConnection()" @click="timer(featuredTask.id,featuredTask.progress.status==='RUNNING'?'pause':'start',featuredTask.progress)">
              {{actions[featuredTask.id]==='pause'?'暂停中…':actions[featuredTask.id]==='start'?'启动中…':featuredTask.progress.status==='RUNNING'?'暂停计时':featuredTask.progress.status==='PENDING'?'开始计时':'继续计时'}}
            </button>
            <button class="btn star-hero-action" type="button" :disabled="!!actions[featuredTask.id]||requiresConnection()" @click="openCompletion(featuredTask,$event)">完成任务</button>
          </div>
          <router-link v-else-if="!today.tasks.length" class="btn star-hero-action" to="/plans">前往计划</router-link>
        </div>
        <img v-if="starComplete" class="star-day-clasp" :src="twinClasp" alt="双轨汇合"/>
      </section>
      <div class="star-mini-metrics" aria-label="今日时间"><span>计划 {{duration(today.plannedMinutes*60)}}</span><span>实际 {{duration(liveActual)}}</span></div>
    </template>
    <section v-else class="hero">
      <div class="date-block"><strong>{{ today.date.slice(5) }}</strong><span>{{ new Date(today.date + 'T00:00:00').toLocaleDateString('zh-CN', { weekday: 'long' }) }}</span></div>
      <div><p class="eyebrow">TODAY / {{ today.date }}</p><h1>今日控制台</h1><p :class="{ 'today-encouragement': focusedToday }">{{ focusedToday ? encouragement : '计划由服务器持久化，多端使用同一份进度。' }}</p></div>
      <div class="hero-metrics"><div><span>完成</span><strong>{{ today.completed }}/{{ today.total }}</strong></div><div><span>计划</span><strong>{{ duration(today.plannedMinutes * 60) }}</strong></div><div><span>实际</span><strong>{{ duration(focusedToday ? liveActual : today.actualSeconds) }}</strong></div></div>
    </section>
    <template v-if="focusedToday">
      <section v-if="compactWorkspace&&!starToday&&featuredTask&&!currentTimer" class="today-timer today-timer--next" aria-label="当前任务">
        <div class="today-timer-copy">
          <h2>{{ featuredTask.title }}</h2>
          <p>{{ taskStatuses[featuredTask.progress.status] }} · 计划 {{ featuredTask.plannedMinutes }} 分钟</p>
        </div>
        <div class="button-row today-timer-actions">
          <button class="btn" type="button" :disabled="!!actions[featuredTask.id] || requiresConnection()" @click="timer(featuredTask.id, 'start', featuredTask.progress)">{{ actions[featuredTask.id] === 'start' ? '启动中…' : featuredTask.progress.status === 'PENDING' ? '开始计时' : '继续计时' }}</button>
          <button class="btn primary" type="button" :disabled="!!actions[featuredTask.id] || requiresConnection()" @click="openCompletion(featuredTask, $event)">完成任务</button>
        </div>
      </section>
      <section v-if="currentTimer&&!starToday" class="today-timer" aria-label="正在计时">
        <div class="today-timer-clock">
          <span>正在计时</span>
          <strong role="timer" aria-label="已记录用时">{{ duration(elapsed(currentTimer.progress)) }}</strong>
        </div>
        <div class="today-timer-copy">
          <h2>{{ currentTimer.title }}</h2>
          <ScheduleSelect v-if="activeTimers.length > 1" class="today-timer-select" label="选择正在计时的任务" :model-value="currentTimer.id" :options="activeTimers.map(task=>({value:task.id,label:task.title}))" :touch="compactWorkspace" :workspace-theme="usesWebPilotLayout('/')" @update:model-value="timerChoice=$event"/>
        </div>
        <div v-if="compactWorkspace" class="button-row today-timer-actions">
          <button class="btn" type="button" :disabled="!!actions[currentTimer.id] || requiresConnection()" @click="timer(currentTimer.id, 'pause', currentTimer.progress)">{{ actions[currentTimer.id] === 'pause' ? '暂停中…' : '暂停计时' }}</button>
          <button class="btn primary" type="button" :disabled="!!actions[currentTimer.id] || requiresConnection()" @click="openCompletion(currentTimer, $event)">完成任务</button>
        </div>
        <button v-else class="btn" type="button" :disabled="!!actions[currentTimer.id] || requiresConnection()" @click="timer(currentTimer.id, 'pause', currentTimer.progress)">{{ actions[currentTimer.id] === 'pause' ? '暂停中…' : '暂停计时' }}</button>
      </section>
      <p v-if="error" class="error-text" role="alert">{{ error }}</p>
      <section class="section today-list" aria-labelledby="today-tasks-title">
        <header class="today-head">
          <div>
            <h2 id="today-tasks-title">今天的任务</h2>
            <p class="today-message" role="status">{{ feedback }}</p>
          </div>
          <div v-if="today.total" class="today-progress-block" :class="{ 'today-progress-block--ack': justCompleted }">
            <div class="today-progress-label"><strong>待处理 {{ counts.open }} 项</strong><span>完成 {{ today.completed }} / {{ today.total }} 项</span></div>
            <progress aria-label="今日任务完成进度" :value="today.completed" :max="today.total"></progress>
            <p v-if="counts.handled">另有 {{ counts.handled }} 项已跳过或顺延，不计为完成。</p>
          </div>
        </header>
        <div v-if="today.tasks.length" class="today-toolbar">
          <div class="today-filters" role="group" aria-label="按状态查看今日任务">
            <button v-for="entry in filters" :key="entry.key" type="button" class="today-filter" :aria-pressed="filter === entry.key" @click="setFilter(entry.key)">{{ entry.label }} <span>{{ counts[entry.key] }}</span></button>
          </div>
          <div v-if="pages > 1" class="today-pages" role="group" aria-label="今日任务分页">
            <button class="btn" type="button" :disabled="pageNumber <= 1" @click="pageNumber--">上一页</button>
            <span role="status">第 {{ pageNumber }} / {{ pages }} 页</span>
            <button class="btn" type="button" :disabled="pageNumber >= pages" @click="pageNumber++">下一页</button>
          </div>
        </div>
        <p v-if="!today.tasks.length" class="empty">今天还没有任务，可以前往“计划”添加。</p>
        <p v-else-if="!visibleTasks.length" class="today-empty">{{ filter === 'open' ? '今天没有待处理的任务了。' : '今天没有这一状态的任务。' }}</p>
        <div v-else class="today-rows">
          <article v-for="task in visibleTasks" :key="task.id" class="today-task" :class="{ 'today-task--done': taskGroup(task) === 'completed', 'today-task--ack': justCompleted === task.id }">
            <div class="today-task-time">{{ plannedSlot(task) }}</div>
            <div class="today-task-copy">
              <h3>{{ task.title }}</h3>
              <div class="today-task-meta">
                <span v-if="task.tagName" class="today-task-tag"><i :style="{ backgroundColor: task.tagColor ?? 'var(--today-accent)' }" aria-hidden="true"></i>{{ task.tagName }}</span>
                <span>{{ task.plannedMinutes }} 分钟</span>
                <span v-if="task.progress.status === 'DEFERRED' && task.progress.deferTo">顺延至 {{ task.progress.deferTo }}</span>
                <LocalBadge :state="task.localState"/>
              </div>
              <details v-if="task.description" class="today-task-description">
                <summary><span class="today-details-open">查看说明</span><span class="today-details-close">收起说明</span></summary>
                <p>{{ task.description }}</p>
              </details>
            </div>
            <div class="today-task-state">
              <strong class="today-state" :data-task-status="task.progress.status">
                <svg v-if="task.progress.status === 'COMPLETED'" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m3.5 8 3 3 6-6"/></svg>
                {{ taskStatuses[task.progress.status] ?? '状态待确认' }}
              </strong>
              <span v-if="task.progress.accumulatedSeconds || task.progress.status === 'RUNNING'" class="today-task-elapsed">{{ duration(elapsed(task.progress)) }}</span>
            </div>
            <div v-if="starToday ? taskGroup(task)==='open' : taskGroup(task)!=='completed'" class="today-task-actions">
              <button v-if="task.progress.status === 'RUNNING'" class="btn" type="button" :disabled="!!actions[task.id] || requiresConnection()" @click="timer(task.id, 'pause', task.progress)">{{ actions[task.id] === 'pause' ? '暂停中…' : '暂停' }}</button>
              <button v-else class="btn" type="button" :disabled="!!actions[task.id] || requiresConnection()" @click="timer(task.id, 'start', task.progress)">{{ actions[task.id] === 'start' ? '启动中…' : task.progress.status === 'PAUSED' || task.progress.status === 'PARTIAL' ? '继续' : '开始' }}</button>
              <button class="btn primary" type="button" :disabled="!!actions[task.id] || requiresConnection()" @click="openCompletion(task, $event)">完成</button>
            </div>
          </article>
        </div>
      </section>
      <dialog v-if="completing" ref="reviewDialog" class="today-review" :style="compactWorkspace && reviewViewport ? { '--review-vh': `${reviewViewport}px` } : undefined" aria-labelledby="today-review-title" @cancel.prevent="closeCompletion()" @click.self="closeCompletion()">
        <form class="today-review-form" @submit.prevent="completeTask">
          <header>
            <h2 id="today-review-title" ref="reviewTitle" tabindex="-1">完成任务</h2>
            <p>{{ completing.title }}</p>
          </header>
          <div ref="reviewBody" class="today-review-body">
          <fieldset v-if="completing.acceptance.length" class="today-checklist" :disabled="completionBusy">
            <legend>验收清单 <span>{{ completionChecks.filter(Boolean).length }} / {{ completing.acceptance.length }}</span></legend>
            <div class="today-checklist-items">
              <label v-for="(item, index) in completing.acceptance" :key="index"><input v-model="completionChecks[index]" type="checkbox" /><span>{{ item }}</span></label>
            </div>
          </fieldset>
          <p v-if="recordingPartial" class="today-partial-hint">清单还有未勾选项，本次保存为部分完成。任务仍可继续，不计入已完成数量。</p>
          <div class="today-note">
            <label for="today-result-note">结果备注 <span>选填</span></label>
            <div class="today-note-size" :data-note="completionNote + ' '">
              <textarea id="today-result-note" v-model="completionNote" rows="2" maxlength="2000" :disabled="completionBusy" placeholder="记录结果、遇到的问题或下一步。" />
            </div>
          </div>
          <p v-if="completionError" class="error-text" role="alert">{{ completionError }}</p>
          </div>
          <footer class="button-row">
            <button type="button" class="btn" :disabled="completionBusy" @click="closeCompletion()">取消</button>
            <button class="btn primary" :disabled="completionBusy || requiresConnection()">{{ completionBusy ? '提交中…' : recordingPartial ? '保存为部分完成' : '确认完成' }}</button>
          </footer>
        </form>
      </dialog>
    </template>
    <section v-else class="section">
      <header class="section-title"><div><p class="eyebrow">TASKS / TODAY</p><h2>今天的任务</h2></div><span>{{ today.tasks.length }} 项</span></header>
      <p v-if="!today.tasks.length" class="empty">今天还没有任务，可以前往“计划”添加。</p>
      <article v-for="task in today.tasks" :key="task.id" class="task-row">
        <div class="time-cell"><strong>{{ task.startTime?.slice(0, 5) ?? '--:--' }}</strong><span>{{ task.endTime?.slice(0, 5) ?? '' }}</span></div>
        <div class="task-copy"><span class="tag" :style="{ color: task.tagColor ?? '#002FA7', borderColor: task.tagColor ?? '#002FA7' }">{{ task.tagName ?? task.category }}</span><h3>{{ task.title }}</h3><p>{{ task.description }}</p></div>
        <div class="task-state"><strong>{{ task.progress.status }}</strong><span>{{ duration(task.progress.accumulatedSeconds) }}</span><LocalBadge :state="task.localState"/></div>
        <div class="button-row">
          <button v-if="task.progress.status !== 'RUNNING' && task.progress.status !== 'COMPLETED'" class="btn" :disabled="busyId === task.id || requiresConnection()" @click="timer(task.id, 'start', task.progress)">开始</button>
          <button v-if="task.progress.status === 'RUNNING'" class="btn" :disabled="requiresConnection()" @click="timer(task.id, 'pause', task.progress)">暂停</button>
          <button v-if="task.progress.status !== 'COMPLETED'" class="btn primary" :disabled="requiresConnection()" @click="openCompletion(task)">完成</button>
        </div>
      </article>
    </section>

    <div v-if="completing && !focusedToday" class="dialog-backdrop" @click.self="closeCompletion()">
      <form class="completion-dialog" role="dialog" aria-modal="true" aria-labelledby="completion-title" @submit.prevent="completeTask">
        <p class="eyebrow">TASK / REVIEW</p>
        <h2 id="completion-title">完成「{{ completing.title }}」</h2>
        <p>逐项确认验收标准，并留下可供以后复盘的结果备注。</p>
        <label v-for="(item, index) in completing.acceptance" :key="index" class="check acceptance-check"><input v-model="completionChecks[index]" type="checkbox" />{{ item }}</label>
        <label>结果备注<textarea v-model="completionNote" rows="4" placeholder="记录完成结果、问题或下一步。" /></label>
        <div class="button-row dialog-actions"><button type="button" class="btn" @click="closeCompletion()">取消</button><button class="btn primary" :disabled="busyId === completing.id || !canComplete">确认完成</button></div>
      </form>
    </div>
  </div>
  <div v-else class="page"><h1>今日控制台</h1><p :class="error ? 'error-text' : 'loading'">{{ error || '正在读取今天的计划…' }}</p><router-link v-if="error" class="btn" to="/plans">查看已缓存计划</router-link></div>
</template>

<style scoped>
.star-today-heading{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px 18px;margin-bottom:14px}
.star-today-heading h1{font-size:clamp(1.5rem,3vw,2.1rem);line-height:1.2;letter-spacing:0}
.star-today-heading p{margin:0 0 4px;font-size:.82rem;color:var(--muted)}
.star-journey{isolation:isolate;position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:14px 22px;overflow:hidden;min-height:158px;padding:clamp(16px,3vw,30px);border:1px solid var(--line);border-radius:12px;background:var(--paper);color:var(--ink)}
.star-journey--ip{background:linear-gradient(115deg,#271930 18%,#35254c 57%,#192c51);color:#fff4fc;border-color:#655475}
.star-journey-work{min-width:0}.star-journey h2{margin:4px 0 6px;font-size:clamp(1.3rem,3vw,1.85rem);line-height:1.2;overflow-wrap:anywhere}
.star-journey p{margin:0 0 10px;font-size:.88rem}.star-journey--ip p{color:#ebdcef}
.star-journey .star-stage{color:var(--blue);font-weight:750}.star-journey--ip .star-stage{color:#f5b4c5}
.star-action-row{flex-wrap:wrap}.star-main-action{background:var(--blue);border-color:var(--blue);color:#fff;border-radius:7px}
.star-main-action:hover:not(:disabled){background:var(--blue-soft);color:var(--blue)}
.star-journey .star-hero-action{border-radius:7px}.star-journey a{display:inline-flex;align-items:center;text-decoration:none}
.starbound-today-page .star-journey--ip .btn.star-main-action{background:#e9d9ff;border-color:#e9d9ff;color:#392756}
.starbound-today-page .star-journey--ip .btn.star-main-action:hover:not(:disabled){background:#f5eaff;border-color:#f5eaff;color:#392756}
.starbound-today-page .star-journey--ip .btn.star-hero-action{border-color:#ac95ba;background:#39294c;color:#fff4fc}
.starbound-today-page .star-journey--ip .btn.star-hero-action:hover:not(:disabled){color:#fff;background:#58436d;border-color:#e8c7eb}
.starbound-today-page .star-journey--ip .btn:disabled{opacity:1;background:#322844;color:#c3b4ce;border-color:#857095}
.starbound-today-page .star-journey--ip .btn:focus-visible{outline:2px solid #f3cbf9;outline-offset:2px}
.star-timer-select{max-width:23rem;margin-bottom:10px}.star-journey--ip .star-timer-select :deep(.select-label){color:#ebdcef}
.star-trails{position:absolute;inset:0;z-index:-1;pointer-events:none}
.star-trails i{position:absolute;width:82%;height:135%;bottom:-77%;right:-18%;border:1px solid #e793b7b8;border-radius:50%;transform:rotate(-17deg);box-shadow:0 0 16px #f1a4be50}
.star-trails i+i{bottom:-66%;right:-24%;border-color:#8dbaf3cf;box-shadow:0 0 16px #9ebff54d;transform:rotate(-25deg)}
.star-day-clasp{width:clamp(64px,10vw,104px);align-self:center;justify-self:end}
.star-mini-metrics{display:flex;gap:8px 18px;flex-wrap:wrap;margin:10px 0 0;color:var(--muted);font-size:.82rem;font-variant-numeric:tabular-nums}
.starbound-today-page .btn.primary::before{display:none}
@media(max-width:720px){.star-journey{grid-template-columns:minmax(0,1fr)}.star-day-clasp{justify-self:start}}
</style>

<style scoped>
.today-focus-page {
  --today-accent: #002fa7;
  --today-rule: #dfe3ea;
  --today-surface: #fff;
  --today-band: #f7f7f8;
  --today-text: #182234;
  --today-muted: #566174;
}
.today-focus-page.starbound-today-page {
  --today-accent:var(--blue);
  --today-rule:var(--line);
  --today-surface:var(--paper);
  --today-band:var(--canvas);
  --today-text:var(--ink);
  --today-muted:var(--muted);
}
.starbound-today-page .today-filter:is(:hover,[aria-pressed=true]),
.starbound-today-page .today-state[data-task-status=RUNNING],
.starbound-today-page .today-checklist-items label:has(input:checked){background:var(--blue-soft)}
.today-focus-page .hero .eyebrow { display: none; }
.today-focus-page .hero > div:nth-child(2) .today-encouragement { margin-top: 10px; }
.today-list { container-type: inline-size; overflow: visible; }
.today-head, .today-toolbar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px 22px; padding: 15px 20px; border-bottom: 1px solid var(--today-rule); }
.today-head h2 { margin: 0; font-size: 1.18rem; }
.today-message { margin: 3px 0 0; color: var(--today-accent); font-size: .84rem; }
.today-message:empty { margin: 0; }
.today-progress-block { flex: 0 1 310px; min-width: min(100%,230px); }
.today-progress-label { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 4px 12px; color: var(--today-muted); font-size: .78rem; font-variant-numeric: tabular-nums; }
.today-progress-label strong { color: var(--today-text); font-size: .94rem; }
.today-progress-block progress { display: block; width: 100%; height: 6px; margin: 7px 0 3px; accent-color: var(--today-accent); border: 0; border-radius: 2px; overflow: hidden; background: var(--today-band); }
.today-progress-block progress::-webkit-progress-bar { background: #e7eaf0; }
.today-progress-block progress::-webkit-progress-value { background: var(--today-accent); }
.today-progress-block--ack progress { animation: today-progress-confirm .9s ease-out; }
@keyframes today-progress-confirm { from { outline: 3px solid #a7bae2; } to { outline: 3px solid transparent; } }
.today-progress-block p { margin: 3px 0 0; color: var(--today-muted); font-size: .73rem; }
.today-toolbar { padding-block: 9px; background: var(--today-surface); }
.today-filters, .today-pages { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 7px; }
.today-filter { display: inline-flex; align-items: center; gap: 6px; padding: 7px 9px; min-height: 34px; background: transparent; border: 1px solid transparent; border-radius: 5px; color: var(--today-muted); font-size: .85rem; font-weight: 650; cursor: pointer; }
.today-filter span { font-variant-numeric: tabular-nums; font-size: .78rem; }
.today-filter:hover, .today-filter[aria-pressed=true] { color: var(--today-accent); background: #edf1fa; }
.today-filter[aria-pressed=true] { border-color: #d7e0f3; }
.today-pages { color: var(--today-muted); font-size: .79rem; font-variant-numeric: tabular-nums; }
.today-pages .btn, .today-task-actions .btn { min-height: 34px; padding: 5px 10px; font-size: .84rem; white-space: nowrap; }
.today-rows { overflow: clip; border-radius: 0 0 14px 14px; }
.today-task {
  display: grid;
  grid-template-columns: 8.6rem minmax(0,1fr) 5.25rem 8rem;
  gap: 5px 16px;
  align-items: start;
  padding: 13px 20px;
  border-bottom: 1px solid var(--today-rule);
  background-color: var(--today-surface);
}
.today-task:nth-child(even) { background-color: var(--today-band); }
.today-task:last-child { border-bottom: 0; }
.today-task--done { border-inline-start: 2px solid #a7bae2; padding-inline-start: 18px; }
.today-task--ack { animation: today-task-confirm 1.05s ease-out; }
@keyframes today-task-confirm { from { background-color: #e3ebff; } }
.today-task-time { padding-top: 3px; color: var(--today-muted); text-align: start; white-space: nowrap; font-size: .91rem; font-weight: 650; font-variant-numeric: tabular-nums; }
.today-task-copy { min-width: 0; overflow-wrap: anywhere; }
.today-task-copy h3 { margin: 0; color: var(--today-text); line-height: 1.45; font-size: .98rem; }
.today-task-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 9px; margin-top: 4px; color: var(--today-muted); font-size: .77rem; }
.today-task-tag { display: inline-flex; align-items: center; gap: 5px; }
.today-task-tag i { flex: none; width: 7px; height: 7px; border-radius: 50%; }
.today-task-description { margin-top: 4px; color: var(--today-muted); font-size: .79rem; }
.today-task-description summary { width: fit-content; color: var(--today-accent); cursor: pointer; }
.today-task-description p { max-width: 70ch; margin: 6px 0 1px; white-space: pre-wrap; }
.today-details-close, details[open] > summary .today-details-open { display: none; }
details[open] > summary .today-details-close { display: inline; }
.today-task-state { display: grid; justify-items: start; align-content: start; gap: 1px; min-width: 0; }
.today-state { display: inline-flex; align-items: center; gap: 3px; min-height: 22px; padding: 2px 6px; border-radius: 4px; color: var(--today-muted); background: #eaeef3; font-size: .75rem; white-space: nowrap; }
.today-state[data-task-status=RUNNING] { color: var(--today-accent); background: #ebf0fc; }
.today-state[data-task-status=COMPLETED] { color:#19623b; background:#eef8f0; }
.today-state[data-task-status=PARTIAL] { color:#805116; background:#fff6df; }
.today-state svg { flex: none; width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 2; }
.today-task-elapsed { padding-inline-start: 6px; color: var(--today-muted); font-size: .74rem; font-variant-numeric: tabular-nums; }
.today-task-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px; }
.today-focus-page:has(.today-timer) :is(.today-task-actions .btn, .today-task-description summary, .today-toolbar button) { scroll-margin-block-start: 207px; }
.today-empty { margin: 0; padding: 28px 20px; color: var(--today-muted); }
.today-timer {
  position: sticky;
  top: 76px;
  z-index: 13;
  display: grid;
  grid-template-columns: minmax(9rem,max-content) minmax(0,1fr) auto;
  align-items: center;
  gap: 8px 16px;
  padding: 11px 16px;
  margin-top: 12px;
  border: 1px solid #cbd6ee;
  border-inline-start: 3px solid var(--today-accent);
  border-radius: 6px;
  background: #eef2fa;
  color: var(--today-text);
}
.today-timer + .today-list { margin-top: 14px; }
.today-timer-clock { display: grid; align-content: center; }
.today-timer-clock span, .today-timer-copy label { color: var(--today-muted); font-size: .76rem; }
.today-timer-clock strong { white-space: nowrap; color: var(--today-accent); font-size: 1.8rem; letter-spacing: .01em; line-height: 1.1; font-variant-numeric: tabular-nums; }
.today-timer-copy { min-width: 0; }
.today-timer-copy h2 { margin: 0; font-size: .97rem; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
.today-timer-copy label { display: flex; align-items: center; flex-wrap: wrap; gap: 3px 7px; margin-top: 3px; }
.today-timer-select { width:min(100%,19rem); }
.today-review {
  width: min(100% - 32px, 520px);
  max-height: calc(100dvh - 32px);
  overflow: auto;
  padding: 0;
  border: 1px solid #c7cfdd;
  border-radius: 10px;
  background: var(--today-surface);
  color: var(--today-text);
  box-shadow: none;
}
.today-review::backdrop { background: rgb(21 31 50 / 23%); }
.today-review-form { display: grid; gap: 18px; padding: 19px 21px 0; }
.today-review-body { display:contents; }
.today-review-form header h2 { margin: 0 0 3px; font-size: 1.22rem; }
.today-review-form header p { margin: 0; color: var(--today-muted); font-size: .9rem; overflow-wrap: anywhere; }
.today-checklist { min-width: 0; margin: 0; padding: 0; border: 0; }
.today-checklist legend, .today-note label { display: block; margin: 0 0 6px; padding: 0; font-size: .9rem; font-weight: 700; }
.today-checklist legend span, .today-note label span { margin-inline-start: 5px; color: var(--today-muted); font-size: .78rem; font-weight: 500; }
.today-checklist-items { border: 1px solid var(--today-rule); border-radius: 5px; }
.today-checklist-items label { display: grid; grid-template-columns: 17px minmax(0,1fr); align-items: start; gap: 10px; padding: 9px 11px; font-size: .9rem; line-height: 22px; overflow-wrap: anywhere; }
.today-checklist-items label + label { border-top: 1px solid var(--today-rule); }
.today-checklist-items label:has(input:checked) { background: #eff3fe; }
.today-checklist-items input { inline-size: 17px; block-size: 17px; min-height: 0; padding: 0; margin: 2.5px 0 0; accent-color: var(--today-accent); }
.today-partial-hint { margin: 0; padding-inline-start: 10px; border-inline-start: 2px solid #bd841e; color: #765117; font-size: .84rem; line-height: 1.5; }
.today-note-size { display: grid; max-height: min(11rem, 28dvh); }
.today-note-size::after, .today-note-size textarea {
  grid-area: 1/1;
  min-width: 0;
  min-height: 66px;
  padding: 9px 11px;
  border: 1px solid var(--today-rule);
  border-radius: 5px;
  font: 400 .9rem / 1.55 "Helvetica Neue", Arial, "Microsoft YaHei", sans-serif;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  scrollbar-gutter: stable;
}
.today-note-size::after { content: attr(data-note); visibility: hidden; overflow: hidden; pointer-events: none; }
.today-note-size textarea { resize: none; max-height: min(11rem, 28dvh); overflow: auto; }
.today-review-form .error-text { margin: 0; }
.today-review-form footer { position: sticky; bottom: 0; z-index: 1; justify-content: flex-end; margin-inline: -21px; padding: 10px 21px 12px; border-top: 1px solid var(--today-rule); background: var(--today-surface); }
@container (max-width: 660px) {
  .today-task { grid-template-columns: 7.4rem minmax(0,1fr) 5rem; gap: 5px 9px; }
  .today-task-actions { grid-column: 2 / -1; }
}
@media (min-width: 701px) and (max-width: 1000px) {
  :global(html.desktop-client .workspace-shell:has(.today-focus-page) .site-header .workspace-switcher) {
    padding-inline: 8px;
  }
  :global(html.desktop-client .workspace-shell:has(.today-focus-page) .site-header .workspace-toggle) {
    grid-template-columns: 18px max-content 12px;
    gap: 6px;
    padding-inline: 8px;
    font-size: .82rem;
  }
  :global(html.desktop-client .workspace-shell:has(.today-focus-page) .site-header .workspace-toggle > span) {
    white-space: nowrap;
  }
  .today-focus-page .hero { grid-template-columns: minmax(max-content,8.5rem) minmax(0,1fr); }
  .today-focus-page .hero > div:nth-child(2) { padding: 17px 20px; }
  .today-focus-page .hero .date-block { padding: 17px; }
  .today-focus-page .hero-metrics { grid-column: 1 / -1; border-top: 1px solid var(--today-rule); border-left: 0; }
  .today-focus-page .hero-metrics > div { padding-block: 12px; }
}
@media (min-width: 701px) and (max-width: 900px) { .today-timer { top: 115px; } }
@media (prefers-reduced-motion: reduce) { .today-task--ack,.today-progress-block--ack progress { animation: none; } }

.hero-metrics {
  display: flex;
  flex-wrap: wrap;
}

.hero-metrics > div {
  flex: 1 0 max-content;
  padding-inline: 12px;
}

.hero :is(.date-block, .hero-metrics) strong {
  white-space: nowrap;
  overflow-wrap: normal;
  font-variant-numeric: tabular-nums;
}

.compact-today-page :is(.today-filter,.today-pages .btn,.today-task-actions .btn,.today-checklist-items label) { min-height:44px; }
.compact-today-page .today-filters { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); width:100%; }
.compact-today-page .today-filter { justify-content:center; gap:3px; padding:5px 4px; }
.compact-today-page .today-timer { position:static; }
.compact-today-page .today-review { max-height:none; overflow:hidden; }
.compact-today-page .today-review-form { grid-template-rows:auto minmax(0,1fr) auto; gap:0; max-height:calc(var(--review-vh,100dvh) - 20px); padding:0; }
.compact-today-page .today-review-form header { padding:12px 16px 8px; }
.compact-today-page .today-review-form header p { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; }
.compact-today-page .today-review-body { display:grid; gap:10px; min-height:0; padding:4px 16px 14px; overflow:auto; overscroll-behavior:contain; scroll-padding-block:8px; }
.compact-today-page .today-review-form footer { position:static; margin:0; padding:6px 16px max(8px,env(safe-area-inset-bottom)); }
.compact-today-page .today-checklist-items label { padding:8px; align-items:center; }
.compact-today-page .today-partial-hint { font-size:.78rem; }
.compact-today-page .today-note-size::after,.compact-today-page .today-note-size textarea { font-size:1rem; }
.compact-today-page .today-note-size,.compact-today-page .today-note-size textarea { max-height:max(66px,min(11rem,28dvh)); }
@media (max-width:540px), (max-height:500px) {
  .compact-today-page .hero { grid-template-columns:62px minmax(0,1fr); }
  .compact-today-page .hero > div:nth-child(2) { padding:9px 10px; }
  .compact-today-page .hero h1 { font-size:1.28rem; }
  .compact-today-page .hero > div:nth-child(2) .today-encouragement { margin:4px 0 0; }
  .compact-today-page .hero .date-block { padding:8px 6px; }
  .compact-today-page .hero-metrics > div { padding-block:7px; }
  .compact-today-page .star-today-heading { margin-bottom:7px; }
  .compact-today-page .star-today-heading h1 { font-size:1.35rem; }
  .compact-today-page .star-journey { min-height:0; padding:12px; }
  .compact-today-page .star-journey h2 { font-size:1.12rem; }
  .compact-today-page .star-journey p { margin-bottom:5px; }
  .compact-today-page .star-mini-metrics { margin-top:6px; }
  .compact-today-page .today-list { margin-top:10px; }
  .compact-today-page .today-timer { grid-template-columns:minmax(0,1fr) auto; gap:5px 10px; padding:8px 10px; }
  .compact-today-page .today-timer-copy { grid-column:1/-1; grid-row:2; }
  .compact-today-page .today-timer--next .today-timer-copy { grid-row:1; }
  .compact-today-page .today-timer--next .today-timer-actions { grid-column:1/-1; grid-row:2; }
  .compact-today-page .today-timer-clock strong { font-size:1.28rem; }
  .compact-today-page .today-timer-actions { gap:4px; }
  .compact-today-page .today-timer-actions .btn { padding:4px 8px; }
  .compact-today-page .today-head,.compact-today-page .today-toolbar { padding:7px 10px; gap:4px 8px; }
  .compact-today-page .today-head h2 { font-size:1.02rem; }
  .compact-today-page .today-progress-block { flex:1 1 auto; width:100%; }
  .compact-today-page .today-task { grid-template-columns:minmax(0,1fr) auto; padding:10px 12px; }
  .compact-today-page .today-task-time { grid-column:1; font-size:.77rem; }
  .compact-today-page .today-task-copy { display:contents; }
  .compact-today-page .today-task-copy h3 { grid-column:1/-1; grid-row:2; }
  .compact-today-page .today-task-meta { grid-column:1; grid-row:3; align-self:center; }
  .compact-today-page .today-task-description { grid-column:1/-1; grid-row:4; }
  .compact-today-page .today-task-state { grid-column:2; grid-row:1; justify-items:end; }
  .compact-today-page .today-task-actions { grid-column:2; grid-row:3; }
  .compact-today-page .today-task--done { padding-inline-start:10px; }
}
@media(max-width:400px){.compact-today-page .today-filters{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (min-width:540px) and (max-height:500px) {
  .compact-today-page:not(.starbound-today-page):has(.today-timer) { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); align-items:start; gap:8px; }
  .compact-today-page:not(.starbound-today-page) > :is(.today-list,.error-text) { grid-column:1/-1; }
  .compact-today-page .today-timer { margin-top:0; }
  .compact-today-page .star-today-heading>div { display:flex; flex-direction:row-reverse; align-items:baseline; gap:12px; }
  .compact-today-page .star-today-heading p { margin:0; }
  .compact-today-page .star-journey-work { display:grid; grid-template-columns:minmax(0,1fr) max-content; gap:4px 12px; }
  .compact-today-page .star-journey-work>:not(.star-action-row) { grid-column:1; margin-block:0; }
  .compact-today-page .star-action-row { grid-column:2; grid-row:2 / span 2; align-self:end; }
}

@media (max-width: 700px), (max-height: 500px) and (pointer: coarse) {
  .hero {
    grid-template-columns: minmax(76px, max-content) minmax(0, 1fr);
  }

  .hero .date-block strong {
    font-size: 1.15rem;
  }

  .hero-metrics > div {
    padding-inline: 10px;
  }

  .hero .hero-metrics strong {
    font-size: 1rem;
  }
}
</style>
