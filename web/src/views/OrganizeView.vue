<script setup lang="ts">
import {computed,nextTick,onMounted,onUnmounted,reactive,ref,useId,watch} from 'vue';
import {api,apiMessage,currentQueueOwner,serverScope} from '@/api/client';
import {requiresConnection} from '@/connectionState';
import {listOperations} from '@/offlineQueue';
import {readPrivateDraft,writePrivateDraft,deletePrivateDraft} from '@/privateDrafts';
import {localDate,shiftDate} from '@/todos';
import RestDaysPicker from '@/components/RestDaysPicker.vue';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import {validPlanDate} from '@/pcPlanFields';
import {usesAndroidPilotLayout,usesWebPilotLayout,usesWorkspaceLayout} from '@/workspaceLayout';
import {provideStarboundFields} from '@/ui-foundation/starboundFields';
import type {PageResponse,Plan,MainlineItem,Todo} from '@/types';
type RouteSummary={id:string;name:string;version:number;paused:boolean;archived:boolean;deletedAt:string|null;total:number;completed:number};
type Preview={checksum:string;tasks:number;stages:number;tags:number;milestones:number;changes:{id:string;title:string;beforeDate:string;afterDate:string;beforeMinutes:number;afterMinutes:number;beforeTag:string|null;afterTag:string|null}[];protectedItems:{id:string;title:string;reason:string}[];warnings:string[]};
type Pending={kind:'copy'|'batch';body:{request:Record<string,unknown>;checksum:string;operationKey:string;confirmed:true}};
const scope=serverScope(),owner=currentQueueOwner()??'';let active=true;onUnmounted(()=>{active=false;});const context=()=>active&&scope===serverScope()&&owner===currentQueueOwner();
const tab=ref('COPY'),error=ref(''),notice=ref(''),busy=ref(false),ready=ref(false),queue=ref(0),plans=ref<Plan[]>([]),routes=ref<PageResponse<RouteSummary>|null>(null),pending=ref<Pending|null>(null);
const routeSearch=ref(''),routeState=ref('ACTIVE'),routePage=ref(0),selectedRoute=ref<RouteSummary|null>(null),steps=ref<PageResponse<MainlineItem>|null>(null),stepSearch=ref(''),stepStatus=ref('ALL'),stepDeleted=ref(false),stepPage=ref(0);
const copy=reactive({kind:'PLAN',sourceId:'',name:'',startDate:localDate(),endDate:shiftDate(localDate(),30),restDays:[] as number[]});
const batch=reactive({planId:'',recurrenceId:'',from:shiftDate(localDate(),1),shiftDays:0,plannedMinutes:'' as number|'',replaceTag:false,tagId:''});
const batches=ref<{recurrenceId:string;title:string;taskCount:number}[]>([]),tags=ref<{id:string;name:string}[]>([]);
const preview=ref<Preview|null>(null),confirmed=ref(false),lastRequest=ref<Record<string,unknown>|null>(null),previewKind=ref<'copy'|'batch'>('copy');
const previewHeading=ref<HTMLElement|null>(null),previewButton=ref<HTMLButtonElement|null>(null);
const history=reactive({from:shiftDate(localDate(),-365),to:localDate(),search:'',status:'ALL',deleted:false,page:0});const todos=ref<PageResponse<Todo>|null>(null);
const expandedTodoNotes=ref(new Set<string>()),noteId=useId();
const noteDetails=computed(()=>new Map((todos.value?.content??[]).map(item=>{
 const original=item.note??'',text=original.trim();
 const lines=text.split(/\r?\n/),visible=Array.from(lines.slice(0,2).join('\n'));
 const long=lines.length>2||visible.length>90;
 return [item.id,{original,hasText:!!text,long,summary:long?visible.slice(0,90).join('').trimEnd()+'…':original}] as const;
})));
function toggleTodoNote(id:string){if(expandedTodoNotes.value.has(id))expandedTodoNotes.value.delete(id);else expandedTodoNotes.value.add(id);}
const locked=computed(()=>busy.value||!!pending.value),canApply=computed(()=>ready.value&&!requiresConnection()&&!queue.value&&!busy.value);
const desk=computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout('/organize')),batchEarliest=shiftDate(localDate(),1);
const starSurfaces=provideStarboundFields(() => usesAndroidPilotLayout('/organize') || usesWebPilotLayout('/organize'));
const placeholder={value:'',label:'请选择'};
const mainTabs=[{value:'COPY',label:'计划复制'},{value:'BATCH',label:'批量调整'},{value:'HISTORY',label:'历史查询'}];
const historyTabs=[{value:'ROUTES',label:'路线与步骤'},{value:'TODOS',label:'待办'}];
const historyTab=ref('ROUTES');
const inHistory=computed(()=>tab.value==='ROUTES'||tab.value==='TODOS');
const stepLabels:Record<string,string>={PENDING:'未开始',IN_PROGRESS:'进行中',RUNNING:'进行中',PAUSED:'已暂停',COMPLETED:'已完成',SKIPPED:'已跳过',CANCELLED:'已取消'};
const reads=reactive({
 plans:{loading:false,error:'',ready:false},routes:{loading:false,error:'',ready:false},
 steps:{loading:false,error:'',ready:false},todos:{loading:false,error:'',ready:false},batch:{loading:false,error:'',ready:false},
});
const appliedRoutes=ref({search:'',state:'ACTIVE'}),appliedSteps=ref({search:'',status:'ALL',deleted:false});
const appliedTodos=ref({from:history.from,to:history.to,search:'',status:'ALL',deleted:false});
const loadingSource=computed(()=>copy.kind==='PLAN'?reads.plans:reads.routes);
const retries:Partial<Record<keyof typeof reads,()=>Promise<void>>>={};
function retryRead(area:keyof typeof reads){return retries[area]?.();}
const pendingTitle=computed(()=>pending.value?.body.request.name??'批量调整');
const pendingNotice=computed(()=>desk.value?'这次提交的结果还未核实。原样重试会沿用同一操作编号。':'请求已保存在当前账号和设备。原样重试会复用同一编号，不重复应用。');
function openTab(value:string){if(locked.value)return;if(value==='HISTORY')tab.value=historyTab.value;else {tab.value=value;if(value==='ROUTES'||value==='TODOS')historyTab.value=value;}}
const copyModes=[{value:'PLAN',label:'周期计划'},{value:'ROUTE',label:'目标路线'}];
const routeStates=[{value:'ACTIVE',label:'未归档（含暂停）'},{value:'PAUSED',label:'暂停中'},{value:'ARCHIVED',label:'已归档'},{value:'TRASH',label:'回收站'}];
const stepStates=[{value:'ALL',label:'全部'},{value:'OPEN',label:'未完成'},{value:'COMPLETED',label:'已完成'}];
const todoStates=[{value:'ALL',label:'全部'},{value:'OPEN',label:'未完成'},{value:'DONE',label:'已完成'}];
const sources=computed(()=>copy.kind==='PLAN'?plans.value:routes.value?.content??[]);
const names=(items:readonly {id:string;name:string}[])=>items.map(({id,name})=>({value:id,label:name}));
const copySources=computed(()=>[placeholder,...names(sources.value)]);
const batchPlans=computed(()=>[placeholder,...names(plans.value)]);
const batchOptions=computed(()=>[placeholder,...batches.value.map(batch=>({value:batch.recurrenceId,label:`${batch.title} · ${batch.taskCount} 项`}))]);
const tagOptions=computed(()=>[{value:'',label:'未分类'},...names(tags.value)]);
function invalidate(){preview.value=null;confirmed.value=false;lastRequest.value=null;}
async function editPreview(){invalidate();await nextTick();previewButton.value?.focus();}
watch([copy,batch],invalidate,{deep:true});watch(tab,()=>{if(!pending.value)invalidate();error.value='';});
async function run(action:()=>Promise<void>){if(busy.value)return;busy.value=true;error.value='';notice.value='';try{await action();}catch(e){if(context())error.value=apiMessage(e);}finally{if(context())busy.value=false;}}
async function read(area:keyof typeof reads,action:()=>Promise<void>){
 const state=reads[area];if(state.loading||!context())return;
 retries[area]=()=>read(area,action);
 state.loading=true;state.error='';if(!desk.value&&!busy.value)error.value='';
 try{await action();if(context())state.ready=true;}
 catch(e){if(context()){state.error=apiMessage(e);if(!desk.value)error.value=state.error;}}
 finally{state.loading=false;}
}
async function loadPlans(){await read('plans',async()=>{const result=(await api.get<Plan[]>('/plans')).data;if(context())plans.value=result;});}
function clearSteps(){selectedRoute.value=null;steps.value=null;stepPage.value=0;reads.steps.error='';reads.steps.ready=false;delete retries.steps;}
async function loadRoutes(page=routePage.value,filters=appliedRoutes.value,clearSelection=false){
 await read('routes',async()=>{
   const result=(await api.get<PageResponse<RouteSummary>>('/organize/routes',{params:{page,size:10,...filters}})).data;
   if(!context())return;routes.value=result;routePage.value=result.page;appliedRoutes.value=filters;
   if(clearSelection||!result.content.some(line=>line.id===selectedRoute.value?.id))clearSteps();
 });
}
async function searchRoutes(){if(locked.value||reads.steps.loading)return;await loadRoutes(0,{search:routeSearch.value,state:routeState.value},true);}
async function moveRoutes(delta:number){if(locked.value||reads.steps.loading)return;await loadRoutes(routePage.value+delta,appliedRoutes.value,true);}
async function selectRoute(row:RouteSummary){
 if(locked.value||reads.steps.loading||reads.routes.loading)return;
 if(selectedRoute.value?.id!==row.id)clearSteps();
 selectedRoute.value=row;await searchSteps();
}
async function loadSteps(page=stepPage.value,filters=appliedSteps.value){
 const line=selectedRoute.value;if(!line)return;
 await read('steps',async()=>{
   const result=(await api.get<PageResponse<MainlineItem>>(`/mainlines/${line.id}/steps/page`,{params:{page,size:10,...filters}})).data;
   if(context()&&selectedRoute.value?.id===line.id){steps.value=result;stepPage.value=result.page;appliedSteps.value=filters;}
 });
}
async function searchSteps(){if(!locked.value&&!reads.routes.loading)await loadSteps(0,{search:stepSearch.value,status:stepStatus.value,deleted:stepDeleted.value});}
async function moveSteps(delta:number){if(!locked.value&&!reads.routes.loading)await loadSteps(stepPage.value+delta);}
async function togglePause(row:RouteSummary){if(reads.routes.loading||reads.steps.loading)return;await run(async()=>{await canStart();await api.put(`/mainlines/${row.id}/paused`,{version:row.version,paused:!row.paused});notice.value=row.paused?'路线已恢复，原阶段、依赖和历史保留。':'路线已暂停，原阶段、依赖和历史保留。';await loadRoutes();if(!reads.routes.error){selectedRoute.value=routes.value?.content.find(line=>line.id===row.id)??null;steps.value=null;await loadSteps(0);}});}
function resetCopySource(){copy.sourceId='';}
function setCopyKind(kind:string){if(kind!==copy.kind){copy.kind=kind;resetCopySource();}}
function chooseSource(){const source=sources.value.find(item=>item.id===copy.sourceId);if(source){copy.name=source.name+'（副本）';if('startDate'in source){copy.startDate=source.startDate;copy.endDate=source.endDate;copy.restDays=[...(source.restDays??[])];}}}
function setCopySource(id:string){if(id!==copy.sourceId){copy.sourceId=id;chooseSource();}}
function setBatchPlan(id:string){if(!locked.value&&!reads.batch.loading&&id!==batch.planId){batch.planId=id;void loadBatch();}}
async function loadBatch(){
  const id=batch.planId;
  batches.value=[];tags.value=[];batch.recurrenceId='';batch.tagId='';reads.batch.error='';reads.batch.ready=false;
  if(!id)return;
  await read('batch',async()=>{
    const [a,b]=await Promise.all([api.get(`/plans/${id}/recurrences`),api.get(`/plans/${id}/tags`)]);
    if(context()&&batch.planId===id){batches.value=a.data;tags.value=b.data;}
  });
}
async function makePreview(kind:'copy'|'batch'){
  await run(async()=>{await canStart();let request:Record<string,unknown>;
    if(desk.value&&kind==='copy'&&copy.kind==='PLAN'&&(!validPlanDate(copy.startDate)||!validPlanDate(copy.endDate,copy.startDate)))throw new Error('请选择有效的副本日期，结束日期不能早于开始日期。');
    if(desk.value&&kind==='batch'&&!validPlanDate(batch.from,batchEarliest))throw new Error('请选择明天或之后的调整起始日期。');
    if(kind==='copy')request={kind:copy.kind,sourceId:copy.sourceId,name:copy.name,startDate:copy.kind==='PLAN'?copy.startDate:null,endDate:copy.kind==='PLAN'?copy.endDate:null,restDaysMask:copy.restDays.reduce((n,d)=>n|(1<<(d-1)),0)};
    else request={...batch,plannedMinutes:batch.plannedMinutes===''?null:Number(batch.plannedMinutes),tagId:batch.tagId||null};
    const data=(await api.post<Preview>(`/organize/${kind}/preview`,request)).data;if(context()){
      preview.value=data;lastRequest.value=request;previewKind.value=kind;confirmed.value=false;
      if(desk.value){await nextTick();previewHeading.value?.focus();}
    }
  });
}
async function canStart(){if(!context())throw new Error('账号或服务器已变化，请重新打开本页。');if(requiresConnection())throw new Error('结构复制和批量编排需要联网，不会加入离线队列。');queue.value=(await listOperations(owner)).length;if(queue.value)throw new Error('当前账号有未同步操作，请先在同步中心处理，避免按旧云端内容编排。');}
async function apply(){await run(async()=>{await canStart();if(!pending.value){if(!preview.value||!lastRequest.value||!confirmed.value)return;const next:Pending={kind:previewKind.value,body:{request:lastRequest.value,checksum:preview.value.checksum,operationKey:crypto.randomUUID(),confirmed:true}};await writePrivateDraft(scope,owner,'organize-pending',next);if(!context())return;pending.value=next;}
    const next=pending.value;if(!next)return;const result=(await api.post<{id:string;changed:number;kind:string}>(`/organize/${next.kind}/apply`,next.body)).data;
    await deletePrivateDraft(scope,owner,'organize-pending');if(!context())return;pending.value=null;invalidate();notice.value=next.kind==='copy'?`结构副本已创建，包含 ${result.changed} 项任务／步骤。请在原模式中打开。`:`已调整 ${result.changed} 项未来实例，历史保持不变。`;await Promise.all([loadPlans(),loadRoutes()]);
  });}
