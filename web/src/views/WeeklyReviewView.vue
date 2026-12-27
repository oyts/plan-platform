<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router';
import { api, apiMessage, currentQueueOwner, serverScope } from '@/api/client';
import { cacheResponse } from '@/offlineCache';
import { requiresConnection } from '@/connectionState';
import { localDate, shiftDate } from '@/todos';
import { mondayOf, recordedTime, type WeeklyReview, type WeekSummary } from '@/dailyExperience';
import type { PageResponse } from '@/types';
import {readPrivateDraft,writePrivateDraft,deletePrivateDraft} from '@/privateDrafts';
import {parseWeeklyDraft,weeklyReviewSelection,type WeeklyLocalDraft} from '@/weeklyDraft';
import {usesAndroidPilotLayout,usesWebPilotLayout,usesWorkspaceLayout} from '@/workspaceLayout';
import {provideStarboundFields} from '@/ui-foundation/starboundFields';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import PlanGrowText from '@/components/PlanGrowText.vue';
const owner=currentQueueOwner()??'',scope=serverScope();let active=true;const inContext=()=>active&&owner===currentQueueOwner()&&scope===serverScope();
const route=useRoute(),router=useRouter();
const desk=computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout('/weekly-review'));
const starSurfaces=provideStarboundFields(() => usesAndroidPilotLayout('/weekly-review') || usesWebPilotLayout('/weekly-review'));
const selected=ref(weeklyReviewSelection(route.query.date,localDate())), start=ref(mondayOf(selected.value));
const summary=ref<WeekSummary|null>(null), current=ref<WeeklyReview|null>(null), history=ref<PageResponse<WeeklyReview>|null>(null), historyPage=ref(0);
const loading=ref(false), saving=ref(false), error=ref(''), notice=ref('');
const summaryError=ref(''), historyError=ref(''), historyLoading=ref(false);
const historyMonth=ref<{first:number;rows:WeeklyReview[];older:boolean}|null>(null);
const monthPages=new Map<number,PageResponse<WeeklyReview>>();
const historyMonthLabel=computed(()=>{
  const date=historyMonth.value?.rows[0]?.weekStart;
  return date?`${date.slice(0,4)} 年 ${Number(date.slice(5,7))} 月`:'';
});
let retryMonth={index:0,direction:1};
const draft=reactive({wins:'',blockers:'',nextFocus:''}); const baseline=ref(JSON.stringify(draft));
const localDraft=ref<WeeklyLocalDraft|null>(null),localSaving=ref(false),baseVersion=ref<number|null>(null),storageError=ref('');
const localClean=ref('');const needsReview=computed(()=>!!current.value&&baseVersion.value!==current.value.version);
const dirty=computed(()=>JSON.stringify(draft)!==baseline.value);
const weekBusy=computed(()=>loading.value||saving.value||localSaving.value);
const canEdit=computed(()=>!!(summary.value||current.value||localDraft.value));
let requestNumber=0, historyRequest=0;
function clean() { baseline.value=JSON.stringify(draft); }
async function load() {
  const request=++requestNumber;loading.value=true;error.value='';summaryError.value='';notice.value='';
  try {
    const week=start.value;let saved:WeeklyLocalDraft|null=null;storageError.value='';
    try{saved=parseWeeklyDraft(await readPrivateDraft(scope,owner,'weekly:'+week),week);}catch(e){storageError.value=apiMessage(e);}
    const [metrics,review]=await Promise.allSettled([api.get<WeekSummary>('/weekly/summary',{params:{start:week}}),api.get<WeeklyReview>(`/weekly/reviews/${week}`)]);
    if(request!==requestNumber||!inContext())return;
    if(metrics.status==='fulfilled')summary.value=metrics.value.data;
    else if(desk.value){summary.value=null;summaryError.value=apiMessage(metrics.reason);}
    if(review.status==='fulfilled'){current.value=review.value.data;Object.assign(draft,{wins:current.value.wins,blockers:current.value.blockers,nextFocus:current.value.nextFocus});clean();baseVersion.value=current.value.version;}
    // A failed refresh must not erase input or retarget its original version.
    localDraft.value=saved;localClean.value=saved?JSON.stringify(saved.content):'';
    if(saved){baseVersion.value=saved.baseVersion;Object.assign(draft,saved.content);notice.value='本机草稿已恢复，尚未提交到云端。';}
    if(review.status==='rejected')error.value=apiMessage(review.reason);else if(metrics.status==='rejected'&&!desk.value)error.value=apiMessage(metrics.reason);
  }catch(e){if(request===requestNumber)error.value=apiMessage(e);}finally{if(request===requestNumber)loading.value=false;}
}
async function loadHistory(){
  if(desk.value){historyRequest++;historyLoading.value=false;monthPages.clear();await loadMonth(0,1);return;}
  const request=++historyRequest;historyLoading.value=true;historyError.value='';
  try{const result=(await api.get<PageResponse<WeeklyReview>>('/weekly/reviews',{params:{page:historyPage.value,size:10}})).data;if(request===historyRequest&&inContext())history.value=result;}
  catch(e){if(request===historyRequest&&inContext()){if(desk.value)historyError.value=apiMessage(e);else error.value=apiMessage(e);}}
  finally{if(request===historyRequest)historyLoading.value=false;}
}
// The existing newest-first batches are also the offline cache keys. Only read
// the current month and one boundary row, never every intervening calendar month.
async function loadMonth(index:number,direction:number){
  if(historyLoading.value)return;
  const request=++historyRequest;historyLoading.value=true;historyError.value='';retryMonth={index,direction};
  let total:number|undefined, inconsistent=false;
  const assertCurrent=()=>request===historyRequest&&inContext()&&desk.value;
  async function at(position:number){
    if(position<0||total!==undefined&&position>=total)return undefined;
    const batch=Math.floor(position/10);
    let data=monthPages.get(batch);
    if(!data)data=(await api.get<PageResponse<WeeklyReview>>('/weekly/reviews',{params:{page:batch,size:10}})).data;
    if(!assertCurrent())return undefined;
    if(total!==undefined&&data.totalElements!==total||data.page!==batch){inconsistent=true;throw new Error('历史记录有变化，请重新读取。');}
    total=data.totalElements;
    monthPages.delete(batch);monthPages.set(batch,data);
    if(monthPages.size>4)monthPages.delete(monthPages.keys().next().value!);
    const row=data.content[position%10];
    if(position<total&&!row){inconsistent=true;throw new Error('历史记录有变化，请重新读取。');}
    return row;
  }
  try{
    const anchor=await at(index);
    if(!assertCurrent())return;
    const rows:WeeklyReview[]=[];let first=index, position=index, previous:WeeklyReview|undefined;
    const month=anchor?.weekStart.slice(0,7);
    let next=anchor;
    while(next&&next.weekStart.slice(0,7)===month){
      if(rows.length>=5||previous&&(direction===1?next.weekStart>=previous.weekStart:next.weekStart<=previous.weekStart)){inconsistent=true;throw new Error('历史记录有变化，请重新读取。');}
      rows.push(next);first=Math.min(first,position);previous=next;position+=direction;next=await at(position);
    }
    if(assertCurrent())historyMonth.value={first,rows:direction===1?rows:rows.reverse(),older:first+rows.length<(total??0)};
  }catch(e){if(assertCurrent()){
    historyError.value=apiMessage(e);
    if(inconsistent){monthPages.clear();retryMonth={index:0,direction:1};}
  }}finally{if(request===historyRequest)historyLoading.value=false;}
}
function moveMonth(direction:number){
  const month=historyMonth.value;if(!month)return;
  if(direction===1&&month.older)void loadMonth(month.first+month.rows.length,1);
  else if(direction===-1&&month.first>0)void loadMonth(month.first-1,-1);
}
function mayLeave(){return !currentQueueOwner() || !saving.value&&!localSaving.value && (!dirty.value||JSON.stringify(draft)===localClean.value || confirm('周复盘还有未保存到本机或云端的修改。确定离开吗？'));}
async function choose(value=selected.value){try{const week=mondayOf(value);if(route.query.date!==week){await router.replace({path:'/weekly-review',query:{...route.query,date:week}});if(route.query.date!==week)selected.value=start.value;return;}if(!mayLeave()){selected.value=start.value;return;}start.value=week;selected.value=week;current.value=null;summary.value=null;baseVersion.value=null;localDraft.value=null;localClean.value='';Object.assign(draft,{wins:'',blockers:'',nextFocus:''});clean();await load();}catch(e){error.value=apiMessage(e);}}
async function moveWeek(delta:number){await choose(shiftDate(start.value,delta*7));}
async function save(){
  if(!current.value||saving.value||needsReview.value||storageError.value)return;
  if(!inContext())return;const path=`/weekly/reviews/${start.value}`;
  saving.value=true;error.value='';notice.value='';
  try{
    const value=(await api.put<WeeklyReview>(path,{...draft,version:baseVersion.value})).data;
    if(!inContext())return;
    if(owner)await cacheResponse(scope,owner,path,undefined,value);
    current.value=value;
    baseVersion.value=value.version;
    Object.assign(draft,{wins:current.value.wins,blockers:current.value.blockers,nextFocus:current.value.nextFocus});clean();
    notice.value='本周复盘已保存，其他设备联网后可读取。';try{await deletePrivateDraft(scope,owner,'weekly:'+start.value);localDraft.value=null;localClean.value='';}catch{notice.value+='本机旧草稿暂未移除，请勿将其误认为新的云端版本。';}await loadHistory();
  }catch(e){error.value=apiMessage(e);}finally{saving.value=false;}
}
async function reread(){if(mayLeave())await load();}
async function saveLocal(){if(localSaving.value||saving.value||storageError.value||!inContext())return;localSaving.value=true;error.value='';try{const value:WeeklyLocalDraft={schemaVersion:1,weekStart:start.value,savedAt:new Date().toISOString(),baseVersion:baseVersion.value,content:{...draft}};await writePrivateDraft(scope,owner,'weekly:'+start.value,value);if(inContext()){localDraft.value=value;localClean.value=JSON.stringify(value.content);notice.value='已存本机，关闭重开可恢复；尚未提交云端。';}}catch(e){error.value=apiMessage(e);}finally{localSaving.value=false;}}
function adoptLatest(){if(!current.value||!confirm('已比较下方云端内容与当前草稿？确认仅使用最新版本号，草稿文字不会自动合并，保存仍需你再次点击。'))return;baseVersion.value=current.value.version;notice.value='已选择按最新版本保存当前草稿；请再次核对后点击保存。';}
async function historyMove(delta:number){historyPage.value+=delta;await loadHistory();}
function beforeUnload(event:BeforeUnloadEvent){if((dirty.value&&JSON.stringify(draft)!==localClean.value)||saving.value||localSaving.value){event.preventDefault();event.returnValue='';}}
onBeforeRouteLeave(mayLeave);
onBeforeRouteUpdate(mayLeave);
watch(desk,()=>{historyRequest++;historyLoading.value=false;void loadHistory();});
onMounted(()=>{void load();void loadHistory();window.addEventListener('beforeunload',beforeUnload);});
onUnmounted(()=>{active=false;requestNumber++;historyRequest++;window.removeEventListener('beforeunload',beforeUnload);});
</script>
<template><div class="page weekly-review" :class="{'pc-weekly':desk,'pc-weekly--star':starSurfaces}">
  <header class="page-head"><div><h1>周复盘</h1><p>{{desk?'回顾这一周，写下接下来想做的事。':'回顾三种模式的推进，把下周重点写清楚。不会自动改期、生成任务或调用 AI。'}}</p></div><router-link class="btn" to="/overview">今日与提醒</router-link></header>
  <section v-if="desk" class="weekly-controls" aria-label="选择复盘周">
    <div class="weekly-range"><span>正在查看</span><h2>{{start}} 至 {{shiftDate(start,6)}}</h2></div>
    <div class="weekly-picker"><ScheduleDatePicker v-model="selected" label="选择一周中的任意日期" :disabled="weekBusy" required/><button class="btn" type="button" :disabled="weekBusy" @click="choose()">查看这一周</button></div>
    <div class="weekly-navigation"><button class="btn" type="button" :disabled="weekBusy" @click="moveWeek(-1)">前一周</button><button class="btn" type="button" :disabled="weekBusy||start===mondayOf(localDate())" @click="choose(localDate())">回本周</button><button class="btn" type="button" :disabled="weekBusy" @click="moveWeek(1)">后一周</button></div>
  </section>
  <section v-else class="weekly-controls" aria-label="选择复盘周"><label>选择一周中的任意日期<input v-model="selected" type="date" required/></label><button class="btn" :disabled="loading||saving" @click="choose()">查看这一周</button><button class="btn" :disabled="loading||saving" @click="moveWeek(-1)">前一周</button><button class="btn" :disabled="loading||saving" @click="moveWeek(1)">后一周</button></section>
  <p v-if="error" class="error-text" role="alert">{{error}}</p><p v-if="notice" class="success-text" role="status">{{notice}}</p>
  <p v-if="storageError" class="error-text" role="alert">{{storageError}}</p>
  <p v-if="localDraft" class="helper-text">本机草稿保存于 {{new Date(localDraft.savedAt).toLocaleString('zh-CN')}}{{desk?'，尚未同步。':'，仅当前设备、服务器和账号可读取；不等于已跨端同步。'}}</p>
  <p v-if="requiresConnection()" class="helper-text">{{desk?'你可以保存草稿到本机，联网后再保存到云端。':'正在查看已加载的离线快照；周复盘保存需要联网，当前输入不会加入任务同步队列。'}}</p>
  <p v-if="loading" role="status">正在读取周复盘…</p>
  <section v-else-if="desk&&summaryError" class="weekly-summary" aria-label="本周概况"><h2>这一周的进度</h2><p class="error-text" role="alert">{{summaryError}}</p></section>
  <section v-else-if="summary" class="weekly-summary" aria-label="本周概况"><h2>{{desk?'这一周的进度':`${summary.start} 至 ${summary.end}`}}</h2><p v-if="!desk">以北京时间周一至周日为一周。统计按当前云端记录计算，不是冻结的历史快照。</p><div class="weekly-metrics"><article><span>{{desk?'周期计划完成':'周期计划本周完成'}}</span><strong>{{summary.planCompleted}}</strong><small>本周安排 {{summary.planScheduled}} 项</small></article><article><span>{{desk?'今日待办完成':'今日待办本周完成'}}</span><strong>{{summary.todoCompleted}}</strong><small>本周安排 {{summary.todoScheduled}} 项</small></article><article><span>{{desk?'目标路线推进':'目标路线本周完成'}}</span><strong>{{summary.routeCompleted}}</strong><small>{{desk?'本周完成的步骤':'按实际完成时间统计步骤'}}</small></article><article><span>{{desk?'周期计划投入':'周期计划记录投入'}}</span><strong class="weekly-time">{{recordedTime(summary.recordedPlanSeconds)}}</strong><small>{{desk?'计时与补录':'计时及手工补录的净记录'}}</small></article></div>
    <div v-if="desk" class="weekly-stat-notes">
      <p>截至这周日仍未完成：周期任务 {{summary.openPlansThroughEnd}} 项，待办 {{summary.openTodosThroughEnd}} 项。</p>
      <p>汇总于 {{new Date(summary.calculatedAt).toLocaleString('zh-CN')}} · 进度按当前已同步数据计算。</p>
      <p v-if="summary.legacyCompletedTodosUntimed">{{summary.legacyCompletedTodosUntimed}} 项旧待办缺少完成时间，未计入本周完成数。</p>
    </div>
    <div v-else>
      <p class="helper-text">计时流水按开始时间归属，手工补录或扣减按记录时间归属；包含已归档或已删除任务的保留流水，不估算路线和待办用时。正在运行而未结算的时间不计入。</p>
      <p class="helper-text">当前遗留：截至本周日已安排、仍未完成的周期任务 {{summary.openPlansThroughEnd}} 项，待办 {{summary.openTodosThroughEnd}} 项。包含更早遗留，不代表当时的历史状态。</p>
      <p v-if="summary.legacyCompletedTodosUntimed" class="helper-text">另有 {{summary.legacyCompletedTodosUntimed}} 项旧待办没有完成时间，无法判断完成周次，未计入本周完成数量。</p>
      <p class="helper-text">汇总于 {{new Date(summary.calculatedAt).toLocaleString('zh-CN')}}，仅含已同步数据。</p>
    </div>
  </section>
  <div v-if="desk||(!loading&&canEdit)" class="weekly-layout"><form v-if="!loading&&canEdit" class="weekly-editor" @submit.prevent="save">
      <h2>写下这一周</h2>
      <template v-if="desk">
        <PlanGrowText v-model="draft.wins" label="本周收获" :maxlength="4000" :disabled="saving||localSaving" placeholder="什么做得不错，值得继续？"/>
        <PlanGrowText v-model="draft.blockers" label="遗留与阻塞" :maxlength="4000" :disabled="saving||localSaving" placeholder="哪些事还卡着？"/>
        <PlanGrowText v-model="draft.nextFocus" label="下周重点" :maxlength="4000" :disabled="saving||localSaving" placeholder="下周想先做什么？"/>
      </template>
      <template v-else>
      <label>本周收获<textarea v-model="draft.wins" :disabled="saving" rows="5" maxlength="4000" placeholder="完成了什么，哪些做法值得继续？"/></label>
      <label>遗留与阻塞<textarea v-model="draft.blockers" :disabled="saving" rows="5" maxlength="4000" placeholder="哪些事项需要改期、缩小范围或寻求帮助？"/></label>
      <label>下周重点<textarea v-model="draft.nextFocus" :disabled="saving" rows="5" maxlength="4000" placeholder="写下少量具体、可开始的重点；不会自动生成任务。"/></label>
      </template>
      <p v-if="dirty" class="helper-text">有尚未保存的修改。</p>
      <p v-if="current?.updatedAt" class="helper-text">上次保存：{{new Date(current.updatedAt).toLocaleString('zh-CN')}}</p>
      <section v-if="needsReview && current" class="weekly-conflict" aria-label="周复盘版本比较"><h3>云端版本已变化，当前草稿仍保留</h3><p>下方是最新云端文字；上面的编辑框是你的本机草稿。不会自动合并。</p><dl><dt>云端本周收获</dt><dd>{{current.wins||'未填写'}}</dd><dt>云端遗留与阻塞</dt><dd>{{current.blockers||'未填写'}}</dd><dt>云端下周重点</dt><dd>{{current.nextFocus||'未填写'}}</dd></dl><button class="btn" type="button" :disabled="requiresConnection()||saving" @click="adoptLatest">已比较，按最新版本准备保存</button></section>
      <div class="button-row"><button class="btn" type="button" :disabled="saving||localSaving||!!storageError" @click="saveLocal">{{localSaving?'正在存本机…':'保存本机草稿'}}</button><button class="btn primary" :disabled="saving||localSaving||requiresConnection()||!current||needsReview||!!storageError">{{saving?'正在保存…':'保存本周复盘'}}</button><button class="btn" type="button" :disabled="saving||localSaving||requiresConnection()" @click="reread">读取云端版本</button></div>
      <p class="helper-text">{{desk?'若云端已更新，保存时会保留你的输入。可先存本机，再读取云端版本比较。':'若另一台设备已修改，保存会被拦截且保留当前输入。请先复制需要保留的文字，再读取云端版本比较，不会自动覆盖。'}}</p>
    </form>
    <section v-else-if="desk" class="weekly-editor"><h2>写下这一周</h2><p class="helper-text">{{loading?'正在读取复盘内容…':'尚未读到这一周的复盘。'}}</p></section>
    <section class="weekly-history" :aria-busy="historyLoading"><h2>已保存的周复盘</h2>
      <template v-if="desk">
        <p v-if="historyLoading" role="status">正在读取历史…</p>
        <div v-if="historyError"><p class="error-text" role="alert">{{historyError}}</p><button class="btn" type="button" @click="loadMonth(retryMonth.index,retryMonth.direction)">重新读取历史</button></div>
        <template v-if="historyMonth?.rows.length">
          <div class="weekly-month-heading">
            <div class="weekly-month-title"><h3>{{historyMonthLabel}}</h3><span>{{historyMonth.rows.length}} 篇</span></div>
            <div v-if="historyMonth.older||historyMonth.first>0" class="weekly-month-nav" role="group" aria-label="按月翻阅周复盘"><button class="btn" type="button" :disabled="historyLoading||!historyMonth.older" @click="moveMonth(1)">上一月</button><button class="btn" type="button" :disabled="historyLoading||historyMonth.first===0" @click="moveMonth(-1)">下一月</button></div>
          </div>
          <button v-for="item in historyMonth.rows" :key="item.weekStart" type="button" class="weekly-history-item" :aria-current="item.weekStart===start?'true':undefined" :disabled="weekBusy||historyLoading" @click="choose(item.weekStart)"><strong>{{item.weekStart}} 这一周</strong><span>{{item.nextFocus||item.wins||'已保存，尚未填写重点'}}</span></button>
        </template>
        <p v-else-if="historyMonth&&!historyLoading&&!historyError" class="empty">保存第一篇周复盘后，会在这里列出。</p>
      </template>
      <template v-else>
      <p v-if="desk&&historyLoading" role="status">正在读取历史…</p>
      <div v-else-if="desk&&historyError"><p class="error-text" role="alert">{{historyError}}</p><button class="btn" type="button" @click="loadHistory">重新读取历史</button></div>
      <template v-else><button v-for="item in history?.content" :key="item.weekStart" type="button" class="weekly-history-item" :aria-current="item.weekStart===start ? 'true' : undefined" :disabled="weekBusy" @click="choose(item.weekStart)"><strong>{{item.weekStart}} 这一周</strong><span>{{item.nextFocus||item.wins||'已保存，尚未填写重点'}}</span></button><p v-if="history && !history.content.length" class="empty">保存第一篇周复盘后，会在这里列出。</p><footer v-if="history" class="pagination-bar"><span>共 {{history.totalElements}} 周</span><div v-if="history.totalPages>1" class="button-row"><button class="btn" :disabled="historyPage===0||historyLoading" @click="historyMove(-1)">上一页</button><button class="btn" :disabled="historyPage>=history.totalPages-1||historyLoading" @click="historyMove(1)">下一页</button></div></footer></template>
      </template>
      <footer v-if="desk" class="weekly-history-footer"><router-link class="btn weekly-history-link" to="/reviews">周期计划每日复盘</router-link></footer>
      <router-link v-else class="btn" to="/reviews">周期计划每日复盘</router-link></section></div>
  <button v-if="!loading && (!summary||!current)" class="btn" @click="load">重新读取</button>
