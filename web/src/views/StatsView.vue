<script setup lang="ts">
import {compactRouteDuration} from '@/routeProgress';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { api, apiMessage, currentQueueOwner, serverScope } from '@/api/client';
import {validPlanDate} from '@/pcPlanFields';
import {usesAndroidPilotLayout,usesWebPilotLayout,usesWorkspaceLayout} from '@/workspaceLayout';
import {provideStarboundFields} from '@/ui-foundation/starboundFields';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import PlanTagPill from '@/components/PlanTagPill.vue';
import type { DailyStat, PageResponse, Plan, Stats } from '@/types';

const plans = ref<Plan[]>([]);
const planId = ref('');
const from = ref('');
const to = ref('');
const page = ref(0);
const desktop=computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout('/stats'));
const starSurfaces=provideStarboundFields(() => usesWebPilotLayout('/stats') || usesAndroidPilotLayout('/stats'));
const compactSize=ref(7),legacySize=ref(14);
const size=computed({
  get:()=>desktop.value?compactSize.value:legacySize.value,
  set:(value:number)=>{if(desktop.value)compactSize.value=value;else legacySize.value=value;},
});
const summary = ref<Stats | null>(null);
const ledger = ref<PageResponse<DailyStat> | null>(null);
const plansError=ref(''),summaryError=ref(''),ledgerError=ref('');
const plansLoading=ref(true),summaryLoading=ref(false),ledgerLoading=ref(false);
const error=computed(()=>plansError.value||summaryError.value||ledgerError.value);
const loading=computed(()=>plansLoading.value||summaryLoading.value||ledgerLoading.value);
const sizes=[{value:'5',label:'5 天'},{value:'7',label:'7 天'},{value:'14',label:'14 天'}];
const planOptions=computed(()=>plans.value.map(({id,name})=>({value:id,label:name})));
const owner=currentQueueOwner(),scope=serverScope();
let mounted=true,plansRun=0,summaryRun=0,ledgerRun=0;
const inContext=()=>mounted&&owner===currentQueueOwner()&&scope===serverScope();

function duration(seconds: number) { const h = Math.floor(seconds / 3600); const m = Math.floor(seconds % 3600 / 60); return `${h} 小时 ${m} 分`; }
function percent(actual: number, planned: number) { return planned ? Math.round(actual / (planned * 60) * 100) : 0; }
const activePlan = computed(() => plans.value.find(plan => plan.id === planId.value) ?? null);
const validRange=computed(()=>validPlanDate(from.value,desktop.value?activePlan.value?.startDate:undefined)&&
  validPlanDate(to.value,from.value,desktop.value?activePlan.value?.endDate:undefined));
const query=()=>activePlan.value&&validRange.value?{id:activePlan.value.id,from:from.value,to:to.value}:null;
const completion=computed(()=>summary.value?.taskCount?Math.round(summary.value.completedCount/summary.value.taskCount*100):0);
const comparable=(seconds:number)=>summary.value?100*seconds/Math.max(1,summary.value.actualSeconds,summary.value.plannedMinutes*60):0;

async function loadPlans() {
  const run=++plansRun;plansLoading.value=true;plansError.value='';
  try{
    const {data}=await api.get<Plan[]>('/plans');
    if(!inContext()||run!==plansRun)return;
    plans.value=data;
    if(!data.some(item=>item.id===planId.value))planId.value=data[0]?.id??'';
  }catch(exception){if(inContext()&&run===plansRun)plansError.value=apiMessage(exception);}
  finally{if(inContext()&&run===plansRun)plansLoading.value=false;}
}
async function loadSummary(){
  const run=++summaryRun,range=query();summary.value=null;summaryError.value='';summaryLoading.value=!!range;
  if(!range)return;
  try{
    const {data}=await api.get<Stats>(`/plans/${range.id}/stats`,{params:{from:range.from,to:range.to}});
    if(inContext()&&run===summaryRun)summary.value=data;
  }catch(exception){if(inContext()&&run===summaryRun)summaryError.value=apiMessage(exception);}
  finally{if(inContext()&&run===summaryRun)summaryLoading.value=false;}
}
async function loadLedger(){
  const run=++ledgerRun,range=query(),requestedPage=page.value,requestedSize=size.value;
  ledger.value=null;ledgerError.value='';ledgerLoading.value=!!range;
  if(!range)return;
  try{
    const {data}=await api.get<PageResponse<DailyStat>>(`/plans/${range.id}/stats/daily`,{params:{from:range.from,to:range.to,page:requestedPage,size:requestedSize}});
    if(inContext()&&run===ledgerRun)ledger.value=data;
  }catch(exception){if(inContext()&&run===ledgerRun)ledgerError.value=apiMessage(exception);}
  finally{if(inContext()&&run===ledgerRun)ledgerLoading.value=false;}
}
function changePlan() {
  const plan = activePlan.value;
  from.value = plan?.startDate??''; to.value = plan?.endDate??''; page.value = 0;
}
function setPage(next: number) { if (ledgerLoading.value||!ledger.value || next < 0 || next >= ledger.value.totalPages) return; page.value = next; }
watch(planId,changePlan,{flush:'sync'});
watch([planId,from,to],()=>{page.value=0;void loadSummary();});
watch(size,()=>{page.value=0;});
watch([planId,from,to,page,size],()=>void loadLedger(),{flush:'post'});
onMounted(loadPlans);
onUnmounted(()=>{mounted=false;});
</script>

