<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import { api, apiMessage, currentQueueOwner, serverScope } from '@/api/client';
import type { PageResponse, Plan, Reflection } from '@/types';
import { downloadErrorMessage, downloadFile } from '@/download';
import { validPlanDate } from '@/pcPlanFields';
import { usesAndroidPilotLayout, usesWebPilotLayout, usesWorkspaceLayout } from '@/workspaceLayout';
import { provideStarboundFields } from '@/ui-foundation/starboundFields';
import { localDate, shiftDate } from '@/todos';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import PlanGrowText from '@/components/PlanGrowText.vue';

const desktop = computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout('/reviews'));
const starSurfaces=provideStarboundFields(() => usesAndroidPilotLayout('/reviews') || usesWebPilotLayout('/reviews'));
const plans = ref<Plan[]>([]);
const planId = ref('');
const reviewDate = ref('');
const activePlan = computed(() => plans.value.find(item => item.id === planId.value));
const planOptions = computed(() => plans.value.map(item => ({ value: item.id, label: item.name })));
const historyFrom = ref('');
const historyTo = ref('');
const history = ref<PageResponse<Reflection> | null>(null);
const current = ref<Reflection | null>(null);
const page = ref(0);
const compactSize = ref(5), legacySize = ref(10);
const size = computed({
  get: () => desktop.value ? compactSize.value : legacySize.value,
  set: value => { if (desktop.value) compactSize.value = value; else legacySize.value = value; }
});
const pageOptions = [5, 10, 20, 50].map(count => ({ value: String(count), label: `${count} 条` }));
const exportOptions = ref<HTMLDetailsElement>();
function closeExport(restoreFocus: boolean) {
  const details = exportOptions.value;
  if (!details?.open) return;
  details.open = false;
  if (restoreFocus) details.querySelector('summary')?.focus();
}
function chooseExport(format: 'CSV' | 'MARKDOWN') { closeExport(true); void download(format); }
function exportFocusOut(event: FocusEvent) {
  if (event.relatedTarget instanceof Node && !exportOptions.value?.contains(event.relatedTarget)) closeExport(false);
}
const plansError = ref(''), dayError = ref(''), historyError = ref(''), saveError = ref(''), exportError = ref('');
const plansLoading = ref(false), dayLoading = ref(false), historyLoading = ref(false), dayReady = ref(false);
const error = computed(() => plansError.value || dayError.value || saveError.value || historyError.value || exportError.value);
const message = ref('');
const exportMessage = ref('');
const busy = ref(false), exporting = ref(false);
const blank = () => ({ completedSummary: '', unfinishedSummary: '', blockers: '', firstTaskTomorrow: '', energy: null as number | null, note: '' });
const draft = reactive(blank()), baseline = ref(JSON.stringify(draft));
const previewEnergy = ref<number | null>(null);
const displayedEnergy = computed(() => (busy.value ? draft.energy : previewEnergy.value ?? draft.energy) ?? 0);
const dirty = computed(() => baseline.value !== JSON.stringify(draft));
const historyRangeValid = computed(() => validPlanDate(historyFrom.value) && validPlanDate(historyTo.value, historyFrom.value, shiftDate(historyFrom.value, 366)));
let dayRequest = 0, historyRequest = 0, active = true;
const owner = currentQueueOwner(), scope = serverScope();
const inContext = () => active && owner === currentQueueOwner() && scope === serverScope();

