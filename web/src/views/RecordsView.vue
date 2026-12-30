<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { api, apiMessage, currentQueueOwner, serverScope } from '@/api/client';
import type { PageResponse, Plan, Tag, Task, TimeEntry, TrashItem } from '@/types';
import { downloadErrorMessage, downloadFile } from '@/download';
import { validPlanDate } from '@/pcPlanFields';
import { usesAndroidPilotLayout, usesWebPilotLayout, usesWorkspaceLayout } from '@/workspaceLayout';
import { provideStarboundFields } from '@/ui-foundation/starboundFields';
import { formatLedgerSeconds as duration } from '@/scheduleWindow';
import { localDate, shiftDate } from '@/todos';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import PlanTagPill from '@/components/PlanTagPill.vue';
import PlanConfirm from '@/components/PlanConfirm.vue';
const props = defineProps<{ routeOnly?: boolean }>();

const path=props.routeOnly?'/route-records':'/records';
const portableLayout=usesAndroidPilotLayout(path)||usesWebPilotLayout(path);
const workspaceLayout=() => usesWorkspaceLayout() || usesAndroidPilotLayout(path);
const desktop = computed(() => !props.routeOnly && workspaceLayout());
const routeDesktop = computed(() => props.routeOnly && workspaceLayout());
const starSurfaces=provideStarboundFields(() => portableLayout);
const pane = ref<'ledger' | 'trash'>('ledger');
const to = ref(localDate()), from = ref(shiftDate(to.value, -29));
const page = ref(0), compactSize = ref(6), legacySize = ref(20);
const size = computed({ get: () => desktop.value ? compactSize.value : legacySize.value, set: value => { if (desktop.value) compactSize.value = value; else legacySize.value = value; } });
const ledger = ref<PageResponse<TimeEntry> | null>(null), trash = ref<TrashItem[]>([]);
const plans = ref<Plan[]>([]), tags = ref<Tag[]>([]), tasks = ref<Task[]>([]);
const planId = ref(''), tagId = ref(''), taskId = ref(''), source = ref('');
const busy = ref(false), exporting = ref(false);
const ledgerLoading = ref(false), trashLoading = ref(false), plansLoading = ref(false), optionsLoading = ref(false);
const ledgerError = ref(''), trashError = ref(''), plansError = ref(''), optionsError = ref(''), exportError = ref(''), mutationError = ref('');
const exportMessage = ref(''), mutationMessage = ref('');
const target = ref<TrashItem | null>(null), confirmError = ref('');
const trashFallback = ref<HTMLHeadingElement>();
const error = computed(() => mutationError.value || ledgerError.value || trashError.value || plansError.value || optionsError.value || exportError.value);
const dateValid = computed(() => validPlanDate(from.value) && validPlanDate(to.value, from.value, shiftDate(from.value, 366)));
const planOptions = computed(() => [{ value: '', label: '全部计划' }, ...plans.value.map(item => ({ value: item.id, label: item.name }))]);
const tagOptions = computed(() => [{ value: '', label: '全部标签' }, ...tags.value.map(item => ({ value: item.id, label: item.name }))]);
const taskOptions = computed(() => [{ value: '', label: '全部任务' }, ...tasks.value.map(item => ({ value: item.id, label: `${item.date} · ${item.title}` }))]);
const sourceNames: Record<string, string> = { TIMER: '计时器', MANUAL: '手动补录', LEGACY: '旧版迁移' };
const sourceOptions = [{ value: '', label: '全部来源' }, ...Object.entries(sourceNames).map(([value, label]) => ({ value, label }))];
const sizeOptions = [6, 10, 20, 50, 100].map(value => ({ value: String(value), label: `${value} 条` }));
const trashTypes: Record<TrashItem['type'], string> = { TASK: '任务', MILESTONE: '里程碑', TEMPLATE: '模板', PLAN: '周期计划', TAG: '标签', MAINLINE: '目标路线', MAINLINE_ITEM: '路线步骤' };
const trashTypeColors = new Map<TrashItem['type'], string>([
  ['PLAN', '#3157a6'], ['TASK', '#087e74'], ['MILESTONE', '#9a610b'], ['TEMPLATE', '#7343b3'], ['TAG', '#b34873'], ['MAINLINE','#2563eb'], ['MAINLINE_ITEM','#0f766e'],
]);
const typeOptions = computed(() => [{ value: '', label: '全部类型' }, ...(props.routeOnly ? (['MAINLINE','MAINLINE_ITEM'] as const) : (['TASK', 'PLAN', 'MILESTONE', 'TEMPLATE', 'TAG'] as const)).map(type => ({ value: type, label: trashTypes[type] }))]);
const trashType = ref(''), trashPage = ref(0), trashSize = 10;
const visibleTrash = computed(() => trash.value.filter(item => Boolean(props.routeOnly) === ['MAINLINE', 'MAINLINE_ITEM'].includes(item.type)));
const filteredTrash = computed(() => visibleTrash.value.filter(item => !trashType.value || item.type === trashType.value));
const trashPages = computed(() => Math.ceil(filteredTrash.value.length / trashSize));
const trashRows = computed(() => filteredTrash.value.slice(trashPage.value * trashSize, (trashPage.value + 1) * trashSize));
const owner = currentQueueOwner(), scope = serverScope();
let ledgerRequest = 0, optionsRequest = 0, trashRequest = 0, plansRequest = 0, mounted = false;
const inContext = () => mounted && owner === currentQueueOwner() && scope === serverScope();