<template>
  <div v-if="desktop" class="page stats-page pc-stats" :class="{'pc-stats--star':starSurfaces}">
    <header class="page-head"><div><h1>统计</h1><p>比较计划用时、实际记录和任务完成情况。</p></div></header>
    <p v-if="plansLoading" role="status">正在读取计划…</p>
    <div v-else-if="plansError"><p class="error-text" role="alert">{{plansError}}</p><button class="btn" type="button" @click="loadPlans">重新读取计划</button></div>
    <p v-else-if="!activePlan" class="pc-stats-card">创建周期计划后，就能在这里查看统计。</p>
    <template v-else>
      <section class="pc-stats-card pc-stats-filters" aria-label="统计筛选">
        <ScheduleSelect v-model="planId" label="计划" :options="planOptions"/>
        <ScheduleDatePicker v-model="from" label="开始日期" :min="activePlan.startDate" :max="to" required/>
        <ScheduleDatePicker v-model="to" label="结束日期" :min="from" :max="activePlan.endDate" required/>
      </section>
      <p v-if="!validRange" role="alert" class="error-text">请选择计划范围内有效的开始和结束日期。</p>
      <template v-else>
        <section class="pc-stats-card" aria-labelledby="pc-stats-summary">
          <h2 id="pc-stats-summary">投入与完成</h2>
          <p v-if="summaryLoading" role="status">正在读取统计…</p>
          <div v-else-if="summaryError"><p role="alert" class="error-text">{{summaryError}}</p><button class="btn" type="button" @click="loadSummary">重新读取统计</button></div>
          <template v-else-if="summary">
            <p v-if="!summary.taskCount" class="pc-stats-muted">所选日期没有任务。</p>
            <div class="pc-stats-overview">
              <div class="pc-duration-comparison" aria-label="计划与实际时长对比">
                <div><span>实际投入</span><strong>{{compactRouteDuration(summary.actualSeconds)}}</strong><div class="pc-stats-bar" aria-hidden="true"><i :style="{width:comparable(summary.actualSeconds)+'%'}"/></div></div>
                <div><span>计划时长</span><strong>{{compactRouteDuration(summary.plannedMinutes*60)}}</strong><div class="pc-stats-bar pc-stats-planned" aria-hidden="true"><i :style="{width:comparable(summary.plannedMinutes*60)+'%'}"/></div></div>
              </div>
              <div class="pc-completion"><span>完成率</span><strong>{{completion}}%</strong><span class="pc-completion-count">已完成 {{summary.completedCount}} / {{summary.taskCount}} 项</span></div>
            </div>
          </template>
        </section>
        <section v-if="summary" class="pc-stats-card" aria-labelledby="pc-stats-tags">
          <header class="pc-stats-title"><h2 id="pc-stats-tags">标签投入</h2><span>{{summary.tags.length}} 个</span></header>
          <ul v-if="summary.tags.length" class="pc-tag-stats">
            <li v-for="tag in summary.tags" :key="tag.tagId">
              <PlanTagPill :name="tag.tagName" :color="tag.color"/><span>完成 {{tag.completedCount}} / {{tag.taskCount}}</span>
              <span class="pc-tag-planned">计划 {{tag.plannedMinutes}} 分</span>
              <strong class="pc-tag-actual">实际 {{Math.floor(tag.actualSeconds/60)}} 分</strong>
            </li>
          </ul>
          <p v-else class="pc-stats-muted">所选日期没有标签投入。</p>
        </section>
        <section class="pc-stats-card" aria-labelledby="pc-stats-ledger">
          <header class="pc-stats-title pc-ledger-head">
            <div class="pc-ledger-title"><h2 id="pc-stats-ledger">逐日明细</h2><span v-if="ledger">{{ledger.totalElements}} 天</span></div>
            <div class="pc-ledger-pager" role="group" aria-label="逐日分页">
              <ScheduleSelect :model-value="String(size)" label="每页天数" :options="sizes" @update:model-value="size=Number($event)"/>
              <div v-if="ledger&&ledger.totalPages>1" class="button-row">
                <span aria-live="polite">第 {{ledger.page+1}} / {{ledger.totalPages}} 页</span>
                <button class="btn" type="button" :disabled="!ledger||ledger.page===0" @click="setPage(page-1)">上一页</button>
                <button class="btn" type="button" :disabled="!ledger||ledger.page+1>=ledger.totalPages" @click="setPage(page+1)">下一页</button>
              </div>
            </div>
          </header>
          <p v-if="ledgerLoading" role="status">正在读取逐日明细…</p>
          <div v-else-if="ledgerError"><p role="alert" class="error-text">{{ledgerError}}</p><button class="btn" type="button" @click="loadLedger">重新读取逐日明细</button></div>
          <template v-else-if="ledger">
            <table v-if="ledger.content.length" class="pc-daily-stats">
              <thead><tr><th scope="col">日期</th><th scope="col">已完成 / 任务</th><th scope="col">计划</th><th scope="col">实际</th><th scope="col">其他状态</th></tr></thead>
              <tbody><tr v-for="row in ledger.content" :key="row.date">
                <th scope="row"><time :datetime="row.date">{{row.date}}</time></th>
                <td><span class="pc-cell-label" aria-hidden="true">已完成 / 任务</span>{{row.completedCount}} / {{row.taskCount}}</td>
                <td><span class="pc-cell-label" aria-hidden="true">计划</span>{{row.plannedMinutes}} 分</td>
                <td><span class="pc-cell-label" aria-hidden="true">实际</span>{{compactRouteDuration(row.actualSeconds)}}</td>
                <td class="pc-daily-states"><span>部分 {{row.partialCount}}</span> · <span>跳过 {{row.skippedCount}}</span> · <span>延期 {{row.deferredCount}}</span></td>
              </tr></tbody>
            </table>
            <p v-else class="pc-stats-muted">所选日期没有逐日明细。</p>
          </template>
        </section>
      </template>
    </template>
  </div>
  <div v-else class="page stats-page">
    <header class="page-head"><div><p class="eyebrow">STATS / EVIDENCE</p><h1>计划与实际</h1><p>以任务状态、计划时长与服务器计时流水核对真实投入。</p></div><span v-if="summary" class="stats-range">{{ summary.from }} — {{ summary.to }}</span></header>
    <p v-if="error" class="error-text">{{ error }}</p>
    <section v-if="plans.length" class="stats-filter-bar">
      <label>计划<select v-model="planId"><option v-for="plan in plans" :key="plan.id" :value="plan.id">{{ plan.name }}</option></select></label>
      <label>开始<input v-model="from" type="date" :min="activePlan?.startDate" :max="to" /></label>
      <label>结束<input v-model="to" type="date" :min="from" :max="activePlan?.endDate" /></label>
      <label>每页<select v-model.number="size"><option :value="7">7 天</option><option :value="14">14 天</option><option :value="28">28 天</option></select></label>
    </section>
    <p v-else-if="!loading" class="empty">创建计划后，统计会按服务器数据自动生成。</p>
    <template v-if="summary">
      <section class="metric-grid stats-metric-grid">
        <article class="metric metric--primary"><span>实际投入</span><strong>{{ duration(summary.actualSeconds) }}</strong><small>{{ summary.taskCount }} 项任务</small></article>
        <article class="metric"><span>核心完成</span><strong>{{ summary.completedCount }}/{{ summary.taskCount }}</strong><small>完成率 {{ summary.taskCount ? Math.round(summary.completedCount / summary.taskCount * 100) : 0 }}%</small></article>
        <article class="metric"><span>计划时长</span><strong>{{ summary.plannedMinutes }} 分</strong><small>实际 / 计划 {{ percent(summary.actualSeconds, summary.plannedMinutes) }}%</small></article>
      </section>
      <section class="stats-panel">
        <header class="section-title"><div><p class="eyebrow">TIME BY TAG</p><h2>标签投入</h2></div><span>{{ summary.tags.length }}</span></header>
        <div v-if="summary.tags.length" class="tag-ledger">
          <article v-for="tag in summary.tags" :key="tag.tagId" class="tag-ledger-row"><i :style="{ background: tag.color ?? '#667085' }" /><strong>{{ tag.tagName }}</strong><span>{{ tag.completedCount }}/{{ tag.taskCount }} 完成</span><span>计划 {{ tag.plannedMinutes }} 分</span><b>{{ duration(tag.actualSeconds) }}</b></article>
        </div>
        <p v-else class="empty">所选范围没有任务数据。</p>
      </section>
      <section class="stats-panel daily-panel">
        <header class="section-title"><div><p class="eyebrow">DAILY LEDGER / PAGINATED</p><h2>逐日计划与实际</h2></div><span>{{ ledger?.totalElements ?? 0 }} 天</span></header>
        <div class="table-scroll"><table><thead><tr><th>日期</th><th>任务</th><th>完成</th><th>计划</th><th>实际</th><th>状态</th></tr></thead><tbody><tr v-for="row in ledger?.content" :key="row.date"><td>{{ row.date }}</td><td>{{ row.taskCount }}</td><td>{{ row.completedCount }}</td><td>{{ row.plannedMinutes }} 分</td><td>{{ duration(row.actualSeconds) }}</td><td>{{ row.partialCount }} 部分 / {{ row.skippedCount }} 跳过 / {{ row.deferredCount }} 延期</td></tr></tbody></table></div>
        <footer v-if="ledger&&ledger.totalPages>1" class="pagination-bar"><span>第 {{ ledger.page + 1 }} / {{ ledger.totalPages }} 页</span><div class="button-row"><button class="btn" :disabled="!ledger || ledger.page === 0" @click="setPage((ledger?.page ?? 0) - 1)">上一页</button><button class="btn" :disabled="!ledger || ledger.page >= ledger.totalPages - 1" @click="setPage((ledger?.page ?? 0) + 1)">下一页</button></div></footer>
      </section>
    </template>
  </div>