async function resolveConflict(){if(!pending.value||!confirm('放弃此编号的再次提交并重新预览？如上次结果未知，请先原样重试确认，避免重复创建副本。'))return;await run(async()=>{await deletePrivateDraft(scope,owner,'organize-pending');pending.value=null;invalidate();notice.value='已保留表单；请重新预览。';});}
async function loadTodos(page=history.page,filters=appliedTodos.value){await read('todos',async()=>{
  if(desk.value&&(!validPlanDate(filters.from)||!validPlanDate(filters.to,filters.from)))throw new Error('请选择有效的历史日期范围。');
  const result=(await api.get<PageResponse<Todo>>('/todos/page',{params:{...filters,page,size:10}})).data;
  if(context()){todos.value=result;history.page=result.page;appliedTodos.value=filters;expandedTodoNotes.value.clear();}
});}
async function searchTodos(){const {page:_,...filters}=history;await loadTodos(0,filters);}
async function moveTodos(delta:number){await loadTodos(history.page+delta);}
onMounted(()=>run(async()=>{pending.value=await readPrivateDraft<Pending>(scope,owner,'organize-pending')??null;if(pending.value&&!['copy','batch'].includes(pending.value.kind))throw new Error('本机编排记录无效，请保留数据并反馈。');queue.value=(await listOperations(owner)).length;
  await Promise.all([loadPlans(),loadRoutes()]);if(context())ready.value=true;
}));
</script>
<template><div class="page organize-page" :class="{'organize-page--simple':desk,'organize-page--star':starSurfaces}">
  <header class="page-head"><div><h1>编排与历史</h1><p v-if="!desk">复用结构、调整未来节奏，让长期目标按自己的时间推进。</p></div><router-link class="btn organize-sync" to="/sync">查看同步队列</router-link></header>
  <p v-if="error" class="error-text" role="alert">{{error}}</p><p v-if="notice" role="status">{{notice}}</p>
  <p v-if="queue" class="helper-text">当前设备有 {{queue}} 项本地操作。先处理同步，再进行复制或批量调整；不会自动清空队列。</p>
  <p v-if="requiresConnection()" class="helper-text">当前离线。本页编排需要联网；其他已缓存页面仍可按原规则使用。</p>
  <section v-if="pending" class="preview-panel" aria-label="待确认的编排结果"><h2>上次提交结果待确认</h2><p>{{pendingNotice}}</p><p>{{pendingTitle}}</p><div class="button-row"><button class="btn primary" :disabled="busy||requiresConnection()" @click="apply">原样重试确认结果</button><button class="btn" :disabled="busy" @click="resolveConflict">已核对结果，重新预览</button></div></section>
  <nav v-if="desk" class="organize-main-tabs" aria-label="编排功能">
    <button v-for="entry in mainTabs" :key="entry.value" class="btn" type="button" :aria-pressed="entry.value==='HISTORY'?inHistory:tab===entry.value" :disabled="locked" @click="openTab(entry.value)">{{entry.label}}</button>
  </nav>
  <nav v-else class="button-row" aria-label="编排功能"><button v-for="(label,key) in {COPY:'结构复制',BATCH:'未来批量调整',ROUTES:'长路线查询',TODOS:'待办历史'}" :key="key" class="btn" :aria-pressed="tab===key" :disabled="locked" @click="tab=key">{{label}}</button></nav>
  <section v-if="tab==='COPY'" class="section organize-work" aria-labelledby="organize-copy-heading">
    <h2 id="organize-copy-heading">{{desk?'复制计划或路线':'创建一套结构副本'}}</h2>
    <p>{{desk?'保留原结构，另建副本。完成状态、计时和复盘留在原记录。':'原记录保持不变；副本不带完成状态、计时流水或复盘。复制周期计划时，任务和里程碑按起点等距平移。'}}</p>
    <form @submit.prevent="makePreview('copy')">
      <fieldset :disabled="locked">
        <div v-if="desk" class="form-grid organize-copy-fields">
          <ScheduleSelect :model-value="copy.kind" label="复制模式" :options="copyModes" :disabled="locked" @update:model-value="setCopyKind"/>
          <ScheduleSelect :model-value="copy.sourceId" label="来源" :options="copySources" :disabled="locked||loadingSource.loading" @update:model-value="setCopySource"/>
          <label>副本名称<input v-model="copy.name" required maxlength="120"/></label>
        </div>
        <p v-if="desk&&loadingSource.loading" class="helper-text" role="status">正在读取复制来源…</p>
        <div v-else-if="desk&&loadingSource.error" class="organize-read-error"><p role="alert" class="error-text">{{loadingSource.error}}</p><button class="btn" type="button" @click="copy.kind==='PLAN'?loadPlans():retryRead('routes')">重新读取来源</button></div>
        <p v-else-if="desk&&loadingSource.ready&&!sources.length" class="helper-text">当前没有可选来源。</p>
        <div v-if="!desk" class="form-grid">
          <label>复制模式<select aria-label="复制模式" v-model="copy.kind" @change="resetCopySource"><option v-for="option in copyModes" :key="option.value" :value="option.value">{{ option.label }}</option></select></label>
          <label>来源<select aria-label="来源" v-model="copy.sourceId" required @change="chooseSource"><option v-for="option in copySources" :key="option.value" :value="option.value">{{ option.label }}</option></select></label>
        </div>
        <p v-if="copy.kind==='ROUTE'" class="helper-text">{{desk?'来源显示当前查询页中的路线。到「历史查询 → 路线与步骤」可搜索更多。':'可复制当前路线查询页的记录。其他路线请在“长路线查询”中搜索或翻页后再选择。'}}</p>
        <label v-if="!desk">副本名称<input v-model="copy.name" required maxlength="120"/></label>
        <template v-if="copy.kind==='PLAN'">
          <h3 v-if="desk" class="organize-subheading">日期与休息日</h3>
          <p v-if="desk" class="helper-text">修改开始日期时，任务和里程碑会一起平移。</p>
          <div v-if="desk" class="form-grid">
            <ScheduleDatePicker v-model="copy.startDate" label="副本开始日期" :max="copy.endDate" :disabled="locked" required/>
            <ScheduleDatePicker v-model="copy.endDate" label="副本结束日期" :min="copy.startDate" :disabled="locked" required/>
          </div>
          <div v-else class="form-grid"><label>副本开始日期<input v-model="copy.startDate" type="date" required/></label><label>副本结束日期<input v-model="copy.endDate" type="date" required/></label></div>
          <RestDaysPicker v-model="copy.restDays" :wide="desk"/>
        </template>
      </fieldset>
      <button ref="previewButton" class="btn" :class="{primary:!desk||!preview}" :disabled="locked||!canApply||!copy.sourceId||desk&&(loadingSource.loading||!!loadingSource.error||!sources.some(source=>source.id===copy.sourceId))">预览结构复制</button>
    </form>
  </section>
  <section v-if="tab==='BATCH'" class="section organize-work" aria-labelledby="organize-batch-heading"><h2 id="organize-batch-heading">{{desk?'调整未来任务':'只调整未来未开始实例'}}</h2><p>{{desk?'只调整未来且未开始的任务。已执行、已有验收或计时的任务，以及休息日，保持不变。':'已执行、已有验收记录或计时的实例保持不变。不会自动移动休息日，也不会修改更早历史。'}}</p><form @submit.prevent="makePreview('batch')"><fieldset :disabled="locked"><div v-if="desk" class="form-grid"><ScheduleSelect :model-value="batch.planId" @update:model-value="setBatchPlan" label="选择计划" :options="batchPlans" :disabled="locked||reads.plans.loading||reads.batch.loading"/><ScheduleSelect v-model="batch.recurrenceId" label="重复批次" :options="batchOptions" :disabled="locked||!reads.batch.ready||reads.batch.loading||!batches.length"/></div>
    <div v-if="desk" class="organize-batch-state">
      <div v-if="reads.plans.error" class="organize-read-error"><p role="alert" class="error-text">{{reads.plans.error}}</p><button type="button" class="btn" @click="loadPlans">重新读取计划</button></div>
      <p v-else-if="reads.plans.ready&&!plans.length" class="helper-text">目前没有可调整的周期计划。</p>
      <p v-else-if="!batch.planId" class="helper-text">先选一个计划，再选重复批次。</p>
      <p v-else-if="reads.batch.loading" role="status">正在读取重复批次与标签…</p>
      <div v-else-if="reads.batch.error" class="organize-read-error"><p role="alert" class="error-text">{{reads.batch.error}}</p><button type="button" class="btn" @click="loadBatch">重新读取重复批次</button></div>
      <p v-else-if="reads.batch.ready&&!batches.length" class="helper-text">这个计划没有重复批次。</p>
    </div><div v-else class="form-grid"><label>选择计划<select aria-label="选择计划" v-model="batch.planId" required @change="loadBatch"><option value="">请选择</option><option v-for="plan in plans" :key="plan.id" :value="plan.id">{{plan.name}}</option></select></label><label>重复批次<select aria-label="重复批次" v-model="batch.recurrenceId" required><option value="">请选择</option><option v-for="item in batches" :key="item.recurrenceId" :value="item.recurrenceId">{{item.title}} · {{item.taskCount}} 项</option></select></label></div><h3 v-if="desk" class="organize-subheading">时间与时长</h3><div class="form-grid organize-batch-dates"><ScheduleDatePicker v-model="batch.from" label="从此日期起" v-if="desk" :min="batchEarliest" :disabled="locked" required/><label v-else>从此日期起<input v-model="batch.from" type="date" :min="shiftDate(localDate(),1)" required/></label><label>统一平移天数<input v-model.number="batch.shiftDays" type="number" min="-3660" max="3660" required/></label><label>计划分钟（留空保留）<input v-model="batch.plannedMinutes" type="number" min="1" max="1440"/></label></div><div class="organize-tags"><label class="check"><input v-model="batch.replaceTag" type="checkbox"/>同时替换标签</label><template v-if="batch.replaceTag"><ScheduleSelect v-if="desk" v-model="batch.tagId" label="目标标签" :options="tagOptions" :disabled="locked||!reads.batch.ready||reads.batch.loading"/><label v-else>目标标签<select aria-label="目标标签" v-model="batch.tagId"><option value="">未分类</option><option v-for="tag in tags" :key="tag.id" :value="tag.id">{{tag.name}}</option></select></label></template></div></fieldset><button ref="previewButton" class="btn" :class="{primary:!desk||!preview}" :disabled="locked||!canApply||!batch.recurrenceId||reads.batch.loading">预览批量差异</button></form></section>
  <section v-if="preview" class="section preview-panel" aria-label="编排差异预览">
    <h2 ref="previewHeading" :tabindex="desk?-1:undefined">确认前预览</h2>
    <dl v-if="desk" class="organize-preview-overview">
      <div><dt>任务／步骤</dt><dd>{{preview.tasks}}</dd></div><div><dt>阶段</dt><dd>{{preview.stages}}</dd></div>
      <div><dt>标签</dt><dd>{{preview.tags}}</dd></div><div><dt>里程碑</dt><dd>{{preview.milestones}}</dd></div>
    </dl>
    <p v-else>{{preview.tasks}} 项任务／步骤 · {{preview.stages}} 个阶段 · {{preview.tags}} 个标签 · {{preview.milestones}} 个里程碑</p>
    <p v-for="warning in preview.warnings" :key="warning">{{warning}}</p>
    <article v-for="item in preview.changes" :key="item.id" class="difference"><h3>{{item.title}}</h3><div><span>变更前</span><p>{{item.beforeDate}} · {{item.beforeMinutes}} 分钟 · {{tags.find(t=>t.id===item.beforeTag)?.name??'未分类'}}</p></div><div><span>变更后</span><p>{{item.afterDate}} · {{item.afterMinutes}} 分钟 · {{tags.find(t=>t.id===item.afterTag)?.name??'未分类'}}</p></div></article>
    <div v-if="desk&&preview.protectedItems.length" class="organize-preview-protected">
      <h3>以下记录保持不变</h3>
      <ul><li v-for="item in preview.protectedItems" :key="item.id">{{item.title}}：{{item.reason}}</li></ul>
    </div>
    <template v-else-if="!desk"><h3 v-if="preview.protectedItems.length">以下记录保持不变</h3><p v-for="item in preview.protectedItems" :key="item.id">{{item.title}}：{{item.reason}}</p></template>
    <div :class="desk?'organize-preview-confirm':undefined">
      <label class="check"><input v-model="confirmed" type="checkbox" :disabled="locked"/>我已核对预览，确认应用以上变更。</label>
      <div :class="desk?'button-row':undefined">
        <button v-if="desk" class="btn" type="button" :disabled="locked" @click="editPreview">返回修改</button>
        <button class="btn primary" :disabled="!confirmed||locked||!canApply" @click="apply">{{previewKind==='copy'?'确认创建副本':'确认应用批量调整'}}</button>
      </div>
    </div>
  </section>
  <nav v-if="desk&&inHistory" class="organize-history-tabs" aria-label="历史分类">
    <button v-for="entry in historyTabs" :key="entry.value" class="btn" type="button" :aria-pressed="tab===entry.value" :disabled="locked" @click="openTab(entry.value)">{{entry.label}}</button>
  </nav>
  <section v-if="tab==='ROUTES'" class="section organize-history" aria-labelledby="organize-routes-heading"><h2 id="organize-routes-heading">{{desk?'查询路线':'长路线查询'}}</h2><p v-if="!desk">按服务器分页读取，不一次下载全部路线内容。依赖解锁仍依据服务端完整关系判断。</p><form class="form-grid organize-route-filters" @submit.prevent="searchRoutes"><label>搜索路线<input v-model="routeSearch" maxlength="120"/></label><ScheduleSelect v-if="desk" v-model="routeState" label="路线状态" :options="routeStates" :disabled="busy||reads.routes.loading"/><label v-else>路线状态<select aria-label="路线状态" v-model="routeState"><option value="ACTIVE">未归档（含暂停）</option><option value="PAUSED">暂停中</option><option value="ARCHIVED">已归档</option><option value="TRASH">回收站</option></select></label><button class="btn" :disabled="busy||reads.routes.loading||reads.steps.loading">查询路线</button></form>
    <div v-show="desk" class="organize-result-head"><h3>路线结果</h3><div id="organize-route-pages"></div></div>
    <p v-if="desk&&reads.routes.loading" role="status">正在查询路线…</p>
    <div v-if="desk&&reads.routes.error" class="organize-read-error"><p class="error-text" role="alert">{{reads.routes.error}}</p><button type="button" class="btn" @click="retryRead('routes')">重试路线查询</button></div>
    <article v-for="line in routes?.content??[]" :key="line.id" class="record-row"><div><h3>{{line.name}}</h3><p>{{line.completed}} / {{line.total}} 已完成 · {{line.paused?'路线暂停中':'路线未暂停'}}</p></div><div class="button-row"><button class="btn" :disabled="busy||reads.routes.loading||reads.steps.loading||!!line.deletedAt" :aria-pressed="desk?selectedRoute?.id===line.id:undefined" @click="selectRoute(line)">查看步骤</button><button v-if="!line.archived&&!line.deletedAt" class="btn" :disabled="locked||reads.routes.loading||reads.steps.loading||requiresConnection()||!!queue" @click="togglePause(line)">{{line.paused?'恢复路线':'暂停路线'}}</button><router-link v-if="!line.archived&&!line.deletedAt" class="btn" :to="{path:'/mainlines',query:{line:line.id}}">编辑结构</router-link></div></article><p v-if="routes&&!routes.totalElements&&(!desk||!reads.routes.loading&&!reads.routes.error)">没有匹配的路线。</p><Teleport defer to="#organize-route-pages" :disabled="!desk"><div v-if="routes" class="pagination-bar"><span><template v-if="routes.totalPages>1">第 {{routePage+1}} 页 · </template>共 {{routes.totalElements}} 条路线</span><template v-if="routes.totalPages>1"><button class="btn" :disabled="busy||reads.routes.loading||reads.steps.loading||routePage===0" @click="moveRoutes(-1)">上一页路线</button><button class="btn" :disabled="busy||reads.routes.loading||reads.steps.loading||routePage+1>=routes.totalPages" @click="moveRoutes(1)">下一页路线</button></template></div></Teleport>
    <section v-if="selectedRoute" class="steps-panel" aria-label="分页步骤"><h3>{{selectedRoute.name}} · 步骤</h3><form class="form-grid organize-step-filters" @submit.prevent="searchSteps"><label>搜索步骤<input v-model="stepSearch" maxlength="180"/></label><ScheduleSelect v-if="desk" v-model="stepStatus" label="步骤状态" :options="stepStates" :disabled="busy||reads.steps.loading"/><label v-else>步骤状态<select aria-label="步骤状态" v-model="stepStatus"><option value="ALL">全部</option><option value="OPEN">未完成</option><option value="COMPLETED">已完成</option></select></label><label class="check"><input v-model="stepDeleted" type="checkbox"/>只看已删除步骤</label><button class="btn" :disabled="busy||reads.steps.loading||reads.routes.loading">查询步骤</button></form>
      <div v-show="desk" class="organize-result-head"><h4>步骤结果</h4><div id="organize-step-pages"></div></div>
      <p v-if="desk&&reads.steps.loading" role="status">正在查询步骤…</p>
      <div v-if="desk&&reads.steps.error" class="organize-read-error"><p class="error-text" role="alert">{{reads.steps.error}}</p><button type="button" class="btn" @click="retryRead('steps')">重试步骤查询</button></div>
      <article v-for="item in steps?.content??[]" :key="item.id" class="record-row"><div><h4>{{item.title}}</h4><p>{{item.description}}</p><small>{{desk?(stepLabels[item.status]??'状态未知'):item.status}} · {{item.accumulatedSeconds}} 秒 · {{item.unlocked?'前置条件已满足':'暂不可开始'}}</small></div></article><p v-if="desk&&steps&&!steps.totalElements&&!reads.steps.loading&&!reads.steps.error">没有匹配的步骤。</p><Teleport defer to="#organize-step-pages" :disabled="!desk"><div v-if="steps" class="pagination-bar"><span><template v-if="steps.totalPages>1">第 {{stepPage+1}} 页 · </template>共 {{steps.totalElements}} 个步骤</span><template v-if="steps.totalPages>1"><button class="btn" :disabled="busy||reads.steps.loading||reads.routes.loading||stepPage===0" @click="moveSteps(-1)">上一页步骤</button><button class="btn" :disabled="busy||reads.steps.loading||reads.routes.loading||stepPage+1>=steps.totalPages" @click="moveSteps(1)">下一页步骤</button></template></div></Teleport></section>
  </section>
  <section v-if="tab==='TODOS'" class="section organize-history" aria-labelledby="organize-todo-heading"><h2 id="organize-todo-heading">{{desk?'查询待办':'待办历史'}}</h2><p v-if="!desk">查询更长日期范围的待办和回收站，每次从服务器读取 10 项。</p><form class="form-grid organize-todo-filters" @submit.prevent="searchTodos"><template v-if="desk"><ScheduleDatePicker v-model="history.from" label="历史开始日期" :max="history.to" :disabled="busy" required/><ScheduleDatePicker v-model="history.to" label="历史结束日期" :min="history.from" :disabled="busy" required/></template><template v-else><label>历史开始日期<input v-model="history.from" type="date" required/></label><label>历史结束日期<input v-model="history.to" type="date" required/></label></template><label>历史关键词<input v-model="history.search" maxlength="180"/></label><ScheduleSelect v-if="desk" v-model="history.status" label="历史状态" :options="todoStates" :disabled="busy"/><label v-else>历史状态<select aria-label="历史状态" v-model="history.status"><option value="ALL">全部</option><option value="OPEN">未完成</option><option value="DONE">已完成</option></select></label><label class="check"><input v-model="history.deleted" type="checkbox"/>只看待办回收站</label><button class="btn" :disabled="busy||reads.todos.loading||requiresConnection()">查询待办历史</button></form>
    <div v-show="desk" class="organize-result-head"><h3>待办结果</h3><div id="organize-todo-pages"></div></div>
    <p v-if="desk&&reads.todos.loading" role="status">正在查询待办…</p>
    <div v-if="desk&&reads.todos.error" class="organize-read-error"><p class="error-text" role="alert">{{reads.todos.error}}</p><button type="button" class="btn" :disabled="requiresConnection()" @click="retryRead('todos')">重试待办查询</button></div>
    <p v-else-if="desk&&!todos&&!reads.todos.loading" class="helper-text">选择日期范围后查询待办。</p>
    <article v-for="item in todos?.content??[]" :key="item.id" class="record-row organize-todo-row"><div><h3>{{item.title}}</h3>
      <p v-if="!desk">{{item.note}}</p>
      <template v-else-if="noteDetails.get(item.id)?.hasText">
        <p :id="noteId+'-'+item.id">{{expandedTodoNotes.has(item.id)?noteDetails.get(item.id)?.original:noteDetails.get(item.id)?.summary}}</p>
        <button v-if="noteDetails.get(item.id)?.long" class="btn organize-note-toggle" type="button" :aria-expanded="expandedTodoNotes.has(item.id)" :aria-controls="noteId+'-'+item.id" @click="toggleTodoNote(item.id)">{{expandedTodoNotes.has(item.id)?'收起备注':'展开备注'}}</button>
      </template>
      <small>{{item.dueDate}} · {{item.done?'已完成':'未完成'}}</small></div><router-link class="btn organize-todo-link" :to="{path:'/todos',query:{date:item.dueDate,focus:item.id}}">返回当天待办</router-link></article><p v-if="todos&&!todos.totalElements&&(!desk||!reads.todos.loading&&!reads.todos.error)">没有匹配的待办。</p><Teleport defer to="#organize-todo-pages" :disabled="!desk"><div v-if="todos" class="pagination-bar"><span><template v-if="todos.totalPages>1">第 {{history.page+1}} 页 · </template>共 {{todos.totalElements}} 项</span><template v-if="todos.totalPages>1"><button class="btn" :disabled="busy||reads.todos.loading||history.page===0" @click="moveTodos(-1)">上一页待办</button><button class="btn" :disabled="busy||reads.todos.loading||history.page+1>=todos.totalPages" @click="moveTodos(1)">下一页待办</button></template></div></Teleport></section>