function resetDraft(reflection: Reflection | null) {
  clearPreview();
  current.value = reflection;
  Object.assign(draft, reflection ? { completedSummary: reflection.completedSummary, unfinishedSummary: reflection.unfinishedSummary, blockers: reflection.blockers, firstTaskTomorrow: reflection.firstTaskTomorrow, energy: reflection.energy, note: reflection.note } : blank());
  baseline.value = JSON.stringify(draft);
}
function clearPreview() { previewEnergy.value = null; }
function previewStar(event: PointerEvent, value: number) {
  if (event.pointerType === 'mouse' && !busy.value) previewEnergy.value = value;
}
function clearRating() { clearPreview(); draft.energy = null; }
function mayLeaveDay() {
  return !busy.value && (!desktop.value || !dirty.value || confirm('这天的复盘有未保存的修改。确定放弃吗？'));
}
function selectPlan(id: string) {
  const plan = plans.value.find(item => item.id === id);
  if (!plan || id === planId.value || !mayLeaveDay()) return;
  planId.value = id; reviewDate.value = plan.startDate;
  historyFrom.value = [plan.startDate, shiftDate(plan.endDate, -366)].sort()[1]; historyTo.value = plan.endDate; page.value = 0;
}
function selectHistory(item: Reflection) { selectDate(item.date); }
function selectDate(date: string) {
  if (date !== reviewDate.value && activePlan.value && (desktop.value ? validPlanDate(date, activePlan.value.startDate, activePlan.value.endDate) : !date || validPlanDate(date)) && mayLeaveDay()) reviewDate.value = date;
}
function setFilter(field: 'from' | 'to', value: string) {
  if (field === 'from') historyFrom.value = value; else historyTo.value = value;
  page.value = 0;
}
function setSize(value: number) { size.value = value; page.value = 0; }
function setPage(value: number) {
  if (!historyLoading.value && !historyError.value && history.value && value >= 0 && value < history.value.totalPages) page.value = value;
}
async function loadPlans() {
  plansLoading.value = true; plansError.value = '';
  try {
    const result = (await api.get<Plan[]>('/plans')).data;
    if (!inContext()) return;
    plans.value = result;
    if (!planId.value && result[0]) selectPlan(result[0].id);
  } catch (exception) { if (inContext()) plansError.value = apiMessage(exception); }
  finally { if (inContext()) plansLoading.value = false; }
}
async function loadDay() {
  const request = ++dayRequest, id = planId.value, date = reviewDate.value;
  const accepts = () => request === dayRequest && inContext() && id === planId.value && date === reviewDate.value;
  resetDraft(null); dayReady.value = false; dayError.value = ''; saveError.value = ''; message.value = '';
  dayLoading.value = !!id && !!date;
  if (!dayLoading.value) return;
  try {
    const response = await api.get<PageResponse<Reflection>>(`/plans/${id}/reflections/page`, { params: { from: date, to: date, page: 0, size: 1 } });
    if (accepts()) { resetDraft(response.data.content[0] ?? null); dayReady.value = true; }
  } catch (exception) { if (accepts()) dayError.value = apiMessage(exception); }
  finally { if (accepts()) dayLoading.value = false; }
}
async function loadHistory() {
  const request = ++historyRequest, id = planId.value, from = historyFrom.value, to = historyTo.value, index = page.value, batch = size.value;
  const accepts = () => request === historyRequest && inContext() && id === planId.value && from === historyFrom.value && to === historyTo.value && index === page.value && batch === size.value;
  historyError.value = ''; history.value = null;
  historyLoading.value = !!id && historyRangeValid.value;
  if (!historyLoading.value) return;
  try {
    const value = (await api.get<PageResponse<Reflection>>(`/plans/${id}/reflections/page`, { params: { from, to, page: index, size: batch } })).data;
    if (accepts()) {
      if (index && index >= value.totalPages) page.value = Math.max(0, value.totalPages - 1);
      else history.value = value;
    }
  } catch (exception) { if (accepts()) historyError.value = apiMessage(exception); }
  finally { if (accepts()) historyLoading.value = false; }
}
async function save() {
  if (!planId.value || !dayReady.value || busy.value || !inContext()) return;
  const id = planId.value, date = reviewDate.value, version = current.value?.version;
  busy.value = true; saveError.value = ''; message.value = '';
  try {
    const response = await api.put<Reflection>(`/plans/${id}/reflections/${date}`, { ...draft, version });
    if (!inContext() || id !== planId.value || date !== reviewDate.value) return;
    resetDraft(response.data); message.value = '当日复盘已保存。'; void loadHistory();
  } catch (exception) { if (inContext()) saveError.value = apiMessage(exception); }
  finally { busy.value = false; }
}
async function download(format: 'CSV' | 'MARKDOWN') {
  if (!planId.value || !historyRangeValid.value || exporting.value || !inContext()) return;
  const id = planId.value, from = historyFrom.value, to = historyTo.value;
  const accepts = () => inContext() && id === planId.value && from === historyFrom.value && to === historyTo.value;
  exporting.value = true; exportError.value = ''; exportMessage.value = '';
  try {
    const response = await api.get(`/plans/${id}/reflections/export`, { params: { from, to, format }, responseType: 'blob' });
    if (!accepts()) return;
    const saved = await downloadFile(response.data as Blob, `plan-reflections-${from}-${to}.${format === 'CSV' ? 'csv' : 'md'}`);
    if (accepts()) exportMessage.value = saved ? '已导出复盘。' : '已取消保存文件。';
  } catch (exception) {
    const detail = await downloadErrorMessage(exception);
    if (accepts()) exportError.value = detail ?? apiMessage(exception);
  } finally { exporting.value = false; }
}
function rereadDay() { if (mayLeaveDay()) void loadDay(); }
function beforeUnload(event: BeforeUnloadEvent) {
  if (desktop.value && inContext() && (dirty.value || busy.value)) { event.preventDefault(); event.returnValue = ''; }
}
watch([planId, reviewDate], loadDay);
watch([planId, historyFrom, historyTo], () => { exportError.value = ''; exportMessage.value = ''; closeExport(false); });
watch(desktop, () => { clearPreview(); page.value = 0; }, { flush: 'sync' });
watch([planId, historyFrom, historyTo, page, size], loadHistory);
onBeforeRouteLeave(() => !inContext() || mayLeaveDay());
onMounted(() => { void loadPlans(); window.addEventListener('beforeunload', beforeUnload); });
onUnmounted(() => { active = false; window.removeEventListener('beforeunload', beforeUnload); });
</script>