</template>
<style scoped>
.pc-stats .page-head{border:0;padding-block:12px 14px}.pc-stats :is(h1,h2){margin:0}.pc-stats h2{font-size:1.125rem}
.pc-stats-card{min-width:0;margin:0 0 12px;padding:13px 16px;background:var(--paper);border:1px solid var(--line);border-radius:9px}
.pc-stats-filters{display:grid;grid-template-columns:minmax(0,1.25fr) repeat(2,minmax(0,1fr));align-items:center;gap:10px;padding-block:8px}
.pc-stats-filters :deep(.schedule-select),.pc-stats-filters :deep(.schedule-date-control),.pc-ledger-pager :deep(.schedule-select){
 display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:6px
}
.pc-stats-filters :deep(.select-label),.pc-stats-filters :deep(.calendar-label),.pc-ledger-pager :deep(.select-label){margin:0;white-space:nowrap}
.pc-stats-filters :deep(.select-trigger),.pc-stats-filters :deep(.calendar-trigger),.pc-ledger-pager :deep(.select-trigger),.pc-ledger-pager .btn{min-height:36px;padding-block:5px}
@media(max-width:700px) {
 .pc-stats-filters :deep(.select-trigger),.pc-stats-filters :deep(.calendar-trigger),.pc-ledger-pager :deep(.select-trigger),.pc-ledger-pager .btn{min-height:44px}
}
.pc-stats-title{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.pc-stats-title span,.pc-stats-muted{color:var(--muted)}.pc-stats-muted{margin:8px 0 0}
.pc-stats-card:has(.pc-stats-overview){padding-block:10px}
.pc-stats-overview{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,1fr);gap:14px;margin-top:6px;font-variant-numeric:tabular-nums}
.pc-duration-comparison{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:center;gap:6px 13px}
.pc-duration-comparison>div{display:grid;grid-template-columns:1fr auto;align-items:baseline;gap:4px 8px}
.pc-duration-comparison strong,.pc-completion strong{color:var(--blue);white-space:nowrap}
.pc-duration-comparison strong{font-size:1.175rem}
.pc-stats-bar{grid-column:1/-1;height:5px;background:var(--blue-soft);border-radius:2px}
.pc-stats-bar i{display:block;height:100%;background:var(--blue);border-radius:inherit}
.pc-stats-planned i{background:var(--line-strong)}
.pc-completion{min-width:0;padding-inline-start:12px;border-inline-start:1px solid var(--line);display:flex;gap:2px 8px;flex-wrap:wrap;align-items:baseline;align-content:center}
.pc-completion strong{font-size:1.4rem}
.pc-completion-count{flex:0 0 100%;color:var(--muted);font-size:.85rem}
.pc-tag-stats{padding:0;margin:8px 0 0;list-style:none}
.pc-tag-stats li{display:grid;grid-template-columns:minmax(0,2fr) repeat(3,minmax(0,1fr));align-items:center;gap:5px 18px;padding:7px 0;border-top:1px solid var(--line);overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.pc-tag-stats li>span:not(:first-child){color:var(--muted);font-size:.875rem}.pc-tag-actual{justify-self:end;text-align:right;color:var(--ink);font-size:.875rem}
.pc-daily-stats{width:100%;border-collapse:collapse;margin-top:8px;font-variant-numeric:tabular-nums}
.pc-daily-stats :is(td,th){padding:7px 6px;text-align:left;border-top:1px solid var(--line);overflow-wrap:anywhere}
.pc-daily-stats thead th{color:var(--muted);font-size:.8125rem}.pc-daily-stats td:last-child{font-size:.8125rem;color:var(--muted)}
.pc-daily-stats time,.pc-daily-states span{white-space:nowrap}.pc-cell-label{display:none}
.pc-ledger-title,.pc-ledger-pager,.pc-ledger-pager .button-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px 9px}
.pc-ledger-pager .schedule-select{min-width:124px}
.pc-ledger-pager>.button-row{font-size:.875rem}
.pc-stats--star{
  --stats-star-band:#f5edf8;--stats-star-border:#d6c6e4;--stats-star-ink:#513280;
  --stats-star-actual:#654096;--stats-star-planned:#995363;--stats-star-track:#e9dff1;
}
.pc-stats--star .page-head{
  margin-bottom:12px;padding:14px 16px;border:1px solid var(--stats-star-border);
  border-inline-start:3px solid #bc465b;border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--stats-star-band));
}
.pc-stats--star :is(h1,h2,.pc-completion strong,.pc-tag-actual){color:var(--stats-star-ink)}
.pc-stats--star .pc-stats-card{border-color:var(--stats-star-border);border-radius:10px}
.pc-stats--star .pc-stats-filters,.pc-stats--star .pc-daily-stats thead{background:var(--stats-star-band)}
.pc-stats--star .pc-completion{border-color:var(--stats-star-border)}
.pc-stats--star .pc-stats-bar{height:6px;background:var(--stats-star-track);border-radius:4px}
.pc-stats--star :is(.pc-duration-comparison strong,.pc-daily-stats tbody td:nth-child(4)){color:var(--stats-star-actual)}
.pc-stats--star .pc-stats-bar i{background:var(--stats-star-actual)}
.pc-stats--star .pc-duration-comparison>div:has(.pc-stats-planned) strong{color:var(--stats-star-planned)}
.pc-stats--star .pc-stats-bar.pc-stats-planned i{background:var(--stats-star-planned)}
.pc-stats--star .btn:not(:disabled){color:var(--stats-star-ink);border-color:var(--stats-star-border);background:var(--paper)}
.pc-stats--star .btn:hover:not(:disabled){background:var(--stats-star-band);border-color:var(--stats-star-ink)}
.pc-stats--star .btn:focus-visible{outline:2px solid #2557bd;outline-offset:2px}
@media(max-width:760px){
 .pc-stats-filters{grid-template-columns:repeat(2,minmax(0,1fr))}
 .pc-stats-filters>*:first-child{grid-column:1/-1}
 .pc-tag-stats li{grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 12px}
 .pc-tag-stats li>span:nth-child(2){justify-self:end;text-align:right}
 .pc-duration-comparison{grid-template-columns:minmax(0,1fr)}
 .pc-daily-stats thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
 .pc-daily-stats tr{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));padding:6px 0;border-top:1px solid var(--line)}
 .pc-daily-stats :is(td,th){border:0;padding:3px 4px}.pc-daily-stats tbody th,.pc-daily-states{grid-column:1/-1}
 .pc-cell-label{display:block;font-size:.7rem;color:var(--muted)}
}
@media(max-width:470px){
 .pc-stats-filters :deep(.schedule-select),.pc-stats-filters :deep(.schedule-date-control){grid-template-columns:minmax(0,1fr);gap:3px}
}
@media(max-width:390px){.pc-stats-overview{grid-template-columns:minmax(0,1fr)}.pc-completion{padding:8px 0 0;border-inline-start:0;border-top:1px solid var(--line)}}
</style>