function filterParams() { return { from: from.value, to: to.value, page: page.value, size: size.value, planId: planId.value || undefined, tagId: tagId.value || undefined, taskId: taskId.value || undefined, source: source.value || undefined }; }
function exportParams() { const { page: _page, size: _size, ...params } = filterParams(); return params; }
function setFilter(field: 'from' | 'to' | 'plan' | 'tag' | 'task' | 'source', value: string) {
  const selection = { from, to, plan: planId, tag: tagId, task: taskId, source }[field];
  if (selection.value !== value) { selection.value = value; page.value = 0; }
}
function setSize(value: number) { if (size.value !== value) { size.value = value; page.value = 0; } }
function movePage(delta: number) {
  const next = page.value + delta;
  if (!ledgerLoading.value && ledger.value && next >= 0 && next < ledger.value.totalPages) page.value = next;
}
function setTrashType(value: string) { if (trashType.value !== value) { trashType.value = value; trashPage.value = 0; } }
function moveTrash(delta: number) {
  const next = trashPage.value + delta;
  if (!trashLoading.value && !trashError.value && !busy.value && next >= 0 && next < trashPages.value) trashPage.value = next;
}
async function loadLedger() {
  const request = ++ledgerRequest, params = filterParams(), key = JSON.stringify(params);
  const accepts = () => request === ledgerRequest && inContext() && !props.routeOnly && key === JSON.stringify(filterParams());
  ledger.value = null; ledgerError.value = ''; ledgerLoading.value = !props.routeOnly && dateValid.value;
  if (!ledgerLoading.value) return;
  try {
    const result = (await api.get<PageResponse<TimeEntry>>('/time-entries', { params })).data;
    if (accepts()) {
      if (params.page > 0 && params.page >= result.totalPages) page.value = Math.max(0, result.totalPages - 1);
      else ledger.value = result;
    }
  } catch (exception) { if (accepts()) ledgerError.value = apiMessage(exception); }
  finally { if (accepts()) ledgerLoading.value = false; }
}
async function loadTrash() {
  const request = ++trashRequest;
  const accepts = () => request === trashRequest && inContext();
  trashLoading.value = true; trashError.value = '';
  try {
    const result = (await api.get<TrashItem[]>('/trash')).data;
    if (accepts()) trash.value = result;
  } catch (exception) { if (accepts()) trashError.value = apiMessage(exception); }
  finally { if (accepts()) trashLoading.value = false; }
}
async function loadPlans() {
  const request = ++plansRequest;
  const accepts = () => request === plansRequest && inContext() && !props.routeOnly;
  if (props.routeOnly) { plansLoading.value = false; plansError.value = ''; return; }
  plansLoading.value = true; plansError.value = '';
  try {
    const result = (await api.get<Plan[]>('/plans')).data;
    if (accepts()) {
      plans.value = result;
      if (planId.value && !result.some(plan => plan.id === planId.value)) setFilter('plan', '');
    }
  } catch (exception) { if (accepts()) plansError.value = apiMessage(exception); }
  finally { if (accepts()) plansLoading.value = false; }
}
async function loadPlanOptions() {
  const request = ++optionsRequest, id = planId.value;
  const accepts = () => request === optionsRequest && inContext() && !props.routeOnly && id === planId.value;
  optionsError.value = ''; optionsLoading.value = !!id && !props.routeOnly;
  if (!optionsLoading.value) return;
  try {
    const [tagResponse, taskResponse] = await Promise.all([api.get<Tag[]>(`/plans/${id}/tags`), api.get<Task[]>(`/plans/${id}/tasks`)]);
    if (accepts()) { tags.value = tagResponse.data; tasks.value = taskResponse.data; }
  } catch (exception) { if (accepts()) optionsError.value = apiMessage(exception); }
  finally { if (accepts()) optionsLoading.value = false; }
}
async function download() {
  if (exporting.value || !dateValid.value || props.routeOnly || !inContext()) return;
  const params = exportParams(), key = JSON.stringify(params);
  const accepts = () => inContext() && !props.routeOnly && key === JSON.stringify(exportParams());
  exporting.value = true; exportError.value = ''; exportMessage.value = '';
  try {
    const response = await api.get('/time-entries/export', { params, responseType: 'blob' });
    if (!accepts()) return;
    const saved = await downloadFile(response.data as Blob, `plan-time-ledger-${params.from}-${params.to}.csv`);
    if (accepts()) exportMessage.value = saved ? '已导出计时流水。' : '已取消保存文件。';
  } catch (exception) {
    const detail = await downloadErrorMessage(exception);
    if (accepts()) exportError.value = detail ?? apiMessage(exception);
  } finally { exporting.value = false; }
}
function typeLabel(type: TrashItem['type']) { return trashTypes[type] ?? '其他'; }
function dateTime(value: string) { return new Date(value).toLocaleString('zh-CN'); }
function closePurge() { if (!busy.value) { target.value = null; confirmError.value = ''; } }
function askPurge(item: TrashItem) { if (!busy.value) { confirmError.value = ''; target.value = item; } }
function commandAllowed(item: TrashItem) { return !busy.value && inContext() && visibleTrash.value.some(row => row.id === item.id && row.type === item.type); }
async function applyTrash(item: TrashItem, action: 'restore' | 'purge', modal = false) {
  if (!commandAllowed(item)) return;
  const route = props.routeOnly, stillHere = () => inContext() && route === props.routeOnly;
  const hadFocus = document.activeElement;
  busy.value = true; mutationError.value = ''; mutationMessage.value = ''; confirmError.value = '';
  try {
    if (action === 'restore') await api.post(`/trash/${item.type}/${item.id}/restore`);
    else await api.delete(`/trash/${item.type}/${item.id}`);
    if (!stillHere()) return;
    trash.value = trash.value.filter(row => row.type !== item.type || row.id !== item.id);
    if (modal) target.value = null;
    mutationMessage.value = action === 'restore' ? '已恢复。' : '已永久删除。';
    await nextTick();
    if ((routeDesktop.value || desktop.value && pane.value === 'trash') && document.activeElement === document.body && (modal || !hadFocus?.isConnected)) trashFallback.value?.focus({preventScroll:true});
    if (action === 'restore') await Promise.all([loadTrash(), loadLedger(), loadPlans()]); else await loadTrash();
  } catch (exception) {
    if (stillHere()) {
      if (modal) confirmError.value = apiMessage(exception); else mutationError.value = apiMessage(exception);
    }
  } finally { busy.value = false; }
}
function restore(item: TrashItem) { void applyTrash(item, 'restore'); }
function purge(item: TrashItem) { if (commandAllowed(item) && confirm(`永久删除“${item.title}”？此操作无法恢复。`)) void applyTrash(item, 'purge'); }
function confirmPurge() { if (target.value) void applyTrash(target.value, 'purge', true); }

