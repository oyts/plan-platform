<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRoute } from 'vue-router';
import { api, apiMessage, currentQueueOwner, serverScope } from '@/api/client';
import { cacheResponse } from '@/offlineCache';
import { requiresConnection } from '@/connectionState';
import { localDate } from '@/todos';
import { dailyItemDestination, reminderDefaults, type DailySummary, type DailyRoute, type ItemPage, type Reminders } from '@/dailyExperience';
import { usesAndroidPilotLayout, usesWebPilotLayout, usesWorkspaceLayout } from '@/workspaceLayout';
import { provideStarboundFields } from '@/ui-foundation/starboundFields';
import PlanTagPill from '@/components/PlanTagPill.vue';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import type { PageResponse } from '@/types';
const desk=computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout('/overview'));
const starSurfaces=provideStarboundFields(() => usesWebPilotLayout('/overview') || usesAndroidPilotLayout('/overview'));
const route=useRoute(), remindersOpen=ref(false);
watch(()=>route.hash,hash=>{if(hash==='#reminder-settings')remindersOpen.value=true;},{immediate:true});
const date=ref(localDate()), days=ref(3), bucket=ref('TODAY'), mode=ref('ALL'), page=ref(0);
const summary=ref<DailySummary|null>(null), items=ref<ItemPage|null>(null), routes=ref<PageResponse<DailyRoute>|null>(null), routePage=ref(0);
const ITEM_BATCH_SIZE=20, COMPACT_PAGE_SIZE=5;
const compactItems=computed(()=>desk.value&&(bucket.value==='OVERDUE'||bucket.value==='UPCOMING'));
const batchPage=computed(()=>compactItems.value?Math.floor(page.value*COMPACT_PAGE_SIZE/ITEM_BATCH_SIZE):page.value);
const displayPages=computed(()=>Math.max(1,compactItems.value?Math.ceil((items.value?.totalElements??0)/COMPACT_PAGE_SIZE):items.value?.totalPages??0));
const visibleItems=computed(()=>{
  const data=items.value;
  if(!data||!compactItems.value)return data?.content??[];
  const offset=page.value*COMPACT_PAGE_SIZE-data.page*ITEM_BATCH_SIZE;
  return data.content.slice(offset,offset+COMPACT_PAGE_SIZE);
});
const loading=ref(false), error=ref(''), saving=ref(false), settingsReady=ref(false), settingsError=ref(''), message=ref('');
const routeLoading=ref(false), routeError=ref(''), settingsLoading=ref(false);
const settings=reactive(reminderDefaults()); const baseline=ref(''); let generation=0, routeGeneration=0, active=true;
const modes=[{value:'ALL',label:'周期计划与今日待办'},{value:'PLAN',label:'周期计划'},{value:'TODO',label:'今日待办'}];
const itemTypes={PLAN:{name:'周期计划',color:'#002FA7'},TODO:{name:'今日待办',color:'#0E7490'}};
const ranges=[1,3,7,14].map(days=>({value:String(days),label:`未来 ${days} 天`}));
const range=computed({get:()=>String(days.value),set:value=>{days.value=Number(value);}});
const dirty=computed(()=>settingsReady.value && JSON.stringify(settings)!==baseline.value);
const total=computed(()=> mode.value==='PLAN' ? summary.value?.plan : mode.value==='TODO' ? summary.value?.todo : summary.value ? {today:summary.value.plan.today+summary.value.todo.today,overdue:summary.value.plan.overdue+summary.value.todo.overdue,upcoming:summary.value.plan.upcoming+summary.value.todo.upcoming} : null);
async function load() {
  const request=++generation, requestedBatch=batchPage.value; loading.value=true; error.value=''; items.value=null; if(desk.value)summary.value=null;
  try {
    const params={date:date.value,days:days.value};
    const [counts,list]=(await Promise.all([api.get<DailySummary>('/daily/summary',{params}),api.get<ItemPage>('/daily/items',{params:{...params,bucket:bucket.value,mode:mode.value,page:requestedBatch,size:ITEM_BATCH_SIZE}})]));
    if(request===generation){
      if(compactItems.value){
        const last=Math.max(0,Math.ceil(list.data.totalElements/COMPACT_PAGE_SIZE)-1);
        if(page.value>last){page.value=last;if(batchPage.value!==requestedBatch){void load();return;}}
      }
      summary.value=counts.data;items.value=list.data;
    }
  } catch(e){if(request===generation){summary.value=null;error.value=apiMessage(e);}} finally{if(request===generation)loading.value=false;}
}
function movePage(next:number){
  if(loading.value||next<0||next>=displayPages.value)return;
  const previousBatch=batchPage.value;
  page.value=next;
  if(batchPage.value!==previousBatch)void load();
}
async function loadRoutes(){
  if(desk.value)return;
  const request=++routeGeneration;routeLoading.value=true;routeError.value='';
  try{const result=(await api.get<PageResponse<DailyRoute>>('/daily/routes',{params:{page:routePage.value,size:10}})).data;if(request===routeGeneration)routes.value=result;}
  catch(e){if(request===routeGeneration)routeError.value=apiMessage(e);}
  finally{if(request===routeGeneration)routeLoading.value=false;}
}
async function loadSettings(){
  if(settingsLoading.value||saving.value)return;
  const owner=currentQueueOwner(),scope=serverScope();settingsLoading.value=true;settingsError.value='';message.value='';
  try{const value=(await api.get<Reminders>('/daily/reminders')).data;if(active&&owner===currentQueueOwner()&&scope===serverScope()){Object.assign(settings,value);baseline.value=JSON.stringify(settings);settingsReady.value=true;}}
  catch(e){if(active)settingsError.value=apiMessage(e);}
  finally{settingsLoading.value=false;}
}
async function saveSettings(){
  if(saving.value||settingsLoading.value||!settingsReady.value||requiresConnection()||(settings.enabled&&!settings.includePlans&&!settings.includeTodos))return;
  const owner=currentQueueOwner(),scope=serverScope();
  saving.value=true;settingsError.value='';message.value='';
  try{
    const value=(await api.put<Reminders>('/daily/reminders',{...settings})).data;
    if(owner)await cacheResponse(scope,owner,'/daily/reminders',undefined,value);
    if(!active||owner!==currentQueueOwner()||scope!==serverScope())return;
    Object.assign(settings,value);baseline.value=JSON.stringify(settings);message.value='站内提醒设置已保存，其他设备联网读取后生效。';
    window.dispatchEvent(new CustomEvent('plan-platform:reminders-changed'));
  }catch(e){settingsError.value=apiMessage(e);}finally{saving.value=false;}
}
function reloadSettings(){if(!dirty.value || confirm('读取云端设置将替换本页尚未保存的提醒设置，是否继续？'))void loadSettings();}
watch([date,days,bucket,mode,desk],()=>{page.value=0;void load();});watch(routePage,loadRoutes);
watch(desk,simple=>{if(simple){routeGeneration++;routeLoading.value=false;}else void loadRoutes();});
function beforeUnload(event:BeforeUnloadEvent){if(dirty.value||saving.value){event.preventDefault();event.returnValue='';}}
onMounted(()=>{void load();void loadRoutes();void loadSettings();window.addEventListener('beforeunload',beforeUnload);});
onUnmounted(()=>{active=false;generation++;routeGeneration++;window.removeEventListener('beforeunload',beforeUnload);});
onBeforeRouteLeave(()=>!currentQueueOwner() || !saving.value && (!dirty.value || confirm('提醒设置尚未保存，确定离开吗？')));
</script>
<template><div class="page daily-overview" :class="{'pc-overview':desk,'pc-overview--star':desk&&starSurfaces}">
  <header class="page-head"><div><h1>今日与提醒</h1><p>{{desk?'看今天要做什么，也能提前看看接下来的安排。':'先看今天，再决定哪些事项需要改期。三种模式仍独立管理，不自动移动或修改任务。'}}</p></div>
    <div v-if="desk" class="overview-heading-actions"><button class="btn" type="button" aria-controls="reminder-settings" :aria-expanded="remindersOpen" @click="remindersOpen=!remindersOpen">站内提醒设置</button><router-link class="btn" to="/routes">继续路线</router-link><router-link class="btn" :to="{path:'/reflection',query:{kind:'WEEK'}}">本周复盘</router-link></div>
    <router-link v-else class="btn" to="/weekly-review">本周复盘</router-link>
  </header>
  <div id="overview-inline-reminders"></div>
  <div class="overview-workbench">
  <p class="helper-text">{{desk?'这里统计已同步的事项。':'汇总使用云端已同步数据；本机离线队列尚未提交的修改不会计入。离线时仅可查看已加载的快照。'}}</p>
  <p v-if="requiresConnection()" role="status" class="helper-text">{{desk?'当前离线，显示上次保存的数据。提醒设置需联网保存。':'当前为离线快照，数量可能已变化；保存提醒设置需要联网。'}}</p>
  <p v-if="error" role="alert" class="error-text">{{error}}</p>
  <section class="overview-controls" aria-label="事项筛选">
    <template v-if="desk"><ScheduleDatePicker v-model="date" label="查看日期" required/><ScheduleSelect v-model="mode" label="模式" :options="modes"/><ScheduleSelect v-model="range" label="提前查看" :options="ranges"/></template>
    <template v-else><label>查看日期<input v-model="date" type="date" required/></label><label>模式<select v-model="mode"><option v-for="option in modes" :key="option.value" :value="option.value">{{option.label}}</option></select></label><label>提前查看<select v-model.number="days"><option v-for="option in ranges" :key="option.value" :value="Number(option.value)">{{option.label}}</option></select></label></template>
    <button class="btn" type="button" :disabled="loading" @click="load">刷新事项</button>
  </section>
  <nav class="overview-counts" aria-label="事项日期分类"><button v-for="item in [{id:'TODAY',label:desk&&date!==localDate()?'当日待完成':'今日待完成',value:total?.today},{id:'OVERDUE',label:'已逾期',value:total?.overdue},{id:'UPCOMING',label:'即将到期',value:total?.upcoming}]" :key="item.id" type="button" :aria-pressed="bucket===item.id" @click="bucket=item.id"><span>{{item.label}}</span><strong>{{item.value ?? '—'}}</strong></button></nav>
  <section aria-label="汇总事项列表" :aria-busy="loading"><p v-if="loading" role="status">正在读取事项…</p><p v-else-if="items && !visibleItems.length" class="empty">这个分类没有未完成事项。</p>
    <article v-for="item in visibleItems" :key="`${item.kind}:${item.id}`" class="overview-row"><div><PlanTagPill v-if="desk" v-bind="itemTypes[item.kind]"/><span v-else class="tag">{{item.kind==='PLAN'?'周期计划':'今日待办'}}</span><h2>{{item.title}}</h2><p>{{item.dueDate}}<span v-if="item.parentName"> · {{item.parentName}}</span></p></div><router-link class="btn" :to="dailyItemDestination(item)">查看并处理</router-link></article>
    <footer v-if="items" class="pagination-bar"><span>共 {{items.totalElements}} 项<template v-if="displayPages>1"> · 第 {{page+1}} / {{displayPages}} 页</template></span><div v-if="displayPages>1" class="button-row"><button class="btn" :disabled="loading||page===0" @click="movePage(page-1)">上一页</button><button class="btn" :disabled="loading||page>=displayPages-1" @click="movePage(page+1)">下一页</button></div></footer>
  </section>
  </div>
  <section v-if="!desk" class="section overview-routes" :aria-busy="routeLoading"><header class="section-title"><div><h2>目标路线</h2><p>没有截止日期，不标记逾期。有空时继续，步骤顺序仍由原路线规则决定。</p></div><router-link class="btn" to="/routes">路线工作区</router-link></header>
    <p v-if="routeLoading" role="status">正在读取路线…</p><div v-else-if="routeError" class="overview-route-error"><p role="alert" class="error-text">{{routeError}}</p><button class="btn" type="button" @click="loadRoutes">重新读取路线</button></div>
    <template v-else><p v-if="routes && !routes.content.length" class="empty">还没有未归档路线。</p>
      <article v-for="line in routes?.content" :key="line.id" class="overview-row"><div><h3>{{line.name}}</h3><p>已完成 {{line.completed}} / {{line.total}} 步</p></div><router-link class="btn" :to="{path:'/mainlines',query:{line:line.id}}">查看路线</router-link></article>
      <div v-if="routes && routes.totalPages>1" class="pagination-bar"><span>共 {{routes.totalElements}} 条路线</span><div class="button-row"><button class="btn" :disabled="routePage===0" @click="routePage--">上一组路线</button><button class="btn" :disabled="routePage>=routes.totalPages-1" @click="routePage++">下一组路线</button></div></div>
    </template>
  </section>
  <Teleport to="#overview-inline-reminders" defer :disabled="!desk">
  <section v-show="!desk||remindersOpen" id="reminder-settings" class="section overview-reminders"><h2>站内提醒设置</h2><p>{{desk?'开启后，只有打开应用并联网时才会看到站内提醒。设置随账号同步，“今天不再提示”只影响这台设备。':'默认关闭。开启后，只在打开应用且联网时显示站内提示，不发送邮件、系统通知或后台推送。设置随账号同步；“今天不再提示”只影响当前设备。'}}</p>
    <p v-if="settingsError" role="alert" class="error-text">{{settingsError}}</p><p v-if="message" role="status" class="success-text">{{message}}</p>
    <p v-if="settingsLoading" role="status">正在读取提醒设置…</p>
    <form v-if="settingsReady" class="reminder-form" @submit.prevent="saveSettings">
      <label class="check"><input v-model="settings.enabled" type="checkbox" :disabled="saving||settingsLoading"/>启用站内提醒</label>
      <fieldset :disabled="saving||settingsLoading"><legend>提醒哪些事项</legend>
        <label class="check"><input v-model="settings.includePlans" type="checkbox"/>周期计划任务</label>
        <label class="check"><input v-model="settings.includeTodos" type="checkbox"/>今日待办事项</label>
        <label class="check"><input v-model="settings.showOverdue" type="checkbox"/>包含逾期事项</label>
        <label>提前提醒天数<input v-model.number="settings.lookAheadDays" type="number" min="1" max="14" required/></label>
      </fieldset>
      <p v-if="settings.enabled&&!settings.includePlans&&!settings.includeTodos" class="error-text">请至少选择一种事项，或关闭提醒。</p>
      <div class="button-row"><button class="btn primary" :disabled="saving||settingsLoading||requiresConnection()||(settings.enabled&&!settings.includePlans&&!settings.includeTodos)">{{saving?'正在保存…':'保存提醒设置'}}</button><button class="btn" type="button" :disabled="saving||settingsLoading||requiresConnection()" @click="reloadSettings">读取云端设置</button></div>
    </form>
    <button v-else-if="!settingsLoading" class="btn" type="button" @click="loadSettings">重新读取提醒设置</button>
  </section>
  </Teleport>
