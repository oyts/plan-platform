<script setup lang="ts">
import {computed,nextTick,onMounted,onUnmounted,ref} from 'vue';
import {api,apiMessage,currentQueueOwner,serverScope} from '@/api/client';
import {cacheInventory,readResponse,type CacheEntry} from '@/offlineCache';
import {scheduleCarryoverParams,schedulePages,scheduleWeek,validScheduleDate,MAX_SCHEDULE_PAGES,SCHEDULE_PAGE_SIZE} from '@/scheduleWindow';
import {usesAndroidPilotLayout,usesWebPilotLayout,usesWorkspaceLayout} from '@/workspaceLayout';
import {provideStarboundFields} from '@/ui-foundation/starboundFields';
import {requiresConnection} from '@/connectionState';
import {localDate,shiftDate} from '@/todos';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import type {PageResponse,Plan,Task} from '@/types';
const scope=serverScope(),owner=currentQueueOwner()??'',plans=ref<Plan[]>([]),entries=ref<CacheEntry[]>([]),plan=ref(''),start=ref(localDate()),busy=ref(false),error=ref(''),notice=ref('');let active=true;onUnmounted(()=>{active=false;});const context=()=>active&&owner===currentQueueOwner()&&scope===serverScope();
const calendarWeek=computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout('/offline'));
const starSurfaces=provideStarboundFields(() => usesWebPilotLayout('/offline') || usesAndroidPilotLayout('/offline'));
const offline=computed(requiresConnection),inventoryStatus=ref<'loading'|'ready'|'error'>('loading'),inventoryError=ref('');
const plansLoading=ref(true),plansError=ref(''),progress=ref(''),interrupted=ref('');
const chosenPlan=computed(()=>plans.value.find(item=>item.id===plan.value));
const planOptions=computed(()=>plans.value.map(item=>({value:item.id,label:item.name})));
const week=computed(()=>validScheduleDate(start.value)?scheduleWeek(start.value):null);
const days=computed(()=>week.value?['周一','周二','周三','周四','周五','周六','周日'].map((label,index)=>({label,date:shiftDate(week.value!.from,index)})):[]);
const scheduleTarget=computed(()=>({path:'/schedule',query:{plan:plan.value,date:start.value}}));
const blocked=computed(()=>busy.value||offline.value||plansLoading.value||inventoryStatus.value==='loading'||!!plansError.value||!chosenPlan.value||!week.value);
const pageSize=8,inventoryPage=ref(0),pages=computed(()=>Math.max(1,Math.ceil(entries.value.length/pageSize)));
const inventoryRows=computed(()=>entries.value.slice(inventoryPage.value*pageSize,(inventoryPage.value+1)*pageSize));
const cacheBytes=computed(()=>entries.value.reduce((sum,item)=>sum+item.bytes,0));
const formatTime=(value:number)=>new Date(value).toLocaleString('zh-CN',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const labels=(path:string)=>path==='/plans'?'计划列表':path==='/mainlines'?'已加载路线':path==='/todos'?'已加载待办':path.startsWith('/weekly/')?'周复盘／统计':path.includes('/tasks/page')?'日程分页':path==='/tasks/carryover'?'延期任务':path.endsWith('/milestones')?'里程碑':path.includes('/tags')?'计划标签':path.startsWith('/daily/')?'今日与提醒':'其他已加载业务快照';
const cacheNames:Record<string,string>={'/plans':'周期计划列表','/dashboard/today':'今日控制台','/tasks/carryover':'延期任务','/templates':'任务模板','/mainlines':'目标路线','/todos':'今日待办','/daily/summary':'今日与提醒摘要','/daily/items':'今日与提醒事项','/daily/routes':'今日与提醒路线','/daily/reminders':'站内提醒设置','/weekly/summary':'周统计摘要','/weekly/reviews':'周复盘历史','/reflection/facts':'跨工作区复盘统计','/reflection/items':'跨工作区复盘事项','/reflection/preferences':'复盘引导与提醒偏好'};
const planCacheNames:Record<string,string>={tags:'计划标签',tasks:'计划任务','tasks/page':'日程分页',milestones:'计划里程碑',stats:'计划统计','stats/daily':'计划逐日统计',recurrences:'重复批次'};
const planNames=computed(()=>new Map(plans.value.map(item=>[item.id,item.name])));
function describe(entry:CacheEntry){
  const {url,params}=entry,match=url.match(/^\/plans\/([^/]+)\/(.+)$/);
  const review=url.match(/^\/(weekly\/reviews|reflection\/days)\/(\d{4}-\d{2}-\d{2})$/);
  const name=match?planCacheNames[match[2]]:review?(review[1]==='weekly/reviews'?'周复盘':'跨工作区日复盘'):cacheNames[url];
  const id=match?.[1]??(typeof params?.planId==='string'?params.planId:null);
  let date=review?.[2]??params?.date??params?.start;
  if(url==='/dashboard/today')try{date=JSON.parse(entry.key)[4];}catch{/* No reliable date. */}
  const range=validScheduleDate(params?.from)&&validScheduleDate(params?.to)?`${params.from} 至 ${params.to}`:validScheduleDate(date)?date:'';
  const page=params?.page;
  return {name:name??'其他已加载业务快照',plan:id?(planNames.value.get(id)??'计划名称未缓存'):'',detail:[range,typeof page==='number'&&Number.isSafeInteger(page)&&page>=0?`第 ${page+1} 页`:''].filter(Boolean).join(' · ')};
}
const describedRows=computed(()=>inventoryRows.value.map(entry=>({...entry,...describe(entry)})));
let readingInventory=false;
async function inspect(){
  if(readingInventory||!context())return;readingInventory=true;inventoryStatus.value='loading';inventoryError.value='';
  try{const data=await cacheInventory(scope,owner);if(context()){
    entries.value=calendarWeek.value?data.sort((a,b)=>b.savedAt-a.savedAt):data;inventoryPage.value=0;inventoryStatus.value='ready';
  }}catch(e){if(context()){inventoryStatus.value='error';inventoryError.value=apiMessage(e);if(!calendarWeek.value)error.value=inventoryError.value;}}
  finally{readingInventory=false;}
}
async function loadPlans(){
  plansLoading.value=true;plansError.value='';
  try{const response=(await api.get<Plan[]>('/plans')).data;if(context()){plans.value=response;if(!response.some(item=>item.id===plan.value))plan.value=response[0]?.id??'';}}
  catch(e){if(context()){plansError.value=apiMessage(e);if(!calendarWeek.value)error.value=plansError.value;}}
  finally{if(context())plansLoading.value=false;}
}
async function preload(){if(!context()||busy.value||requiresConnection()||!plan.value||!start.value||calendarWeek.value&&blocked.value)return;
  busy.value=true;error.value='';notice.value='';interrupted.value='';progress.value='正在读取计划和延期任务…';
  const id=plan.value,placed=calendarWeek.value,from=placed?week.value!.from:start.value,to=shiftDate(from,6);const startedAt=Date.now();let reads=0;const required:{url:string;params?:unknown}[]=[{url:'/plans'},{url:`/plans/${id}/tags`},{url:`/plans/${id}/milestones`},{url:'/tasks/carryover',params:scheduleCarryoverParams(from,to,placed)}];
  try{
    for(const item of required){const response=await api.get(item.url,{params:item.params});if(response.headers['x-plan-local-cache'])throw new Error('连接中断，本次只读到旧快照，未确认完成预加载。');reads++;if(!context())return;}
    await schedulePages<Task>(async page=>{if(!context())throw new Error('账号或服务器已变化，预加载已停止。');progress.value=`正在读取第 ${page+1} 页日程任务…`;const params={from,to,page,size:SCHEDULE_PAGE_SIZE},url=`/plans/${id}/tasks/page`;const response=await api.get<PageResponse<Task>>(url,{params});if(response.headers['x-plan-local-cache'])throw new Error('连接中断，未确认完成预加载。');const result=response.data;reads++;required.push({url,params});return result;});
    progress.value='正在读回本机缓存，核对本周数据…';
    for(const item of required){if(!context())return;const saved=await readResponse(scope,owner,item.url,item.params);if(!saved||saved.savedAt<startedAt)throw new Error('部分响应过大、缓存不可用或已被回收，本次未确认完整缓存。请联网打开日程核对。');}
    if(context())notice.value=placed?`已核对 ${from} 至 ${to} 的日程窗口（${reads} 次读取）。本机已保存所选计划的本周快照，请打开日程核对。`:
      `已核对 ${from} 至 ${to} 的日程窗口（${reads} 次读取）。仅此计划对应的 7 天窗口，不包含全账号、AI、计时结算或其他未访问页面。请用下方链接打开一次。`;
  }catch(e){if(context()){
    const message=apiMessage(e);error.value=placed&&requiresConnection()&&!message.includes('连接中断')?'连接中断，未确认完整预加载。':message;
    if(placed&&reads)interrupted.value=`已有 ${reads} 次读取返回；其中部分可能已保存，见本机缓存明细。`;
  }}finally{if(context()){busy.value=false;progress.value='';await inspect();}}
}
function changePlan(value:string){plan.value=value;clearPreloadFeedback();}
function changeDate(value:string){if(!busy.value&&value!==start.value){start.value=value;clearPreloadFeedback();}}
async function moveDay(event:KeyboardEvent,index:number){
 const direction=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:0;
 if(!direction||busy.value)return;
 const list=(event.currentTarget as HTMLElement).closest('ol');
 event.preventDefault();const target=Math.max(0,Math.min(days.value.length-1,index+direction));
 changeDate(days.value[target].date);await nextTick();list?.querySelectorAll('button')[target]?.focus();
}
function clearPreloadFeedback(){error.value='';notice.value='';interrupted.value='';}
onMounted(async()=>{if(calendarWeek.value){await loadPlans();await inspect();}else{await inspect();await loadPlans();}});
</script>
<template>
<div v-if="calendarWeek" class="page offline-page pc-offline" :class="{'pc-offline--star':starSurfaces}">
  <header class="page-head"><div><h1>离线范围与预加载</h1></div><router-link class="btn" to="/sync">同步中心</router-link></header>
  <section class="pc-offline-card pc-offline-overview" aria-label="连接与本机缓存">
    <div><h2>连接状态</h2><strong class="offline-connection" :class="{disconnected:offline}">{{offline?'离线':'已连接'}}</strong><p>{{offline?'可查看已有快照。联网后才能预加载。':'可预加载所选计划的一周日程。'}}</p></div>
    <div><h2>本机缓存</h2>
      <p v-if="inventoryStatus==='loading'" role="status">正在读取缓存…</p>
      <p v-else-if="inventoryStatus==='error'" class="error-text" role="alert">{{inventoryError}}</p>
      <p v-else-if="!entries.length">当前没有可用快照。</p>
      <p v-else><strong>{{entries.length}} 份快照</strong> · {{(cacheBytes/1024).toFixed(1)}} KiB</p>
    </div>
    <button class="btn" type="button" :disabled="busy||inventoryStatus==='loading'" @click="inspect">{{inventoryStatus==='error'?'重试读取缓存':'刷新缓存清单'}}</button>
  </section>
  <section class="pc-offline-card pc-offline-preload" aria-labelledby="offline-preload-title">
    <h2 id="offline-preload-title">预加载本周日程</h2>
    <p>选择一个计划和周内任意一天，将这一周的日程保存到本机（含休息日，最多 {{MAX_SCHEDULE_PAGES*SCHEDULE_PAGE_SIZE}} 项任务）。</p>
    <form @submit.prevent="preload">
      <ScheduleSelect label="预加载计划" :model-value="plan" :options="planOptions" placeholder="请选择计划" :disabled="busy||plansLoading||!!plansError" @update:model-value="changePlan"/>
      <ScheduleDatePicker label="周内日期" :model-value="start" :disabled="busy" required @update:model-value="changeDate"/>
      <button class="btn primary" type="submit" :disabled="blocked">{{busy?'正在预加载…':'预加载这 7 天'}}</button>
    </form>
    <p v-if="plansLoading" role="status">正在读取计划…</p>
    <div v-else-if="plansError" class="pc-offline-actions"><p class="error-text" role="alert">{{plansError}}</p><button class="btn" type="button" @click="loadPlans">重试读取计划</button></div>
    <p v-else-if="!plans.length">暂无可预加载的周期计划。</p>
    <template v-if="chosenPlan&&week&&!plansError">
      <p class="pc-offline-week-title"><strong>{{chosenPlan.name}}</strong> · {{week.from}} 至 {{week.to}}</p>
      <ol class="pc-offline-days" aria-label="本周七天">
        <li v-for="(day,index) in days" :key="day.date" :aria-current="day.date===start?'date':undefined">
          <button type="button" :disabled="busy" :aria-label="day.label+' '+day.date" :aria-pressed="day.date===start" :tabindex="day.date===start?0:-1" @click="changeDate(day.date)" @keydown="moveDay($event,index)"><span>{{day.label}}</span><time :datetime="day.date">{{day.date.slice(5)}}</time></button>
        </li>
      </ol>
    </template>
    <p v-if="busy" role="status">{{progress}}</p>
    <p v-if="error" class="error-text" role="alert">{{error}}</p>
    <p v-if="interrupted" class="helper-text">{{interrupted}}</p>
    <p v-if="notice" class="success-text" role="status">{{notice}}</p>
    <div v-if="chosenPlan&&week&&!plansError" class="pc-offline-actions">
      <router-link class="btn" :to="scheduleTarget">打开此日程窗口</router-link>
      <p class="helper-text">打开「{{chosenPlan.name}}」在 {{start}} 所在周的日程。</p>
    </div>
  </section>
  <section class="pc-offline-card" aria-labelledby="offline-actions-title">
    <h2 id="offline-actions-title">离线时可以做什么</h2>
    <dl class="pc-offline-rules">
      <div><dt>查看</dt><dd>打开本机已有快照。换日期、计划或筛选条件时，可能需要另一份缓存。</dd></div>
      <div><dt>先暂存</dt><dd>支持的普通编辑，例如勾选待办，会进入同步队列，联网后到同步中心处理。</dd></div>
      <div><dt>需要联网</dt><dd>AI、计时结算、任务或路线执行、账号安全和备份恢复。</dd></div>
    </dl>
  </section>
  <section class="pc-offline-card" aria-labelledby="offline-inventory-title">
    <header class="pc-offline-inventory-head"><h2 id="offline-inventory-title">缓存明细</h2>
    <div v-if="inventoryStatus==='ready'&&pages>1" class="pc-offline-actions pc-offline-pagination" aria-label="缓存明细分页">
      <span aria-live="polite">第 {{inventoryPage+1}} / {{pages}} 页</span>
      <button class="btn" type="button" :disabled="inventoryPage===0" @click="inventoryPage--">上一页快照</button>
      <button class="btn" type="button" :disabled="inventoryPage>=pages-1" @click="inventoryPage++">下一页快照</button>
    </div></header>
    <p v-if="inventoryStatus==='loading'">正在读取，稍后显示本机快照。</p>
    <p v-else-if="inventoryStatus==='error'">读取失败，可在页首重试。</p>
    <p v-else-if="!entries.length">联网打开需要的页面，或先预加载一周日程。</p>
    <ul v-else class="pc-offline-inventory">
      <li v-for="entry in describedRows" :key="entry.key">
        <div><strong>{{entry.name}}</strong><span v-if="entry.plan" class="pc-offline-plan"> · {{entry.plan}}</span>
          <p v-if="entry.detail">{{entry.detail}}</p>
        </div>
        <small>保存于 {{formatTime(entry.savedAt)}}<br/>到期 {{formatTime(entry.expiresAt)}}</small>
      </li>
    </ul>
    <details class="offline-constraints"><summary>缓存容量与有效期</summary><p>只列当前账号与服务器，最多 100 份查询、总计约 10 MiB。超过 1 MiB 的单份响应不会缓存。</p><p>快照最多保留 7 天。离线身份从最近一次成功验证起有效 24 小时，读取不会续期。退出登录清除业务快照，独立的待同步队列仍保留。</p></details>
  </section>
</div>
<div v-else class="page offline-page"><header class="page-head"><div><h1>离线范围与预加载</h1><p>清楚看到当前设备已保存哪些页面。缓存不是完整备份，不会自动上传草稿或提交队列。</p></div><router-link class="btn" to="/sync">同步中心</router-link></header><p v-if="error" class="error-text" role="alert">{{error}}</p><p v-if="notice" role="status">{{notice}}</p>
  <section class="section"><h2>准备一个日程窗口</h2><p>{{ calendarWeek ? '每次选择一个计划和日期，预加载该日期所在的周一至周日。' : '每次选择一个计划和起始日期，最多读取 7 天。' }}最多 500 项计划任务，休息日同样加载。预加载需要联网，AI、计时与账号安全不进行离线自动重放。</p><form @submit.prevent="preload"><label>预加载计划<select v-model="plan" aria-label="预加载计划" :disabled="busy"><option v-for="item in plans" :key="item.id" :value="item.id">{{item.name}}</option></select></label><label>{{ calendarWeek ? '周内日期' : '日程起始日期' }}<input v-model="start" type="date" required :disabled="busy"/></label><button class="btn primary" :disabled="busy||requiresConnection()||!plan">{{busy?'正在核对并缓存…':'预加载这 7 天'}}</button></form><router-link v-if="plan" class="btn" :to="{path:'/schedule',query:{plan,date:start}}">打开此日程窗口</router-link></section>
  <section class="section"><h2>当前设备缓存</h2><p>只列当前服务器和账号。最多保留 100 份查询、总计约 10 MiB；单份超过 1 MiB 不保存。快照最多保留 7 天，但离线登录身份仍只允许上次成功验证后的 24 小时，读取不会续期。</p><p>切换日期或筛选条件可能需要另一份缓存；本列表不承诺已缓存整套计划或完整路线。退出登录清除业务快照，不清除独立离线队列。</p><button class="btn" :disabled="busy" @click="inspect">刷新缓存清单</button><p>{{entries.length}} 份查询 · {{(entries.reduce((sum,item)=>sum+item.bytes,0)/1024).toFixed(1)}} KiB</p><article v-for="entry in entries" :key="entry.key"><h3>{{labels(entry.url)}}</h3><p v-if="entry.params?.from">日期范围：{{entry.params.from}} 至 {{entry.params.to}}<span v-if="entry.params.page!==undefined"> · 第 {{Number(entry.params.page)+1}} 页</span></p><p v-if="entry.params?.start">复盘周：{{entry.params.start}}</p><small>保存于 {{new Date(entry.savedAt).toLocaleString('zh-CN')}} · 快照到期 {{new Date(entry.expiresAt).toLocaleString('zh-CN')}}</small></article><p v-if="!entries.length">当前还没有可用快照。联网打开需要的页面，或选择上方日程预加载。</p></section>
</div></template>
<style scoped>
.offline-page .section{padding:24px;margin:24px 0}.offline-page form{display:grid;grid-template-columns:1fr 1fr auto;gap:16px;align-items:end;margin:24px 0}.offline-page label{display:grid;gap:8px}.offline-page article{border-top:1px solid var(--line);padding:16px 0}.offline-page article p{overflow-wrap:anywhere}.offline-page small{color:var(--muted)}@media(max-width:700px){.offline-page form{grid-template-columns:minmax(0,1fr)}.offline-page .section{padding:16px}.offline-page input,.offline-page select{min-width:0;max-width:100%}}
.pc-offline .page-head{padding-block:12px}
.pc-offline .btn{text-decoration:none}
.pc-offline-card{min-width:0;margin:0 0 12px;padding:12px 14px;border:1px solid var(--line);background:var(--paper);border-radius:8px}
.pc-offline-card h2,.pc-offline-card p{margin:0}
.pc-offline-card h2+p{margin-top:4px;color:var(--muted)}
.pc-offline-overview{display:grid;grid-template-columns:repeat(2,minmax(0,1fr)) auto;align-items:center;gap:6px 12px;padding-block:8px}
.pc-offline-overview h2{margin-bottom:3px}
.offline-connection{color:var(--blue)}
.offline-connection.disconnected{color:var(--ink)}
.pc-offline-preload form{gap:8px 12px;margin:10px 0}
.pc-offline-preload form>.btn{justify-self:start}
.pc-offline-actions{display:flex;align-items:center;gap:7px 10px;flex-wrap:wrap;margin-top:8px}
.pc-offline-week-title{overflow-wrap:anywhere}
.pc-offline-days{list-style:none;padding:0;margin:6px 0 10px;display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}
.pc-offline-days button{width:100%;display:grid;gap:2px;padding:4px 7px;text-align:left;border:1px solid var(--line);background:var(--paper);color:var(--muted);font-size:.82rem;cursor:pointer}
.pc-offline-days button:is(:hover,[aria-pressed=true]){border-color:var(--blue);color:var(--blue);background:var(--blue-soft)}
.pc-offline-days button[aria-pressed=true]{font-weight:700}
.pc-offline-days button:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.pc-offline-days button:disabled{cursor:not-allowed}
.pc-offline-inventory-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:5px 12px}
.pc-offline-inventory-head .pc-offline-pagination{margin:0}
.pc-offline-plan{color:var(--muted)}
.pc-offline-days time,.pc-offline-pagination{font-variant-numeric:tabular-nums}
.pc-offline-rules,.pc-offline-inventory{margin:7px 0 0;padding:0}
.pc-offline-rules>div,.pc-offline-inventory li{display:grid;gap:4px 12px;padding:7px 0;border-top:1px solid var(--line);min-width:0}
.pc-offline-rules>div{grid-template-columns:5em minmax(0,1fr)}
.pc-offline-rules dt{font-weight:650}.pc-offline-rules dd{margin:0;color:var(--muted)}
.pc-offline-inventory li{grid-template-columns:minmax(0,1fr) auto;overflow-wrap:anywhere}
.offline-constraints{margin-top:10px}
.offline-constraints summary{cursor:pointer;color:var(--blue);font-weight:650}
.offline-constraints p{margin-top:5px}
.pc-offline--star{
 --offline-star-band:#f5edf8;--offline-star-border:#d6c6e4;--offline-star-ink:#513280;--offline-star-accent:#533487;
}
.pc-offline--star .page-head{
 margin-bottom:12px;padding:14px 16px;border:1px solid var(--offline-star-border);
 border-inline-start:3px solid #bc465b;border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--offline-star-band));
}
.pc-offline--star :is(h1,h2,.offline-constraints summary){color:var(--offline-star-ink)}
.pc-offline--star .pc-offline-card{border-color:var(--offline-star-border);border-radius:10px}
.pc-offline--star .pc-offline-overview{background:var(--offline-star-band)}
.pc-offline--star :is(.pc-offline-rules>div,.pc-offline-inventory li){border-color:var(--offline-star-border)}
.pc-offline--star .pc-offline-inventory-head{
 padding:7px 10px;border:1px solid var(--offline-star-border);border-radius:8px;background:var(--offline-star-band);
}
.pc-offline--star .pc-offline-days button{border-color:var(--offline-star-border);border-radius:7px}
.pc-offline--star .btn:not(.primary,.danger,:disabled),
.pc-offline--star .pc-offline-days button[aria-pressed=false]:hover:not(:disabled){color:var(--offline-star-ink);border-color:var(--offline-star-border)}
.pc-offline--star .btn:not(.primary,.danger,:disabled):hover,
.pc-offline--star .pc-offline-days button[aria-pressed=false]:hover:not(:disabled){background:var(--offline-star-band);border-color:var(--offline-star-ink)}
.pc-offline--star .pc-offline-days button[aria-pressed=true],
.pc-offline--star .btn.primary:not(:disabled){background:var(--offline-star-accent);border-color:var(--offline-star-accent);color:#fff}
.pc-offline--star .pc-offline-days button[aria-pressed=true]:hover:not(:disabled),
.pc-offline--star .btn.primary:hover:not(:disabled){background:#43276f;border-color:#43276f}
.pc-offline--star :is(.btn,.pc-offline-days button,summary):focus-visible{outline:2px solid #2557bd;outline-offset:2px}
@media(max-width:700px){
 .pc-offline-overview,.pc-offline-inventory li{grid-template-columns:minmax(0,1fr)}
 .pc-offline-overview>.btn{justify-self:start}
 .pc-offline-days{grid-template-columns:repeat(auto-fit,minmax(60px,1fr))}
}
</style>