</div></template>
<style scoped>
.weekly-controls{display:flex;align-items:end;gap:12px;flex-wrap:wrap;margin:24px 0}.weekly-controls label,.weekly-editor label{display:grid;gap:10px}.weekly-summary{border-top:1px solid #ddd;border-bottom:1px solid #ddd;padding:20px 0}.weekly-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-top:1px solid #ddd;border-left:1px solid #ddd;margin:20px 0}.weekly-metrics article{display:grid;gap:12px;padding:20px;border-right:1px solid #ddd;border-bottom:1px solid #ddd}.weekly-metrics strong{font-size:40px;color:#002fa7;font-weight:500}.weekly-metrics .weekly-time{font-size:24px}.weekly-metrics small{color:#666;line-height:1.7}.weekly-layout{display:grid;grid-template-columns:3fr 2fr;gap:40px;margin:32px 0}.weekly-editor{display:grid;align-content:start;gap:20px;min-width:0}.weekly-editor textarea{width:100%;min-width:0}.weekly-history{min-width:0}.weekly-history-item{display:grid;gap:10px;text-align:left;width:100%;padding:20px 0;background:transparent;border:0;border-bottom:1px solid #ddd;cursor:pointer}.weekly-history-item[aria-current=true]{color:#002fa7}.weekly-history-item span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.weekly-review p{line-height:1.8}.weekly-history>.btn{margin-top:20px}
@media(max-width:800px){.weekly-layout{grid-template-columns:minmax(0,1fr);gap:24px}.weekly-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.weekly-metrics article{padding:16px}.weekly-controls{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.weekly-controls label{grid-column:1/-1}.weekly-metrics .weekly-time{font-size:20px}.weekly-editor .button-row{flex-wrap:wrap}.weekly-editor .btn{flex:1}.weekly-review .pagination-bar{flex-wrap:wrap;gap:12px}}
@media(max-width:480px){.weekly-metrics article:last-child{grid-column:1/-1}}
.pc-weekly .page-head{padding-bottom:10px}
.pc-weekly--star :is(.weekly-metrics strong,.weekly-history-item[aria-current=true]){color:var(--blue)}
.pc-weekly--star :is(.weekly-summary,.weekly-metrics,.weekly-metrics article,.weekly-history-item){border-color:var(--line)}
.pc-weekly :is(.weekly-controls,.weekly-summary,.weekly-editor,.weekly-history){padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--paper);min-width:0}
.pc-weekly .weekly-controls{display:flex;align-items:end;gap:8px 12px;margin:0 0 8px}
.pc-weekly .weekly-range{margin-inline-end:auto;min-width:0;align-self:center}
.pc-weekly .weekly-range span{color:var(--muted);font-size:.8125rem}
.pc-weekly :is(.weekly-controls,.weekly-summary,.weekly-editor,.weekly-history) h2{margin:0;font-size:1.05rem;overflow-wrap:anywhere}
.pc-weekly :is(.weekly-picker,.weekly-navigation){display:flex;align-items:end;flex-wrap:wrap;gap:8px}
.pc-weekly .weekly-picker{flex:0 1 auto}
.pc-weekly .weekly-metrics{border:0;gap:6px;margin:7px 0}
.pc-weekly .weekly-metrics article{padding:6px 8px;gap:1px;border:1px solid var(--line);border-radius:8px;font-size:.82rem;min-width:0}
.pc-weekly .weekly-metrics strong{font-size:1.4rem;font-weight:750;font-variant-numeric:tabular-nums}
.pc-weekly .weekly-metrics .weekly-time{font-size:1.15rem;white-space:nowrap}
.pc-weekly .weekly-stat-notes{display:flex;flex-wrap:wrap;gap:4px 16px;color:var(--muted);font-size:.8125rem}
.pc-weekly .weekly-stat-notes p{margin:0}
.pc-weekly .weekly-layout{grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:12px;align-items:stretch;margin:8px 0}
.pc-weekly .weekly-editor{gap:10px}.pc-weekly .weekly-editor p{margin:0}
.pc-weekly .weekly-editor .button-row{flex-wrap:wrap}
.pc-weekly .weekly-history-item{border-radius:6px;padding:6px 8px;gap:2px}
.pc-weekly .weekly-month-heading{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px 10px;margin:8px 0}
.pc-weekly :is(.weekly-month-title,.weekly-month-nav){display:flex;align-items:center;gap:6px}
.pc-weekly .weekly-month-nav{margin-inline-start:auto}
.pc-weekly .weekly-month-nav .btn{min-height:36px;padding:5px 10px;white-space:nowrap}
.pc-weekly .weekly-month-heading h3{font-size:.9rem;margin:0}
.pc-weekly .weekly-month-heading span{color:var(--muted);font-size:.8rem}
.pc-weekly .weekly-history-footer{margin-top:10px;padding-top:6px;border-top:1px solid var(--line)}
.pc-weekly .weekly-history-footer .weekly-history-link{min-height:36px;padding:5px 9px;border-color:transparent;background:transparent;color:var(--blue)}
.pc-weekly .weekly-history-footer .weekly-history-link:hover{background:var(--blue-soft)}
.pc-weekly .weekly-history-item[aria-current=true]{background:var(--blue-soft)}
.pc-weekly .weekly-history-item span{color:var(--muted);font-size:.8125rem}
.pc-weekly a.btn{display:inline-flex;align-items:center;justify-content:center;text-align:center;text-decoration:none}
@media(max-width:790px){.pc-weekly .weekly-layout{grid-template-columns:minmax(0,1fr)}}
@media(min-width:701px) and (max-width:1000px){
  :global(.app-shell:has(.pc-weekly) .site-header .workspace-toggle){grid-template-columns:16px minmax(0,1fr) 11px;gap:5px;padding-inline:7px}
  :global(.app-shell:has(.pc-weekly) .site-header .workspace-toggle>span){min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
}
@media(max-width:480px){.pc-weekly .weekly-metrics article:last-child{grid-column:auto}.pc-weekly .weekly-metrics .weekly-time{font-size:.97rem}.pc-weekly .weekly-editor .button-row .btn{flex:1 1 max-content;white-space:nowrap}}
</style>