<template>
  <div v-if="desktop" class="page review-page pc-review" :class="{'pc-review--star':starSurfaces}">
    <header class="page-head"><div><h1>每日复盘</h1><p>记录今天的进展，给明天留一件可以开始的事。</p></div></header>
    <p v-if="plansLoading" class="pc-review-card pc-review-muted" role="status">正在读取计划…</p>
    <div v-else-if="plansError" class="pc-review-card pc-review-state"><p class="error-text" role="alert">{{ plansError }}</p><button class="btn" type="button" @click="loadPlans">重新读取计划</button></div>
    <p v-else-if="!activePlan" class="pc-review-card pc-review-muted">创建周期计划后，可以开始记录每日复盘。</p>
    <template v-else>
      <section class="pc-review-card pc-review-controls" aria-label="选择复盘">
        <ScheduleSelect :model-value="planId" label="计划" :options="planOptions" :disabled="busy" @update:model-value="selectPlan"/>
        <ScheduleDatePicker :model-value="reviewDate" label="复盘日期" :min="activePlan.startDate" :max="activePlan.endDate" :disabled="busy" required @update:model-value="selectDate"/>
      </section>
      <div class="pc-review-layout">
        <section class="pc-review-card" aria-labelledby="pc-review-day">
          <header class="pc-review-heading"><h2 id="pc-review-day">记录当天</h2><time :datetime="reviewDate">{{ reviewDate }}</time></header>
          <p v-if="dayLoading" class="pc-review-muted" role="status">正在读取当天复盘…</p>
          <div v-else-if="dayError" class="pc-review-state"><p class="error-text" role="alert">{{ dayError }}</p><button class="btn" type="button" @click="rereadDay">重新读取当天</button></div>
          <form v-else-if="dayReady" class="pc-review-form" @submit.prevent="save">
            <p v-if="!current" class="pc-review-muted">这一天还没有复盘。</p>
            <div class="pc-review-two">
              <PlanGrowText v-model="draft.completedSummary" label="完成了什么" :maxlength="2000" :disabled="busy"/>
              <PlanGrowText v-model="draft.unfinishedSummary" label="哪些未完成" :maxlength="2000" :disabled="busy"/>
            </div>
            <PlanGrowText v-model="draft.blockers" label="阻塞因素" :maxlength="2000" :disabled="busy"/>
            <div class="pc-review-tomorrow">
              <label>明日第一件事<input v-model="draft.firstTaskTomorrow" maxlength="1000" :disabled="busy"/></label>
              <fieldset class="pc-review-rating" :disabled="busy" @keydown="clearPreview" @change="clearPreview">
                <legend>精力评分</legend>
                <div class="pc-review-stars" @pointerleave="clearPreview" @pointercancel="clearPreview">
                  <label v-for="value in 5" :key="value" :class="{lit:value <= displayedEnergy, previewed:!busy && value===previewEnergy}" @pointermove="previewStar($event,value)">
                    <input v-model="draft.energy" type="radio" name="pc-review-energy" :value="value" :aria-label="`${value} 星`"/>
                    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.2-6.2 3.2 1.2-6.8-5-4.9 6.9-1z"/></svg>
                  </label>
                </div>
                <div class="pc-review-rating-status"><span>{{ draft.energy === null ? '未评分' : `${draft.energy} / 5` }}</span><button type="button" :aria-disabled="draft.energy===null" @click="clearRating">清除评分</button></div>
              </fieldset>
            </div>
            <PlanGrowText v-model="draft.note" label="补充备注" :maxlength="2000" :disabled="busy"/>
            <div v-if="saveError" class="pc-review-state">
              <p class="error-text" role="alert">{{ saveError }}</p>
              <button class="btn" type="button" @click="rereadDay">重新读取当天</button>
            </div>
            <footer class="pc-review-save">
              <span v-if="dirty" class="pc-review-muted">有未保存的修改</span><span v-else-if="message" class="success-text" role="status">{{ message }}</span>
              <button class="btn primary" type="submit" :disabled="busy">{{ busy ? '正在保存…' : '保存复盘' }}</button>
            </footer>
          </form>
        </section>
        <section class="pc-review-card" aria-labelledby="pc-review-history">
          <header class="pc-review-heading pc-review-history-head">
            <div><h2 id="pc-review-history">复盘记录</h2><span v-if="history">{{ history.totalElements }} 条</span></div>
            <div v-if="historyRangeValid" class="pc-review-pager" role="group" aria-label="复盘记录分页">
              <ScheduleSelect :model-value="String(size)" label="每页" :options="pageOptions" @update:model-value="setSize(Number($event))"/>
              <div v-if="history && history.totalPages>1" class="button-row">
                <span>第 {{ history.page + 1 }} / {{ history.totalPages }} 页</span>
                <button class="btn" type="button" :disabled="historyLoading || !history || history.page===0" @click="setPage(page-1)">上一页</button>
                <button class="btn" type="button" :disabled="historyLoading || !history || history.page+1>=history.totalPages" @click="setPage(page+1)">下一页</button>
              </div>
            </div>
          </header>
          <div class="pc-review-two" aria-label="历史日期范围" role="group">
            <ScheduleDatePicker :model-value="historyFrom" label="历史开始日期" :min="shiftDate(historyTo,-366)" :max="historyTo" required @update:model-value="setFilter('from',$event)"/>
            <ScheduleDatePicker :model-value="historyTo" label="历史结束日期" :min="historyFrom" :max="shiftDate(historyFrom,366)" required @update:model-value="setFilter('to',$event)"/>
          </div>
          <p v-if="historyLoading" class="pc-review-muted" role="status">正在读取复盘记录…</p>
          <div v-else-if="historyError" class="pc-review-state"><p class="error-text" role="alert">{{ historyError }}</p><button class="btn" type="button" @click="loadHistory">重新读取记录</button></div>
          <p v-else-if="!historyRangeValid" class="pc-review-muted">请选择有效的历史日期范围（最多 367 天）。</p>
          <p v-else-if="history && !history.content.length" class="pc-review-muted">所选范围没有已保存的复盘。</p>
          <ul v-else-if="history" class="pc-review-rows">
            <li v-for="item in history.content" :key="item.id">
              <button type="button" class="pc-review-row" :aria-current="item.date===reviewDate?'date':undefined" :disabled="busy" @click="selectHistory(item)">
                <time :datetime="item.date">{{ item.date }}</time><span class="pc-review-energy">{{ item.energy === null ? '未评分' : `精力 ${item.energy} / 5` }}</span>
                <span class="pc-review-excerpt">{{ item.completedSummary || '未填写完成记录' }}</span>
              </button>
            </li>
          </ul>
          <footer class="pc-review-export">
            <p v-if="exporting" class="pc-review-muted" role="status">正在准备导出…</p>
            <p v-else-if="exportMessage" class="pc-review-muted" role="status">{{ exportMessage }}</p>
            <p v-if="exportError" class="error-text" role="alert">{{ exportError }}</p>
            <details ref="exportOptions" class="pc-review-export-picker" @keydown.esc.stop="closeExport(true)"
              @focusout="exportFocusOut">
              <summary class="btn" :aria-disabled="exporting || !historyRangeValid" @click="(exporting || !historyRangeValid) && $event.preventDefault()">
                导出<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
              </summary>
              <div class="pc-review-export-options" role="group" aria-label="导出所选日期范围">
                <button class="btn" type="button" :disabled="exporting || !historyRangeValid" @click="chooseExport('CSV')">导出 CSV</button>
                <button class="btn" type="button" :disabled="exporting || !historyRangeValid" @click="chooseExport('MARKDOWN')">导出 Markdown</button>
              </div>
            </details>
          </footer>
        </section>
      </div>
    </template>
  </div>
  <div v-else class="page review-page">
    <header class="page-head"><div><p class="eyebrow">REVIEW / DAILY EVIDENCE</p><h1>每日复盘</h1><p>把完成结果、未完成原因和明日第一件事留下来，形成可回看的行动证据。</p></div></header>
    <p v-if="error" class="error-text">{{ error }}</p><p v-if="message" class="success-text">{{ message }}</p>
    <p v-if="!plans.length && !plansLoading && !plansError" class="empty">创建计划后，可以开始记录每日复盘。</p>
    <template v-if="activePlan">
      <section class="review-controls"><label>计划<select :value="planId" :disabled="busy" @change="selectPlan(($event.target as HTMLSelectElement).value)"><option v-for="plan in plans" :key="plan.id" :value="plan.id">{{ plan.name }}</option></select></label><label>复盘日期<input :value="reviewDate" :disabled="busy" type="date" @change="selectDate(($event.target as HTMLInputElement).value)" /></label></section>
      <div class="review-layout">
        <form class="review-form" @submit.prevent="save"><p class="eyebrow">{{ reviewDate }}</p><h2>记录当天</h2><label>完成了什么<textarea v-model="draft.completedSummary" rows="3" :disabled="busy||!dayReady" placeholder="记录已完成的任务或关键结果。" /></label><label>哪些未完成<textarea v-model="draft.unfinishedSummary" rows="3" :disabled="busy||!dayReady" placeholder="记录未完成事项及其状态。" /></label><label>阻塞因素<textarea v-model="draft.blockers" rows="3" :disabled="busy||!dayReady" placeholder="记录需要解决的阻塞或风险。" /></label><label>明日第一件事<input v-model="draft.firstTaskTomorrow" :disabled="busy||!dayReady" placeholder="填写一个明确、可开始的动作。" /></label><label>精力评分<select v-model="draft.energy" :disabled="busy||!dayReady"><option :value="null">未评分</option><option :value="1">1 / 5</option><option :value="2">2 / 5</option><option :value="3">3 / 5</option><option :value="4">4 / 5</option><option :value="5">5 / 5</option></select></label><label>补充备注<textarea v-model="draft.note" rows="3" :disabled="busy||!dayReady" /></label><button v-if="dayError" class="btn" type="button" @click="rereadDay">重新读取当天</button><button class="btn primary" :disabled="busy||!dayReady">{{ busy ? '正在保存…' : '保存复盘' }}</button></form>
        <section class="review-history"><header><p class="eyebrow">HISTORY / PAGINATED</p><h2>复盘记录</h2><div class="button-row"><button class="btn" :disabled="exporting||!historyRangeValid" @click="download('CSV')">导出 CSV</button><button class="btn" :disabled="exporting||!historyRangeValid" @click="download('MARKDOWN')">导出 Markdown</button></div></header><div class="history-filter"><label>开始<input :value="historyFrom" type="date" :max="historyTo" @change="setFilter('from',($event.target as HTMLInputElement).value)" /></label><label>结束<input :value="historyTo" type="date" :min="historyFrom" @change="setFilter('to',($event.target as HTMLInputElement).value)" /></label><label>每页<select :value="size" @change="setSize(Number(($event.target as HTMLSelectElement).value))"><option :value="10">10 项</option><option :value="20">20 项</option><option :value="50">50 项</option></select></label></div><button v-for="item in history?.content" :key="item.id" class="review-history-row" type="button" :class="{ active: item.date === reviewDate }" :disabled="busy" @click="selectHistory(item)"><strong>{{ item.date }}</strong><span>{{ item.completedSummary || '未填写完成记录' }}</span><small>精力 {{ item.energy ?? '—' }}/5</small></button><p v-if="history && !history.content.length" class="empty">所选范围没有已保存的复盘。</p><p v-else-if="!historyRangeValid" class="empty">请选择有效的历史日期范围（最多 367 天）。</p><button v-if="historyError" class="btn" type="button" @click="loadHistory">重新读取记录</button><footer v-if="history && history.totalPages>1" class="pagination-bar"><span>第 {{ history.page + 1 }} / {{ history.totalPages }} 页</span><div class="button-row"><button class="btn" :disabled="!history || history.page === 0" @click="setPage(page-1)">上一页</button><button class="btn" :disabled="!history || history.page >= history.totalPages - 1" @click="setPage(page+1)">下一页</button></div></footer></section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.pc-review .page-head{border:0;padding-block:12px 14px}