</div></template>
<style scoped>
.organize-page--simple .organize-sync{display:inline-flex;align-items:center;justify-content:center;text-align:center;text-decoration:none}
.organize-page--simple .rest-days--wide{gap:0;padding:12px;border:1px solid var(--line-strong)}
.organize-page>.button-row{margin-bottom:24px}.organize-page [aria-pressed=true]{background:#002fa7;color:#fff}.organize-page .section{padding:24px;margin-bottom:24px}.organize-page form,.organize-page fieldset{display:grid;gap:18px}.organize-page fieldset{border:0;padding:0;min-width:0}.organize-page label{display:grid;gap:8px}.organize-page .check{display:flex;align-items:center;gap:10px}.organize-page input[type=checkbox]{width:20px;height:20px;min-height:20px;flex:0 0 20px;accent-color:#002fa7}.preview-panel{border:1px solid #002fa7;padding:24px;background:#f7f7f8;margin-bottom:24px}.difference{border-top:1px solid #d8d8df;padding:20px 0;display:grid;grid-template-columns:1fr 1fr;gap:12px}.difference h3{grid-column:1/-1}.difference span{color:#002fa7;font-weight:700}.record-row{padding:20px 0;border-bottom:1px solid #d8d8df;display:flex;gap:18px;justify-content:space-between;align-items:center}.record-row>div{min-width:0}.record-row p{white-space:pre-wrap;overflow-wrap:anywhere}.steps-panel{margin-top:32px;border-top:1px solid #d8d8df;padding-top:24px}.organize-page h3,.organize-page h4{overflow-wrap:anywhere}.organize-page .pagination-bar{flex-wrap:wrap;gap:12px}
@media(max-width:700px){.organize-page .section,.preview-panel{padding:16px}.record-row{display:grid}.difference{grid-template-columns:minmax(0,1fr)}.organize-page>.button-row .btn{flex:1 1 40%}.organize-page .form-grid{grid-template-columns:minmax(0,1fr)}.organize-page .btn{white-space:normal}.organize-page input,.organize-page select{min-width:0;max-width:100%}}
.organize-page--simple .page-head{padding-block:12px 14px}
.organize-main-tabs,.organize-history-tabs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.organize-history-tabs{padding:0 0 8px;border-bottom:1px solid var(--line)}
.organize-page--simple :is(.organize-main-tabs,.organize-history-tabs,.record-row) button[aria-pressed=true]{color:var(--blue);border-color:var(--blue);background:var(--blue-soft);font-weight:700}
.organize-page--simple :is(.section,.preview-panel){padding:16px;margin:0 0 12px;min-width:0;border-radius:8px}
.organize-page--simple :is(h2,h3,h4,p){margin:0}
.organize-page--simple :is(h2,h3,h4)+p{margin-top:5px;color:var(--muted)}
.organize-page--simple :is(.section,.preview-panel)>form{margin-top:13px}
.organize-page--simple :is(form,fieldset){gap:10px}
.organize-page--simple .form-grid{align-items:end;gap:8px 12px}
.organize-page--simple :is(.organize-copy-fields,.organize-batch-dates){grid-template-columns:repeat(3,minmax(0,1fr))}
.organize-page--simple label:not(.check){font-size:.84rem;gap:6px;color:var(--muted);font-weight:650}
.organize-page--simple label>input:not([type=checkbox]){min-width:0;min-height:42px;width:100%}
.organize-page--simple form>.btn{justify-self:start}
.organize-page--simple .organize-subheading{padding-top:10px;margin-top:2px;border-top:1px solid var(--line)}
.organize-page--simple .organize-tags{display:flex;align-items:end;gap:10px;flex-wrap:wrap}
.organize-page--simple .organize-tags :deep(.schedule-select){min-width:min(210px,100%)}
.organize-page--simple .organize-batch-state:empty{display:none}
.organize-page--simple .preview-panel .button-row,.organize-page--simple .preview-panel>.btn{margin-top:10px}
.organize-page--simple .preview-panel p+p,.organize-page--simple .preview-panel .difference{margin-top:6px}
.organize-page--simple .preview-panel .check{margin-top:8px}
.organize-page--simple .difference{padding:9px 0;gap:6px 12px}
.organize-result-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;border-block:1px solid var(--line);padding:8px 0;margin:12px 0 4px}
.organize-page--simple .pagination-bar{display:flex;gap:6px;align-items:center;margin:0;padding:0;border:0}
.organize-page--simple .pagination-bar span{font-variant-numeric:tabular-nums;color:var(--muted)}
.organize-page--simple .record-row{padding:9px 0;gap:8px 12px}
.organize-page--simple .record-row .button-row{flex-wrap:wrap}
.organize-page--simple .record-row a{text-decoration:none}
.organize-page--simple .organize-todo-row{display:grid;grid-template-columns:minmax(0,1fr) max-content}
.organize-page--simple .organize-todo-link{justify-self:end;white-space:nowrap}
.organize-page--simple .organize-work,.organize-page--simple .organize-history{padding:12px 14px}
.organize-page--simple :is(.organize-work,.organize-history)>form{margin-top:9px}
.organize-page--simple .organize-work :is(form,fieldset){gap:8px}
.organize-page--simple .organize-work .organize-subheading{padding-top:7px;margin:0}
.organize-page--simple :is(.organize-work,.organize-history) :is(label>input:not([type=checkbox]),:deep(.select-trigger),:deep(.calendar-trigger)){min-height:38px}
.organize-page--simple .organize-work :deep(.rest-days--wide){padding:7px 9px}
.organize-page--simple :is(.organize-route-filters,.organize-step-filters,.organize-todo-filters){gap:6px 10px}
.organize-page--simple .organize-history .check{align-self:center;margin:0}
.organize-page--simple .organize-history .organize-result-head{margin-top:9px}
.organize-page--simple .preview-panel{scroll-margin-top:84px}
.organize-page--simple .preview-panel h2{scroll-margin-top:84px}
.organize-preview-overview{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin:9px 0;border-block:1px solid var(--line)}
.organize-preview-overview div{padding:6px 10px}
.organize-preview-overview div+div{border-inline-start:1px solid var(--line)}
.organize-preview-overview dt{color:var(--muted);font-size:.83rem}
.organize-preview-overview dd{margin:0;font-weight:700;color:var(--blue);font-variant-numeric:tabular-nums}
.organize-preview-protected,.organize-preview-confirm{border-top:1px solid var(--line);padding-top:8px;margin-top:8px}
.organize-preview-protected ul{margin:5px 0 0;padding-inline-start:1.2em;overflow-wrap:anywhere}
.organize-preview-confirm{display:flex;align-items:center;justify-content:space-between;gap:8px 12px;flex-wrap:wrap}
.organize-page--simple .organize-preview-confirm .button-row,.organize-page--simple .organize-preview-confirm .check{margin:0}
.organize-page--simple .organize-preview-confirm .button-row{flex-wrap:wrap}
.organize-page--simple .organize-todo-row small{display:block;margin-top:4px}
.organize-page--simple .organize-note-toggle{min-height:32px;margin-top:4px;padding:3px 8px}
.organize-page--simple .organize-note-toggle:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
@media(min-width:1120px){
 .organize-page--simple .organize-route-filters{grid-template-columns:minmax(0,1fr) minmax(0,180px) auto}
 .organize-page--simple .organize-step-filters{grid-template-columns:minmax(0,1fr) minmax(0,160px) auto auto}
 .organize-page--simple .organize-todo-filters{grid-template-columns:repeat(2,minmax(116px,1fr)) minmax(0,1.2fr) minmax(110px,.8fr) auto auto}
}
@media(max-width:520px){
 .organize-page--simple .organize-work,.organize-page--simple .organize-history{padding:10px 12px}
 .organize-preview-overview{grid-template-columns:repeat(2,minmax(0,1fr))}
 .organize-preview-overview div:nth-child(3){border-inline-start:0}
 .organize-preview-overview div:nth-child(n+3){border-top:1px solid var(--line)}
}
.organize-page--simple .steps-panel{padding-top:12px;margin-top:16px}
.organize-page--simple .steps-panel form{margin-top:8px}
.organize-read-error{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:4px 0}
@media(max-width:800px){.organize-page--simple .record-row{display:grid;grid-template-columns:minmax(0,1fr)}}
@media(max-width:800px){.organize-page--simple .organize-todo-link{justify-self:start;max-inline-size:100%;white-space:normal}}
@media(max-width:700px){.organize-page--simple :is(.organize-copy-fields,.organize-batch-dates){grid-template-columns:minmax(0,1fr)}}
.organize-page--star{
 --organize-star-band:#f5edf8;--organize-star-border:#d6c6e4;--organize-star-ink:#513280;--organize-star-accent:#533487;
}
.organize-page--star .page-head{
 margin-bottom:12px;padding:14px 16px;border:1px solid var(--organize-star-border);
 border-inline-start:3px solid #bc465b;border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--organize-star-band));
}
.organize-page--star :is(h1,h2,.organize-subheading,.organize-result-head h3,.organize-result-head h4,.organize-preview-overview dd,.difference span){color:var(--organize-star-ink)}
.organize-page--star :is(.organize-work,.organize-history,.preview-panel){background:var(--paper);border:1px solid var(--organize-star-border);border-radius:10px}
.organize-page--star :is(.organize-history-tabs,.organize-subheading,.organize-preview-overview,.organize-preview-overview>div,.difference,.record-row,.steps-panel,.organize-preview-protected,.organize-preview-confirm){border-color:var(--organize-star-border)}
.organize-page--star :is(.organize-route-filters,.organize-step-filters,.organize-todo-filters,.organize-result-head,.organize-preview-overview){background:var(--organize-star-band);border:1px solid var(--organize-star-border);border-radius:8px}
.organize-page--star :is(.organize-route-filters,.organize-step-filters,.organize-todo-filters,.organize-result-head){padding:8px 10px}
.organize-page--star label>input:not([type=checkbox]){background:var(--paper);border-color:var(--organize-star-border);color:var(--ink)}
.organize-page--star input[type=checkbox]{accent-color:var(--organize-star-accent)}
.organize-page--star .btn:not(.primary,.danger,:disabled,[aria-pressed=true]){color:var(--organize-star-ink);border-color:var(--organize-star-border);background:var(--paper)}
.organize-page--star .btn:not(.primary,.danger,:disabled,[aria-pressed=true]):hover{background:var(--organize-star-band);border-color:var(--organize-star-ink)}
.organize-page--star :is(.organize-main-tabs,.organize-history-tabs,.record-row) .btn[aria-pressed=true],
.organize-page--star .btn.primary:not(.danger,:disabled){color:#fff;background:var(--organize-star-accent);border-color:var(--organize-star-accent)}
.organize-page--star :is(.organize-main-tabs,.organize-history-tabs,.record-row) .btn[aria-pressed=true]:hover:not(:disabled),
.organize-page--star .btn.primary:not(.danger,:disabled):hover{background:#43276f;border-color:#43276f}
.organize-page--star :is(.btn,input):focus-visible{outline:2px solid #2557bd;outline-offset:2px}
</style>