</div></template>
<style scoped>
.overview-workbench{display:contents}
#overview-inline-reminders{display:contents}
.overview-controls{display:flex;align-items:end;gap:16px;flex-wrap:wrap;margin:24px 0}.overview-controls label{display:grid;gap:8px}.overview-counts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-top:1px solid #ddd;border-left:1px solid #ddd}.overview-counts button{padding:20px;background:#fff;text-align:left;border:0;border-right:1px solid #ddd;border-bottom:1px solid #ddd;display:grid;gap:12px;color:#333;cursor:pointer}.overview-counts button[aria-pressed=true]{color:#002fa7;box-shadow:inset 0 -3px #002fa7}.overview-counts strong{font-size:36px;font-weight:500}.overview-row{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:20px 0;border-bottom:1px solid #ddd}.overview-row h2,.overview-row h3{font-size:18px;margin:8px 0;overflow-wrap:anywhere}.overview-row p{color:#666;font-size:13px;margin:0}.overview-row .btn{flex-shrink:0}.reminder-form{display:grid;gap:20px;max-width:720px}.reminder-form fieldset{display:grid;gap:16px;border:1px solid #ddd;padding:20px}.reminder-form input[type=number]{max-width:160px}.reminder-form .check{display:flex;align-items:center;gap:10px}.daily-overview p{line-height:1.8}
@media(max-width:700px){.overview-controls{display:grid;grid-template-columns:minmax(0,1fr)}.overview-counts button{padding:16px 10px}.overview-counts strong{font-size:30px}.overview-counts span{font-size:13px}.overview-row{align-items:start;flex-direction:column;gap:12px}.overview-row .btn{width:100%}.pagination-bar{align-items:start;gap:12px;flex-direction:column}.reminder-form .button-row{flex-wrap:wrap}.reminder-form .btn{flex:1}.daily-overview .section-title{align-items:start;gap:12px;flex-direction:column}}
.pc-overview .page-head{padding-bottom:16px}
.pc-overview .overview-heading-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.pc-overview .overview-heading-actions [aria-expanded=true]{color:var(--blue);background:var(--blue-soft)}
.pc-overview :is(.overview-workbench,.overview-reminders){border:1px solid var(--line);border-radius:12px;background:var(--paper);padding:16px;margin:0 0 16px}
.pc-overview .overview-workbench{display:block}
.pc-overview :is(.overview-workbench,.overview-reminders)>p{margin:0 0 10px}
.pc-overview .overview-controls{display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) auto;gap:8px 12px;margin:12px 0}
.pc-overview .overview-counts{border:0;gap:8px}
.pc-overview .overview-counts button{background:#fff;padding:9px 12px;border:1px solid var(--line);border-radius:8px;gap:4px;color:var(--ink)}
.pc-overview .overview-counts button[aria-pressed=true]{color:var(--blue);background:var(--blue-soft);box-shadow:inset 0 -2px var(--blue)}
.pc-overview .overview-counts strong{font-size:1.3rem;font-weight:750;font-variant-numeric:tabular-nums}
@media(max-width:430px){
 .pc-overview .overview-counts button{min-height:52px;padding-inline:5px;text-align:center}
 .pc-overview .overview-counts span{font-size:.78rem;white-space:nowrap}
}
.pc-overview .overview-row{padding:10px 0;gap:8px 16px;border-color:var(--line)}
.pc-overview .overview-row h2,.pc-overview .overview-row h3{font-size:.95rem;margin:4px 0}
.pc-overview .overview-row>div{min-width:0}
.pc-overview .overview-reminders h2{margin:0 0 6px}
.pc-overview a.btn{display:inline-flex;align-items:center;justify-content:center;text-align:center;text-decoration:none}
.pc-overview .reminder-form{gap:12px}
.pc-overview .reminder-form fieldset{grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));align-items:center;gap:8px 12px;padding:12px;border-color:var(--line)}
.pc-overview .reminder-form :is(.check,input[type=checkbox]){margin:0}
.pc-overview .reminder-form input[type=checkbox]{width:17px;height:17px;min-height:17px;flex:0 0 17px;accent-color:var(--blue)}
.pc-overview .reminder-form input[type=number]{display:block;margin-top:4px;width:100%}
@media(min-width:701px) and (max-width:1000px){
  :global(.app-shell:has(.pc-overview) .site-header .workspace-toggle){grid-template-columns:16px minmax(0,1fr) 11px;gap:5px;padding-inline:7px}
  :global(.app-shell:has(.pc-overview) .site-header .workspace-toggle>span){min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
}
@media(max-width:720px){.pc-overview .overview-controls{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:410px){.pc-overview .overview-controls{grid-template-columns:1fr}}
.pc-overview--star{
  --overview-star-band:#f5edf8;--overview-star-border:#d6c6e4;--overview-star-ink:#513280;--overview-star-accent:#533487;
}
.pc-overview--star .page-head{
  margin-bottom:12px;padding:14px 16px;border:1px solid var(--overview-star-border);border-inline-start:3px solid #bc465b;
  border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--overview-star-band));
}
.pc-overview--star :is(.page-head h1,.overview-reminders h2){color:var(--overview-star-ink)}
.pc-overview--star :is(.overview-workbench,.overview-reminders){border-color:var(--overview-star-border);border-radius:10px}
.pc-overview--star :is(.overview-controls,.reminder-form fieldset){
  padding:9px 11px;border:1px solid var(--overview-star-border);border-radius:8px;background:var(--overview-star-band);
}
.pc-overview--star .overview-counts button{
  background:var(--paper);color:var(--overview-star-ink);border-color:var(--overview-star-border);min-width:0;overflow-wrap:anywhere;
}
.pc-overview--star .overview-counts button[aria-pressed=false]:hover{background:var(--overview-star-band);border-color:var(--overview-star-ink)}
.pc-overview--star :is(.overview-counts button[aria-pressed=true],.overview-heading-actions .btn[aria-expanded=true]){
  background:var(--overview-star-accent);color:#fff;border-color:var(--overview-star-accent);box-shadow:none;
}
.pc-overview--star :is(.overview-counts button[aria-pressed=true],.overview-heading-actions .btn[aria-expanded=true]):hover{
  background:#43276f;border-color:#43276f;
}
.pc-overview--star .overview-counts button>strong{color:inherit}
.pc-overview--star .overview-row{
  margin-top:7px;padding:9px 11px;border:1px solid var(--overview-star-border);border-radius:8px;background:var(--paper);
}
.pc-overview--star .overview-row:focus-within{background:var(--overview-star-band)}
.pc-overview--star .btn:not(.primary,.danger,[aria-expanded=true]):not(:disabled){color:var(--overview-star-ink);border-color:var(--overview-star-border)}
.pc-overview--star .btn:not(.primary,.danger,[aria-expanded=true]):hover:not(:disabled){background:var(--overview-star-band);border-color:var(--overview-star-ink)}
.pc-overview--star .reminder-form .btn.primary:not(:disabled){background:var(--overview-star-accent);color:#fff;border-color:var(--overview-star-accent)}
.pc-overview--star .reminder-form .btn.primary:hover:not(:disabled){background:#43276f;border-color:#43276f}
.pc-overview--star :is(.overview-counts button,.btn):focus-visible{outline:2px solid #2557bd;outline-offset:2px}
</style>