.pc-review :is(h1,h2){margin:0}
.pc-review h2{font-size:1.125rem}
.pc-review-card{min-width:0;padding:14px 16px;margin:0;background:var(--paper);border:1px solid var(--line);border-radius:9px}
.pc-review-controls,.pc-review-layout,.pc-review-two,.pc-review-tomorrow{display:grid;gap:12px;min-width:0}
.pc-review-controls{grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);margin-bottom:12px;padding-block:9px;max-width:none}
.pc-review-controls :deep(.schedule-select),.pc-review-controls :deep(.schedule-date-control),.pc-review-pager :deep(.schedule-select){display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:6px}
.pc-review-controls :deep(.calendar-label),.pc-review-controls :deep(.select-label),.pc-review-pager :deep(.select-label){margin:0;white-space:nowrap}
.pc-review :deep(.calendar-trigger),.pc-review :deep(.select-trigger),.pc-review .btn,.pc-review-tomorrow input{min-height:36px;padding-block:6px}
.pc-review :is(input,button):focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.pc-review-layout{grid-template-columns:minmax(0,1.22fr) minmax(0,1fr);align-items:stretch}
.pc-review-layout>.pc-review-card{display:flex;flex-direction:column}
.pc-review-two{grid-template-columns:repeat(2,minmax(0,1fr))}
.pc-review-tomorrow{grid-template-columns:minmax(0,1fr) auto;align-items:start}
.pc-review-tomorrow>label{display:grid;gap:6px;color:var(--muted);font-size:.8rem;font-weight:650}
.pc-review-tomorrow>label>input{width:100%;min-width:0;border:1px solid var(--line-strong);border-radius:7px}
.pc-review-rating{min-width:0;border:0;padding:0;margin:0}.pc-review-rating legend{padding:0;color:var(--muted);font-size:.8rem;font-weight:650}
.pc-review-stars{display:flex;gap:2px;margin-top:4px;width:fit-content}
.pc-review-stars label{display:grid;place-items:center;position:relative;width:29px;height:34px;color:#707b8d;border-radius:5px;cursor:pointer;transition:color 100ms ease-out}
.pc-review-stars label.lit{color:var(--blue)}
.pc-review-stars label:has(input:focus-visible){outline:2px solid var(--blue);outline-offset:1px}
.pc-review-stars label:has(input:disabled){cursor:default;opacity:.6}
.pc-review-stars input{position:absolute;width:100%;height:100%;inset:0;margin:0;opacity:0;cursor:inherit}
.pc-review-stars svg{width:21px;height:21px;fill:transparent;stroke:currentColor;stroke-width:1.5;pointer-events:none;transition:fill 100ms ease-out,transform 100ms ease-out}
.pc-review-stars .lit svg{fill:currentColor}
.pc-review-stars .previewed svg{transform:scale(1.12)}
@media(prefers-reduced-motion:reduce){.pc-review-stars label,.pc-review-stars svg{transition:none}.pc-review-stars .previewed svg{transform:none}}
@media(forced-colors:active){.pc-review-stars .lit{color:Highlight;forced-color-adjust:none}.pc-review-stars label:has(input:focus-visible){outline-color:CanvasText}}
.pc-review-rating-status{display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:.75rem;color:var(--muted)}
.pc-review-rating-status button{border:0;background:none;color:var(--blue);padding:2px 4px;cursor:pointer}
.pc-review-rating-status button[aria-disabled=true]{color:var(--muted);cursor:default}
.pc-review-heading,.pc-review-pager,.pc-review-pager .button-row,.pc-review-save,.pc-review-export,.pc-review-state{display:flex;gap:6px 10px;flex-wrap:wrap;align-items:center;justify-content:space-between}
.pc-review-heading{padding-bottom:10px}
.pc-review-history-head>div:first-child{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap}
.pc-review-heading :is(time,span),.pc-review-muted,.pc-review-pager span,.pc-review-energy{color:var(--muted);font-size:.875rem}
.pc-review-heading time,.pc-review-rows time,.pc-review-pager span{font-variant-numeric:tabular-nums}
.pc-review-form{display:flex;flex-direction:column;gap:12px;flex:1}
.pc-review-muted,.pc-review-state .error-text,.pc-review-save .success-text{margin:0}
.pc-review-card>p:not(:first-child),.pc-review-card>.pc-review-state{margin-top:12px}
.pc-review-save,.pc-review-export{border-top:1px solid var(--line);padding-top:10px;margin-top:auto}
.pc-review-save .primary{margin-inline-start:auto}
.pc-review-pager :deep(.schedule-select){min-width:92px}
.pc-review-pager .btn{padding-inline:8px}
.pc-review-export-picker{margin-inline-start:auto;position:relative}
.pc-review-export-picker summary{display:flex;align-items:center;gap:6px;cursor:pointer;list-style:none}
.pc-review-export-picker summary::-webkit-details-marker{display:none}
.pc-review-export-picker summary:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.pc-review-export-picker summary[aria-disabled=true]{opacity:.6;cursor:default}
.pc-review-export-options{position:absolute;z-index:2;inset-inline-end:0;bottom:calc(100% + 6px);display:grid;gap:4px;padding:5px;white-space:nowrap;background:var(--paper);border:1px solid var(--line-strong);border-radius:8px}
.pc-review-export p{margin:0}
.pc-review-layout>.pc-review-card:last-child{gap:10px}
.pc-review-history-head{padding-bottom:0}
.pc-review-rows{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
.pc-review-rows li{border-bottom:1px solid var(--line)}
.pc-review-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:baseline;gap:2px 10px;width:100%;padding:6px 10px;border:0;border-inline-start:3px solid transparent;background:var(--paper);text-align:left;color:var(--ink);cursor:pointer}
.pc-review-row[aria-current=date]{border-inline-start-color:var(--blue);font-weight:650}
.pc-review-row:is(:hover,[aria-current=date]){background:var(--blue-soft)}
.pc-review-row:focus-visible{position:relative;z-index:1}
.pc-review-energy{white-space:nowrap;text-align:right}
.pc-review-excerpt{grid-column:1/-1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.875rem}
.pc-review--star{
  --review-star-band:#f5edf8;--review-star-border:#d6c6e4;--review-star-ink:#513280;
  --review-star-accent:#533487;--review-star-hover:#9b4256;
}
.pc-review--star .page-head{
  margin-bottom:12px;padding:14px 16px;border:1px solid var(--review-star-border);
  border-inline-start:3px solid #bc465b;border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--review-star-band));
}
.pc-review--star :is(h1,h2,.pc-review-heading time){color:var(--review-star-ink)}
.pc-review--star .pc-review-card{border-color:var(--review-star-border);border-radius:10px}
.pc-review--star .pc-review-controls{background:var(--review-star-band)}
.pc-review--star .pc-review-tomorrow input{background:var(--paper);border-color:var(--review-star-border);color:var(--ink)}
.pc-review--star :is(.pc-review-save,.pc-review-export,.pc-review-rows,.pc-review-rows li){border-color:var(--review-star-border)}
.pc-review--star .pc-review-row:not(:disabled):hover{background:var(--review-star-band)}
.pc-review--star .pc-review-row[aria-current=date]{background:#eee4f6;border-inline-start-color:var(--review-star-accent);color:var(--review-star-ink)}
.pc-review--star .pc-review-row[aria-current=date]:not(:disabled):hover{background:#e9dcf4}
.pc-review--star .pc-review-export-options{border-color:var(--review-star-border);background:var(--paper)}
.pc-review--star .btn:not(.primary,:disabled,[aria-disabled=true]){color:var(--review-star-ink);border-color:var(--review-star-border)}
.pc-review--star .btn:not(.primary,:disabled,[aria-disabled=true]):hover,
.pc-review--star .pc-review-export-picker[open] summary:not([aria-disabled=true]){background:var(--review-star-band);border-color:var(--review-star-ink)}
.pc-review--star .btn.primary:not(:disabled){background:var(--review-star-accent);border-color:var(--review-star-accent);color:#fff}
.pc-review--star .btn.primary:not(:disabled):hover{background:#43276f;border-color:#43276f}
.pc-review--star :is(button,summary,.pc-review-tomorrow input):focus-visible{outline:2px solid #2557bd;outline-offset:2px}
.pc-review--star .pc-review-rating-status button:not([aria-disabled=true]){color:var(--review-star-ink)}
@media(forced-colors:none){
  .pc-review--star .pc-review-stars label{color:#756686}
  .pc-review--star .pc-review-stars label.lit{color:var(--review-star-accent)}
  .pc-review--star .pc-review-stars label:has(input:checked){background:#eee4f6;box-shadow:inset 0 0 0 1px #b8a1d1}
  .pc-review--star .pc-review-stars:has(.previewed) label.lit{color:var(--review-star-hover)}
  .pc-review--star .pc-review-stars label.previewed:not(:has(input:checked)){background:#faedf0}
  .pc-review--star .pc-review-stars label:has(input:focus-visible){outline-color:#2557bd}
}
@media(max-width:1010px){.pc-review-layout{grid-template-columns:minmax(0,1fr)}}
@media(max-width:560px){
  .pc-review-controls,.pc-review-two,.pc-review-tomorrow{grid-template-columns:minmax(0,1fr)}
  .pc-review-card{padding:12px}
}
</style>