watch(planId, () => { tagId.value = ''; taskId.value = ''; tags.value = []; tasks.value = []; }, { flush: 'sync' });
watch([planId, () => props.routeOnly], loadPlanOptions);
watch([from, to, planId, tagId, taskId, source], () => { page.value = 0; exportError.value = ''; exportMessage.value = ''; }, { flush: 'sync' });
watch(size, () => { page.value = 0; }, { flush: 'sync' });
watch([from, to, planId, page, size, tagId, taskId, source, () => props.routeOnly], loadLedger);
watch(() => props.routeOnly, () => { pane.value = 'ledger'; trashType.value=''; trashPage.value=0; target.value = null; mutationError.value = ''; mutationMessage.value = ''; void loadPlans(); void loadTrash(); });
watch(trashPages, count => { if (trashPage.value >= count) trashPage.value = Math.max(0, count - 1); });
onMounted(() => { mounted = true; void loadLedger(); void loadTrash(); void loadPlans(); });
onUnmounted(() => { mounted = false; });
</script>

<template>
  <div v-if="desktop||routeDesktop" class="page records-page pc-records" :class="{'pc-records--star':starSurfaces&&(desktop||portableLayout)}">
    <header class="page-head"><div><h1>{{routeOnly?'路线记录与恢复':'记录与恢复'}}</h1><p>{{routeOnly?'找回已删除的目标路线与步骤。':'查看周期计划的计时记录，或找回已删除的内容。'}}</p></div></header>
    <div v-if="desktop" class="pc-records-switch" role="group" aria-label="记录分类">
      <button class="btn" type="button" aria-controls="pc-records-ledger" :aria-pressed="pane==='ledger'" @click="pane='ledger'">计时流水</button>
      <button class="btn" type="button" aria-controls="pc-records-trash" :aria-pressed="pane==='trash'" @click="pane='trash'">回收站</button>
    </div>

    <section v-if="desktop" v-show="pane==='ledger'" id="pc-records-ledger" class="pc-records-card" aria-labelledby="pc-records-ledger-title">
      <header class="pc-records-head pc-ledger-heading">
        <div class="pc-records-title"><h2 id="pc-records-ledger-title">计时流水</h2><span v-if="ledger">{{ ledger.totalElements }} 条</span></div>
        <button class="btn pc-records-export" type="button" :disabled="exporting || !dateValid" aria-describedby="pc-records-export-range"
          :title="`导出 ${from} 至 ${to} 符合当前筛选的全部记录。`" @click="download">导出 CSV</button>
      </header>
      <div class="pc-records-filters" role="group" aria-label="计时筛选">
        <div class="pc-records-primary">
          <ScheduleDatePicker :model-value="from" label="开始日期" :min="shiftDate(to,-366)" :max="to" required @update:model-value="setFilter('from',$event)"/>
          <ScheduleDatePicker :model-value="to" label="结束日期" :min="from" :max="shiftDate(from,366)" required @update:model-value="setFilter('to',$event)"/>
          <ScheduleSelect :model-value="planId" :options="planOptions" label="计划" :disabled="plansLoading" @update:model-value="setFilter('plan',$event)"/>
          <ScheduleSelect :model-value="source" :options="sourceOptions" label="来源" @update:model-value="setFilter('source',$event)"/>
        </div>
        <p v-if="plansLoading" class="pc-records-muted" role="status">正在读取计划…</p>
        <div v-if="plansError" class="pc-records-state"><p class="error-text" role="alert">{{ plansError }}</p><button class="btn" type="button" @click="loadPlans">重新读取计划</button></div>
        <div v-if="planId" class="pc-records-options">
          <ScheduleSelect :model-value="tagId" :options="tagOptions" label="标签" :disabled="optionsLoading || !!optionsError" @update:model-value="setFilter('tag',$event)"/>
          <ScheduleSelect :model-value="taskId" :options="taskOptions" label="任务" :disabled="optionsLoading || !!optionsError" @update:model-value="setFilter('task',$event)"/>
          <p v-if="optionsLoading" class="pc-records-muted" role="status">正在读取标签和任务…</p>
          <div v-if="optionsError" class="pc-records-state"><p class="error-text" role="alert">{{ optionsError }}</p><button class="btn" type="button" @click="loadPlanOptions">重新读取选项</button></div>
        </div>
      </div>

      <div class="pc-records-head">
        <div class="pc-records-tools">
          <div class="pc-records-pager" role="group" aria-label="计时流水分页">
            <ScheduleSelect :model-value="String(size)" :options="sizeOptions" label="每页" @update:model-value="setSize(Number($event))"/>
            <span v-if="ledger && ledger.totalPages>1">第 {{ ledger.page+1 }} / {{ ledger.totalPages }} 页</span>
            <div v-if="ledger && ledger.totalPages>1" class="button-row">
              <button class="btn" type="button" :disabled="ledgerLoading || !ledger || ledger.page===0" @click="movePage(-1)">上一页</button>
              <button class="btn" type="button" :disabled="ledgerLoading || !ledger || ledger.page+1>=ledger.totalPages" @click="movePage(1)">下一页</button>
            </div>
          </div>
        </div>
      </div>
      <p id="pc-records-export-range" class="pc-records-sr-only">导出 {{ from }} 至 {{ to }} 符合当前筛选的全部记录。</p>
      <p v-if="exporting || exportMessage" class="pc-records-muted pc-records-export-feedback" role="status">{{ exporting ? '正在准备导出…' : exportMessage }}</p>
      <p v-if="exportError" class="error-text pc-records-export-feedback" role="alert">{{ exportError }}</p>
      <p v-if="ledgerLoading" class="pc-records-muted pc-records-note" role="status">正在读取计时流水…</p>
      <div v-else-if="ledgerError" class="pc-records-state pc-records-note"><p class="error-text" role="alert">{{ ledgerError }}</p><button class="btn" type="button" @click="loadLedger">重新读取流水</button></div>
      <p v-else-if="!dateValid" class="pc-records-muted pc-records-note">请选择有效的日期范围（最多 367 天）。</p>
      <p v-else-if="ledger && !ledger.content.length" class="pc-records-muted pc-records-note">所选范围没有计时记录。</p>
      <table v-else-if="ledger" class="pc-records-table" role="table" aria-label="计时流水明细">
        <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">开始时间</th><th role="columnheader" scope="col">任务</th><th role="columnheader" scope="col">标签</th><th role="columnheader" scope="col">来源</th><th role="columnheader" scope="col">实际时长</th></tr></thead>
        <tbody role="rowgroup"><tr v-for="entry in ledger.content" :key="entry.id" role="row">
          <td role="cell" class="pc-records-date"><span class="pc-records-cell-label" aria-hidden="true">开始时间</span><time :datetime="entry.startedAt">{{ dateTime(entry.startedAt) }}</time></td>
          <td role="cell" class="pc-records-task"><span class="pc-records-cell-label" aria-hidden="true">任务</span>{{ entry.taskTitle }}</td>
          <td role="cell" class="pc-records-tag"><span class="pc-records-cell-label" aria-hidden="true">标签</span><PlanTagPill v-if="entry.tagName" :name="entry.tagName" :color="entry.tagColor"/><span v-else class="pc-records-muted">无标签</span></td>
          <td role="cell"><span class="pc-records-cell-label" aria-hidden="true">来源</span>{{ sourceNames[entry.source] ?? '其他来源' }}</td>
          <td role="cell" class="pc-records-duration"><span class="pc-records-cell-label" aria-hidden="true">实际时长</span>{{ duration(entry.seconds) }}</td>
        </tr></tbody>
      </table>
    </section>

    <section v-show="routeOnly||pane==='trash'" id="pc-records-trash" class="pc-records-card" aria-labelledby="pc-records-trash-title">
      <header class="pc-records-head">
        <div class="pc-records-title"><h2 id="pc-records-trash-title" ref="trashFallback" tabindex="-1">回收站</h2>
          <span v-if="!trashLoading && !trashError">{{ trashType ? `${filteredTrash.length} / ${visibleTrash.length} 条` : `${visibleTrash.length} 条` }}</span></div>
        <div class="pc-records-tools">
          <ScheduleSelect :model-value="trashType" :options="typeOptions" label="类型" :disabled="busy||trashLoading||!!trashError" @update:model-value="setTrashType"/>
          <div v-if="trashPages>1 && !trashLoading && !trashError" class="pc-records-pager" role="group" aria-label="回收站分页">
            <span>第 {{ trashPage+1 }} / {{ trashPages }} 页</span>
            <div class="button-row"><button class="btn" type="button" :disabled="busy || trashPage===0" @click="moveTrash(-1)">上一页</button><button class="btn" type="button" :disabled="busy || trashPage+1>=trashPages" @click="moveTrash(1)">下一页</button></div>
          </div>
        </div>
      </header>
      <p v-if="mutationMessage" class="success-text pc-records-note" role="status">{{ mutationMessage }}</p>
      <p v-if="mutationError" class="error-text pc-records-note" role="alert">{{ mutationError }}</p>
      <p v-if="trashLoading" class="pc-records-muted pc-records-note" role="status">正在读取回收站…</p>
      <div v-else-if="trashError" class="pc-records-state pc-records-note"><p class="error-text" role="alert">{{ trashError }}</p><button class="btn" type="button" @click="loadTrash">重新读取回收站</button></div>
      <p v-else-if="!visibleTrash.length" class="pc-records-muted pc-records-note">回收站为空。</p>
      <p v-else-if="!filteredTrash.length" class="pc-records-muted pc-records-note">该类型没有已删除的项目。</p>
      <ul v-else class="pc-trash-list">
        <li v-for="item in trashRows" :key="`${item.type}-${item.id}`">
          <div class="pc-trash-item">
            <div class="pc-trash-title"><PlanTagPill :name="typeLabel(item.type)" :color="trashTypeColors.get(item.type) ?? '#64748b'"/><strong>{{ item.title }}</strong></div>
            <div class="pc-trash-meta"><span v-if="item.detail">{{ item.detail }}</span><span>删除于 <time :datetime="item.deletedAt">{{ dateTime(item.deletedAt) }}</time></span></div>
          </div>
          <div class="button-row pc-trash-actions" role="group" :aria-label="`处理 ${item.title}`">
            <button class="btn primary" type="button" :disabled="busy" @click="restore(item)">恢复</button>
            <button class="btn danger" type="button" :disabled="busy" @click="askPurge(item)">永久删除</button>
          </div>
        </li>
      </ul>
      <PlanConfirm :open="!!target" title="永久删除项目？" :message="target ? `永久删除「${target.title}」后无法恢复。` : ''" action="永久删除" :busy="busy" :error="confirmError" @close="closePurge" @confirm="confirmPurge"/>
    </section>
  </div>
  <div v-else class="page records-page"><header class="page-head"><div><p class="eyebrow">RECORDS / TIME / RECOVERY</p><h1>{{ routeOnly ? '路线记录与恢复' : '记录与恢复' }}</h1><p>{{ routeOnly ? '只显示已删除的目标路线与步骤，恢复不会改变周期计划。' : '周期计划计时流水与回收站，不包含目标路线。' }}</p></div></header><p v-if="error" class="error-text">{{ error }}</p>
    <section v-if="!routeOnly" class="records-section"><header class="section-title"><div><p class="eyebrow">TIME LEDGER / PAGINATED</p><h2>计时流水</h2></div><button class="btn" @click="download">导出 CSV</button></header><div class="records-filter records-filter--wide"><label>开始<input v-model="from" type="date" :max="to" /></label><label>结束<input v-model="to" type="date" :min="from" /></label><label>计划<select v-model="planId"><option value="">全部计划</option><option v-for="plan in plans" :key="plan.id" :value="plan.id">{{ plan.name }}</option></select></label><label>标签<select v-model="tagId" :disabled="!planId"><option value="">全部标签</option><option v-for="tag in tags" :key="tag.id" :value="tag.id">{{ tag.name }}</option></select></label><label>任务<select v-model="taskId" :disabled="!planId"><option value="">全部任务</option><option v-for="task in tasks" :key="task.id" :value="task.id">{{ task.date }} · {{ task.title }}</option></select></label><label>来源<select v-model="source"><option value="">全部来源</option><option value="TIMER">计时器</option><option value="MANUAL">手动补录</option><option value="LEGACY">旧版迁移</option></select></label><label>每页<select v-model.number="size"><option :value="20">20 项</option><option :value="50">50 项</option><option :value="100">100 项</option></select></label></div><div class="table-scroll"><table><thead><tr><th>开始时间</th><th>任务</th><th>标签</th><th>来源</th><th>实际时长</th></tr></thead><tbody><tr v-for="entry in ledger?.content" :key="entry.id"><td>{{ new Date(entry.startedAt).toLocaleString('zh-CN') }}</td><td>{{ entry.taskTitle }}</td><td><i class="tag-dot" :style="{ background: entry.tagColor ?? '#667085' }" />{{ entry.tagName }}</td><td>{{ entry.source }}</td><td>{{ duration(entry.seconds) }}</td></tr></tbody></table></div><p v-if="!ledger?.content.length" class="empty">所选范围没有计时记录。</p><footer v-if="ledger&&ledger.totalPages>1" class="pagination-bar"><span>第 {{ ledger.page + 1 }} / {{ ledger.totalPages }} 页</span><div class="button-row"><button class="btn" :disabled="!ledger || ledger.page === 0" @click="page--">上一页</button><button class="btn" :disabled="!ledger || ledger.page >= ledger.totalPages - 1" @click="page++">下一页</button></div></footer></section>
    <section class="records-section"><header class="section-title"><div><p class="eyebrow">RECYCLE BIN</p><h2>回收站</h2></div><span>{{ visibleTrash.length }}</span></header><article v-for="item in visibleTrash" :key="`${item.type}-${item.id}`" class="trash-row"><div><span class="tag">{{ typeLabel(item.type) }}</span><h3>{{ item.title }}</h3><p>{{ item.detail }} · 删除于 {{ new Date(item.deletedAt).toLocaleString('zh-CN') }}</p></div><div class="button-row"><button class="btn primary" :disabled="busy" @click="restore(item)">恢复</button><button class="btn danger" :disabled="busy" @click="purge(item)">永久删除</button></div></article><p v-if="!visibleTrash.length" class="empty">回收站为空。</p></section>
  </div>
</template>

<style scoped>
.pc-records .page-head{border:0;padding-block:12px 14px}
.pc-records :is(h1,h2,p){margin:0}.pc-records h2{font-size:1.125rem}
.pc-records-switch{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.pc-records .btn,.pc-records :deep(.calendar-trigger),.pc-records :deep(.select-trigger){min-height:36px;padding-block:6px}
@media(max-width:700px) {
 .pc-records .btn,.pc-records :deep(.calendar-trigger),.pc-records :deep(.select-trigger){min-height:44px}
}
.pc-records-switch .btn[aria-pressed=true]{border-color:var(--blue);background:var(--blue-soft);color:var(--blue);font-weight:700}
.pc-records :is(button,[tabindex]):focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.pc-records-card{min-width:0;padding:14px 16px;border:1px solid var(--line);border-radius:9px;background:var(--paper)}
.pc-records-filters{padding-bottom:8px;border-bottom:1px solid var(--line)}
.pc-records-primary,.pc-records-options{display:grid;gap:7px 11px;align-items:start}
.pc-records-primary{grid-template-columns:repeat(2,minmax(0,1.12fr)) minmax(0,1.25fr) minmax(0,.85fr)}
.pc-records-options{grid-template-columns:repeat(2,minmax(0,1fr));margin-top:7px}
.pc-records-filters :deep(.schedule-select),.pc-records-filters :deep(.schedule-date-control){display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:6px}
.pc-records-filters :deep(.calendar-label),.pc-records-filters :deep(.select-label){margin:0;white-space:nowrap}
.pc-records-options :is(p,.pc-records-state){grid-column:1/-1}
.pc-records-filters>p,.pc-records-filters>.pc-records-state{margin-top:8px}
.pc-records-head,.pc-records-title,.pc-records-tools,.pc-records-pager,.pc-records-pager .button-row,.pc-records-state{display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap}
.pc-records-head{justify-content:space-between}
.pc-records-tools{column-gap:14px;min-width:0}
.pc-records-head{padding-block:10px 8px}
.pc-records-title span,.pc-records-pager span,.pc-records-muted,.pc-trash-meta{font-size:.875rem;color:var(--muted)}
.pc-records-pager :deep(.schedule-select),.pc-records-head>:deep(.schedule-select){display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:6px;min-width:104px}
.pc-records-pager :deep(.select-label),.pc-records-head>:deep(.select-label){margin:0;white-space:nowrap}
.pc-records-table{width:100%;border-collapse:collapse;table-layout:fixed}
.pc-records-table :is(th,td){padding:8px 8px;text-align:left;border-top:1px solid var(--line);overflow-wrap:anywhere}
.pc-records-table th{color:var(--muted);font-size:.82rem}
.pc-records-table th:first-child{width:155px}.pc-records-table th:nth-child(3){width:20%}.pc-records-table th:nth-child(4){width:95px}.pc-records-table th:last-child{width:100px}
.pc-records-table :is(th:last-child,.pc-records-duration){text-align:right}
.pc-records-date,.pc-records-duration,.pc-records-pager,.pc-trash-meta time{font-variant-numeric:tabular-nums}
.pc-records-duration{white-space:nowrap;font-weight:650}.pc-records-cell-label{display:none}
.pc-records-sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.pc-records .pc-records-export-feedback{margin:0 0 8px;overflow-wrap:anywhere}
.pc-records .pc-records-note{padding-block:10px}
.pc-trash-list{padding:0;margin:0;list-style:none}.pc-trash-list li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 14px;padding:9px 0;border-top:1px solid var(--line);align-items:center}
.pc-trash-item{display:grid;gap:3px;min-width:0;overflow-wrap:anywhere}
.pc-trash-title,.pc-trash-meta{display:flex;flex-wrap:wrap;align-items:baseline;gap:3px 8px}
.pc-trash-title :deep(.plan-tag-pill){box-sizing:border-box;flex:0 0 auto;inline-size:90px;white-space:nowrap}
.pc-trash-title strong{flex:1 1 130px;min-width:0}
.pc-trash-meta{font-size:.8rem}.pc-trash-meta time{white-space:nowrap}
.pc-trash-actions{column-gap:28px;row-gap:8px}
.pc-records--star{
 --records-star-band:#f5edf8;--records-star-border:#d6c6e4;--records-star-ink:#513280;--records-star-accent:#533487;
}
.pc-records--star .page-head{
 margin-bottom:12px;padding:14px 16px;border:1px solid var(--records-star-border);
 border-inline-start:3px solid #bc465b;border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--records-star-band));
}
.pc-records--star :is(h1,h2,.pc-records-duration){color:var(--records-star-ink)}
.pc-records--star .pc-records-card{border-color:var(--records-star-border);border-radius:10px}
.pc-records--star .pc-records-filters{
 padding:8px 10px;border:1px solid var(--records-star-border);border-radius:8px;background:var(--records-star-band);
}
.pc-records--star .pc-records-table thead{background:var(--records-star-band)}
.pc-records--star :is(.pc-records-table th,.pc-records-table td,.pc-trash-list li){border-color:var(--records-star-border)}
.pc-records--star .pc-trash-list li:focus-within{background:#faf5fb}
.pc-records--star .btn:not(.primary,.danger,:disabled,[aria-pressed=true]){
 color:var(--records-star-ink);border-color:var(--records-star-border);background:var(--paper);
}
.pc-records--star .btn:not(.primary,.danger,:disabled,[aria-pressed=true]):hover{
 background:var(--records-star-band);border-color:var(--records-star-ink);
}
.pc-records--star :is(.pc-records-switch .btn[aria-pressed=true],.pc-trash-actions .primary:not(:disabled)){
 color:#fff;background:var(--records-star-accent);border-color:var(--records-star-accent);
}
.pc-records--star :is(.pc-records-switch .btn[aria-pressed=true],.pc-trash-actions .primary:not(:disabled)):hover{
 background:#43276f;border-color:#43276f;
}
.pc-records--star :is(button,[tabindex]):focus-visible{outline:2px solid #2557bd;outline-offset:2px}
@media(max-width:1050px){.pc-records-primary{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:900px){
 .pc-records-table,.pc-records-table tbody{display:block}
 .pc-records-table thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
 .pc-records-table tbody tr{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr) auto;gap:6px 10px;padding:8px 0;border-top:1px solid var(--line)}
 .pc-records--star .pc-records-table tbody tr{border-color:var(--records-star-border)}
 .pc-records-table td{padding:0;border:0;min-width:0}.pc-records-date,.pc-records-task{grid-column:1/-1}
 .pc-records-cell-label{display:block;font-size:.74rem;font-weight:400;color:var(--muted);margin-bottom:2px}
}
@media(max-width:550px){
 .pc-records-card{padding:10px 12px}
 .pc-records-filters :deep(.schedule-select),.pc-records-filters :deep(.schedule-date-control){grid-template-columns:minmax(0,1fr);gap:3px}
 .pc-records-tools{justify-content:space-between;flex-basis:100%}
 .pc-records-table tbody tr{grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:7px}
 .pc-records-tag{grid-column:1/-1}
 .pc-trash-list li{grid-template-columns:minmax(0,1fr)}
 .pc-trash-list li .button-row{justify-content:flex-start}
}
</style>
