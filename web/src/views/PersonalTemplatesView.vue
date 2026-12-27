<script setup lang="ts">
import {computed,nextTick,onMounted,onUnmounted,reactive,ref,watch} from 'vue';
import {onBeforeRouteLeave,useRoute} from 'vue-router';
import {api,apiMessage,currentQueueOwner,serverScope} from '@/api/client';
import {requiresConnection} from '@/connectionState';
import {listOperations,onQueueChange} from '@/offlineQueue';
import {readPrivateDraft,writePrivateDraft,deletePrivateDraft} from '@/privateDrafts';
import {templatePending,type PersonalTemplate,type TemplatePreview,type TemplatePending,type TemplateResult} from '@/personalTemplates';
import type {PageResponse} from '@/types';
import RestDaysPicker from '@/components/RestDaysPicker.vue';
import TemplateStructurePreview from '@/components/TemplateStructurePreview.vue';
import {localDate} from '@/todos';
import {supportsPersonalTemplates} from '@/helpModel';
import {validPlanDate} from '@/pcPlanFields';
import {usesAndroidPilotLayout,usesWebPilotLayout,usesWorkspaceLayout} from '@/workspaceLayout';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import PlanGrowText from '@/components/PlanGrowText.vue';
import PlanTagPill from '@/components/PlanTagPill.vue';
import {provideStarboundFields} from '@/ui-foundation/starboundFields';
const supported=ref<boolean|null>(null);
const desk=computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout('/templates'));
const starSurfaces=provideStarboundFields(() => usesAndroidPilotLayout('/templates') || usesWebPilotLayout('/templates'));
const route=useRoute(),owner=currentQueueOwner()??'',scope=serverScope();let active=true,stopQueue:(()=>void)|undefined;
const inContext=()=>active&&owner===currentQueueOwner()&&scope===serverScope();
const filters=reactive({search:'',kind:'ALL',category:'',favorite:false}),page=ref(0),list=ref<PageResponse<PersonalTemplate>|null>(null),selected=ref<PersonalTemplate|null>(null);
const displaySize=6,batchSize=12,displayPage=ref(0),appliedFilters=ref({...filters});
const displayTotalPages=computed(()=>Math.ceil((list.value?.totalElements??0)/displaySize));
const visibleTemplates=computed(()=>{
 const batch=list.value;if(!batch)return [];
 if(!desk.value)return batch.content;
 const start=displayPage.value*displaySize-batch.page*batchSize;
 return batch.content.slice(start,start+displaySize);
});
const library=ref<HTMLElement>(),pinnable=ref(false);
const error=ref(''),notice=ref(''),busy=ref(false),ready=ref(false),queue=ref<number|null>(null),localError=ref('');
const form=reactive({source:'PLAN',sourceId:'',name:'',description:'',category:'',favorite:false,replace:false}),sources=ref<{id:string;name:string}[]>([]);
const sourcePage=ref(0),sourceSearch=ref(''),sourcePages=ref(0);
const edit=reactive({name:'',description:'',category:'',favorite:false}),use=reactive({name:'',startDate:localDate(),endDate:localDate(),restDays:[] as number[]});
const preview=ref<TemplatePreview|null>(null),previewMode=ref<'capture'|'use'>('capture'),confirmed=ref(false),pending=ref<TemplatePending|null>(null);
const result=ref<TemplateResult|null>(null),dirtyEdit=ref(false);
const panel=ref<'browse'|'capture'|'edit'|'use'>('browse');
const selectionHeading=ref<HTMLElement>(),captureHeading=ref<HTMLElement>(),editHeading=ref<HTMLElement>(),useHeading=ref<HTMLElement>(),previewHeading=ref<HTMLElement>();
const filterOptions=[{value:'ALL',label:'全部'},{value:'PLAN',label:'周期计划'},{value:'ROUTE',label:'目标路线'}];
const sourceKinds=[{value:'PLAN',label:'本人周期计划'},{value:'ROUTE',label:'本人目标路线'},{value:'AI_DRAFT',label:'本人已保存 AI 草稿'}];
const sourceOptions=computed(()=>{
  const options=sources.value.map(({id,name})=>({value:id,label:name}));
  if(form.sourceId&&!options.some(x=>x.value===form.sourceId))options.unshift({value:form.sourceId,label:'先前所选（不在当前列表）'});
  return options;
});
const loadedSource=ref('');
const queried=ref(false),filteredList=ref(false);
const locked=computed(()=>busy.value||!!pending.value),canWrite=computed(()=>ready.value&&!requiresConnection()&&queue.value===0&&!localError.value);
const validUse=computed(()=>!!use.name.trim()&&(selected.value?.kind!=='PLAN'||(validPlanDate(use.startDate)&&validPlanDate(use.endDate,use.startDate))));
const typeName=(kind:string)=>kind==='PLAN'?'周期计划':'目标路线';
const typeColor=(kind:string)=>kind==='PLAN'?'#002FA7':'#0E7490';
function focusSection(target:typeof selectionHeading,scroll=true){void nextTick(()=>{const el=target.value;if(!el)return;el.focus({preventScroll:true});if(scroll)el.scrollIntoView({block:matchMedia('(max-width: 880px)').matches?'start':'nearest'});});}
function showPanel(value:typeof panel.value){
  if(locked.value)return;
  panel.value=value;preview.value=null;confirmed.value=false;
  if(value==='capture'){
    if(!form.replace||!selected.value)form.replace=false;
    focusSection(captureHeading);
    if(loadedSource.value!==form.source)void run(()=>loadSources(true));
  }else if(value==='edit')focusSection(editHeading);
  else if(value==='use')focusSection(useHeading);
  else if(selected.value)focusSection(selectionHeading);
}
function openCapture(replace=false){if(locked.value)return;form.replace=replace;showPanel('capture');}
function selectSource(value:string){if(value===form.source)return;form.source=value;sourcePage.value=0;sourceSearch.value='';void run(()=>loadSources());}
async function run(action:()=>Promise<void>){if(busy.value)return;busy.value=true;error.value='';try{await action();}catch(e){if(inContext())error.value=apiMessage(e);}finally{busy.value=false;}}
const fetchTemplates=async (query:typeof appliedFilters.value,batch:number)=>(await api.get<PageResponse<PersonalTemplate>>('/structure-templates',{params:{...query,page:batch}})).data;
function publishList(response:PageResponse<PersonalTemplate>,query:typeof appliedFilters.value){
 list.value=response;queried.value=true;
 filteredList.value=!!(query.search.trim()||query.category.trim()||query.kind!=='ALL'||query.favorite);
}
async function loadDesktop(target=displayPage.value,query=appliedFilters.value,reuseBatch=false){
 const serverPage=(display:number)=>Math.floor(display*displaySize/batchSize);
 let response=list.value&&reuseBatch&&list.value.page===serverPage(target)?list.value:await fetchTemplates(query,serverPage(target));
 if(!inContext())return;
 // Deletion (including from another device) can leave a previously valid page empty.
 while(target>Math.max(0,Math.ceil(response.totalElements/displaySize)-1)){
   target=Math.max(0,Math.ceil(response.totalElements/displaySize)-1);
   if(response.page!==serverPage(target))response=await fetchTemplates(query,serverPage(target));
   if(!inContext())return;
 }
 publishList(response,query);displayPage.value=target;appliedFilters.value=query;
}
async function load(){
 if(desk.value){await loadDesktop();return;}
 const query={...filters},response=await fetchTemplates(query,page.value);
 if(inContext())publishList(response,query);
}
function submitFilters(){
 if(desk.value)void run(()=>loadDesktop(0,{...filters}));
 else{page.value=0;void run(load);}
}
function turnPage(difference:number){
 if(busy.value||!list.value)return;
 if(!desk.value){page.value+=difference;void run(load);return;}
 const target=displayPage.value+difference;
 if(target>=0&&target<displayTotalPages.value)void run(()=>loadDesktop(target,appliedFilters.value,true));
}
function measureLibrary(){pinnable.value=!!library.value&&library.value.offsetHeight+104<=window.innerHeight;}
watch([library,desk],([el,simple],_,onCleanup)=>{
 if(!el||!simple)return;
 const observer=new ResizeObserver(measureLibrary);observer.observe(el);
 window.addEventListener('resize',measureLibrary);measureLibrary();
 onCleanup(()=>{observer.disconnect();window.removeEventListener('resize',measureLibrary);});
},{flush:'post'});
async function loadSources(keepId=false){const source=form.source;if(!keepId)form.sourceId='';sources.value=[];loadedSource.value='';const rows=(await api.get(source==='PLAN'?'/plans':source==='ROUTE'?'/organize/routes':'/ai/saved-drafts',{params:source==='ROUTE'?{page:sourcePage.value,size:20,state:'ACTIVE',search:sourceSearch.value}:undefined})).data; if(inContext()&&form.source===source){sources.value=(source==='ROUTE'?rows.content:rows).map((x:{id:string;name:string})=>({id:x.id,name:x.name}));sourcePages.value=source==='ROUTE'?rows.totalPages:1;loadedSource.value=source;}}
const captureRequest=()=>({source:form.source,sourceId:form.sourceId,name:form.name,description:form.description,category:form.category,favorite:form.favorite,targetId:form.replace?selected.value?.id??null:null,version:form.replace?selected.value?.version??null:null});
const useRequest=()=>({name:use.name,startDate:selected.value?.kind==='PLAN'?use.startDate:null,endDate:selected.value?.kind==='PLAN'?use.endDate:null,restDaysMask:selected.value?.kind==='PLAN'?use.restDays.reduce((m,n)=>m|(1<<(n-1)),0):null,version:selected.value?.version});
async function readSelection(id:string,focus:boolean){
 const e=(await api.get<PersonalTemplate>('/structure-templates/'+id)).data;if(!inContext())return;
 selected.value=e;Object.assign(edit,{name:e.name,description:e.description,category:e.category,favorite:e.favorite});dirtyEdit.value=false;
 use.name=e.name+'（新副本）';use.startDate=localDate();
 const p=e.blueprint?.parent;const days=p&&e.kind==='PLAN'?Math.max(0,Math.round((Date.parse(String(p.end_date))-Date.parse(String(p.start_date)))/86400000)):0;
 use.endDate=new Date(Date.parse(use.startDate+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);
 use.restDays=Array.from({length:7},(_,i)=>i+1).filter(day=>Number(p?.rest_days_mask??0)&(1<<(day-1)));preview.value=null;confirmed.value=false;
 if(desk.value){panel.value='browse';form.replace=false;if(focus)focusSection(selectionHeading,matchMedia('(max-width: 880px)').matches);}
}
async function choose(id:string,focus=true){if(locked.value)return;if(dirtyEdit.value&&!confirm('模板资料尚未保存，放弃本次资料编辑并读取其他模板？'))return;await run(()=>readSelection(id,focus));}
async function makePreview(mode:'capture'|'use'){if(!canWrite.value||locked.value||desk.value&&(mode==='capture'?(!form.sourceId||!form.name.trim()||loadedSource.value!==form.source):!validUse.value))return;await run(async()=>{confirmed.value=false;result.value=null;preview.value=null;const value=(await api.post<TemplatePreview>(mode==='capture'?'/structure-templates/capture/preview':`/structure-templates/${selected.value!.id}/preview`,mode==='capture'?captureRequest():useRequest())).data;if(inContext()){previewMode.value=mode;preview.value=value;if(desk.value)focusSection(previewHeading);}});}
async function apply(){if(!canWrite.value||busy.value||!pending.value&&(!preview.value||!confirmed.value))return;await run(async()=>{
 if(!pending.value){const value:TemplatePending={schemaVersion:1,url:previewMode.value==='capture'?'/structure-templates/capture':`/structure-templates/${selected.value!.id}/apply`,body:{request:previewMode.value==='capture'?captureRequest():useRequest(),checksum:preview.value!.checksum,operationKey:crypto.randomUUID(),confirmed:true}};await writePrivateDraft(scope,owner,'template-pending',value);pending.value=value;}
 const value=(await api.post<TemplateResult>(pending.value.url,pending.value.body)).data;if(!inContext())return;result.value=value;await deletePrivateDraft(scope,owner,'template-pending');pending.value=null;preview.value=null;confirmed.value=false;notice.value='已完成；原对象、已有副本和同步队列未被修改。';
 if(desk.value&&value.path.startsWith('/templates')&&selected.value?.id===value.id){
   // The stale version must not remain actionable even when reading the replacement fails.
   selected.value=null;dirtyEdit.value=false;panel.value='browse';form.replace=false;await readSelection(value.id,true);
 }
 await load();
 });}
async function clearPending(){if(!pending.value||busy.value||!confirm('请先核对模板列表或新对象，确认上次结果。放弃本机重试记录后，重新提交可能建立另一份副本；是否继续重新预览？'))return;await deletePrivateDraft(scope,owner,'template-pending');pending.value=null;preview.value=null;confirmed.value=false;}
async function saveEdit(){if(!selected.value||!canWrite.value||locked.value)return;await run(async()=>{const e=(await api.put<PersonalTemplate>('/structure-templates/'+selected.value!.id,{...edit,version:selected.value!.version})).data;if(!inContext())return;selected.value=e;dirtyEdit.value=false;notice.value='模板资料已保存，已建立的计划和路线不受影响。';await load();});}
async function remove(){
 if(!selected.value||!canWrite.value||locked.value||!confirm('仅删除这份个人模板？不会删除来源、已建立的计划／路线或历史备份。'))return;
 await run(async()=>{
  const id=selected.value!.id;await api.delete('/structure-templates/'+id,{params:{version:selected.value!.version}});
  if(!inContext())return;
  selected.value=null;dirtyEdit.value=false;preview.value=null;
  if(desk.value){
   panel.value='browse';
   // Don't leave a deleted row actionable even if the confirmed refresh fails.
   if(list.value)list.value={...list.value,content:list.value.content.filter(item=>item.id!==id)};
   notice.value='模板已删除，来源与已有副本不变。';
  }
  await load();
  if(!inContext())return;
  notice.value='模板已删除，来源与已有副本不变。';
 });
}
async function counts(){try{queue.value=(await listOperations(owner)).length;}catch{queue.value=null;}}
let saveChain=Promise.resolve(),pendingSaves=0;const inputSaving=ref(false);
watch(form,()=>{preview.value=null;confirmed.value=false;if(!ready.value||pending.value)return;const value={...form};pendingSaves++;inputSaving.value=true;saveChain=saveChain.then(async()=>{await writePrivateDraft(scope,owner,'template-input',value);}).catch(()=>{localError.value='本机输入保存失败，请保留当前内容；提交功能暂未开启。';}).finally(()=>{pendingSaves--;inputSaving.value=pendingSaves>0;});},{deep:true});
watch(use,()=>{preview.value=null;confirmed.value=false;},{deep:true});
function beforeUnload(e:BeforeUnloadEvent){if(busy.value||dirtyEdit.value||inputSaving.value){e.preventDefault();e.returnValue='';}}
onBeforeRouteLeave(async()=>{await saveChain;return !busy.value&&(!dirtyEdit.value||confirm('模板资料尚未保存，确定离开？来源保存表单仍有本机输入，预览确认不会自动恢复。'));});
onMounted(()=>void run(async()=>{try{const saved=await readPrivateDraft<Record<string,unknown>>(scope,owner,'template-input');if(saved&&['PLAN','ROUTE','AI_DRAFT'].includes(String(saved.source))&&['sourceId','name','description','category'].every(f=>typeof saved[f]==='string')&&typeof saved.favorite==='boolean'&&typeof saved.replace==='boolean')Object.assign(form,saved,{replace:false});pending.value=templatePending(await readPrivateDraft(scope,owner,'template-pending'));}catch(e){localError.value=apiMessage(e);}await counts();if(!inContext())return;stopQueue=onQueueChange(()=>void counts());const health=(await api.get('/health',{timeout:5000})).data;if(!inContext())return;supported.value=supportsPersonalTemplates(health);if(!supported.value){error.value='当前服务器尚不支持整套模板，请联系管理员升级后重开此页。本机输入、原模板和同步队列均未更改。';return;}if(!desk.value){await load();await loadSources(true);}ready.value=inContext();if(ready.value){window.addEventListener('beforeunload',beforeUnload);if(desk.value)await load();}}).then(()=>{
 if(!ready.value||!inContext())return;
 const target=route.query.selected;if(typeof target==='string'&&/^[a-f0-9-]{36}$/.test(target))void choose(target,false);
 else if(desk.value&&list.value?.content[0])void choose(list.value.content[0].id,false);
}));
onUnmounted(()=>{active=false;stopQueue?.();window.removeEventListener('beforeunload',beforeUnload);});
</script>
<template>
<div class="page template-page" :class="{'pc-template':desk,'pc-template--star':desk&&starSurfaces}">
<header class="page-head">
<div>
<h1>{{desk?'个人模板库':'个人整套模板库'}}</h1>
<p>{{desk?'查看已有模板，或把一套计划、路线保存下来复用。':'把一套有效的方法留下，下一次从完整结构开始。'}}</p>
</div>
<div class="button-row"><router-link class="btn" to="/exports">备份与恢复</router-link><button v-if="desk&&supported" class="btn primary" type="button" :disabled="locked||!ready" @click="openCapture()">保存为模板</button></div>
</header>
<p v-if="localError||error&&(!desk||panel==='browse'||pending)" role="alert" class="error-text">{{error||localError}}</p>
<p v-if="desk&&supported===null&&!error" role="status" class="helper-text">正在读取模板库…</p>
<p v-if="notice" role="status" class="success-text">{{notice}}</p>
<p v-if="requiresConnection()">模板管理需要联网；不会自动提交本机输入或调用AI。</p>
<p v-if="queue!==0" class="helper-text">{{queue===null?'同步队列状态未知，请先检查同步。':`本设备有 ${queue} 项本地操作，请先处理同步再保存或使用模板。`}}不会清空或代为提交队列。</p>
<section v-if="pending" class="section pending" aria-label="待核对的模板提交">
<h2>上次提交结果待核对</h2>
<p>原请求保存在本机，重开后不会自动提交。原样重试复用编号，不会重复创建。</p>
<div class="button-row pending-actions">
<button class="btn primary" :disabled="busy||!canWrite" @click="apply">原样重试确认结果</button>
<button class="btn" :disabled="busy" @click="clearPending">已核对结果，重新预览</button>
</div>
</section>
<p v-if="result&&!desk">
<button v-if="result.path.startsWith('/templates')" class="btn" :disabled="locked" @click="choose(result.id)">查看保存的模板</button>
<router-link v-else :to="result.path">打开本次结果</router-link>
</p>
<template v-if="supported">
<div class="template-layout">
<section ref="library" class="section library" :class="{'library--pinnable':desk&&pinnable}" aria-label="我的模板" :aria-busy="desk&&busy&&!list">
<header v-if="desk" class="pc-library-head"><h2>我的模板</h2><span v-if="list">{{list.totalElements}} 份</span></header><h2 v-else>我的模板</h2>
<form @submit.prevent="submitFilters">
<div class="template-search">
<label>搜索模板<input v-model="filters.search" maxlength="120" :placeholder="desk?'输入模板名称或说明':undefined"/>
</label>
<button v-if="desk" class="btn" :disabled="busy">查询模板</button>
</div>
<div class="template-refinements">
<div class="form-grid">
<ScheduleSelect v-if="desk" v-model="filters.kind" label="模板模式" :options="filterOptions"/>
<label v-else>模板模式<select v-model="filters.kind">
<option value="ALL">全部</option>
<option value="PLAN">周期计划</option>
<option value="ROUTE">目标路线</option>
</select>
</label>
<label><span :class="{'pc-filter-label':desk}">分类筛选</span><input v-model="filters.category" maxlength="60" placeholder="完整分类名"/>
</label>
</div>
<div class="template-filter-actions">
<label class="template-favorite" :class="{check:!desk}">
<span v-if="desk" class="pc-filter-label" aria-hidden="true">收藏</span>
<span class="template-favorite-control"><input v-model="filters.favorite" type="checkbox"/>只看收藏</span></label>
<button v-if="!desk" class="btn" :disabled="busy">查询模板</button>
</div>
</div>
</form>
<p v-if="desk&&!queried&&!error" role="status" class="helper-text">正在读取模板列表…</p>
<p v-if="list&&!list.totalElements" :class="{'pc-library-empty':desk}">{{desk?(filteredList?'没有匹配的模板。试试其他筛选条件。':'还没有模板。可以从已有计划、路线或已保存的 AI 草稿开始。'):'还没有符合条件的模板。可以先从本人计划、路线或完整AI草稿保存。'}}</p>
<article v-for="item in visibleTemplates" :key="item.id" :class="{chosen:selected?.id===item.id}">
<button v-if="desk" class="pc-template-entry" :class="{chosen:selected?.id===item.id}" type="button" :disabled="locked" :aria-pressed="selected?.id===item.id" aria-controls="pc-template-detail" @click="choose(item.id)">
  <span class="pc-template-entry-head"><strong>{{item.name}}</strong><small>{{item.counts.items}} 项<span v-if="item.kind==='ROUTE'"> · {{item.counts.stages}} 个阶段</span></small></span>
  <span class="pc-template-meta"><PlanTagPill :name="typeName(item.kind)" :color="typeColor(item.kind)"/><span>{{item.category||'未分类'}}</span><span v-if="item.favorite">已收藏</span></span>
</button>
<template v-else><div>
<strong>{{item.name}}</strong>
<p>{{item.kind==='PLAN'?'周期计划':'目标路线'}} · {{item.category||'未分类'}} · {{item.favorite?'已收藏':'未收藏'}} · 版本 {{item.version+1}}</p>
<p>{{item.counts.items}} 项 · {{item.counts.stages}} 个阶段</p>
</div>
<button class="btn" :disabled="locked" @click="choose(item.id)">查看模板</button>
</template>
</article>
<div v-if="list&&(!desk||displayTotalPages>1)" class="button-row pc-template-pagination">
<span v-if="desk" aria-live="polite">第 {{displayPage+1}} / {{displayTotalPages}} 页</span>
<span v-else>共 {{list.totalElements}} 份<template v-if="list.totalPages>1"> · 第 {{page+1}} 页</template></span>
<template v-if="(desk?displayTotalPages:list.totalPages)>1"><button class="btn" :disabled="busy||(desk?displayPage:page)===0" @click="turnPage(-1)">上一页模板</button>
<button class="btn" :disabled="busy||(desk?displayPage:page)+1>=(desk?displayTotalPages:list.totalPages)" @click="turnPage(1)">下一页模板</button></template>
</div>
</section>
<div class="template-detail-column" id="pc-template-detail">
<p v-if="desk&&panel!=='browse'&&error&&!pending&&!localError" role="alert" class="error-text">{{error}}</p>
<p v-if="desk&&result" class="pc-template-result">
  <button v-if="result.path.startsWith('/templates')" class="btn" :disabled="locked" @click="choose(result.id)">查看保存的模板</button>
  <router-link v-else class="btn" :to="result.path">打开本次结果</router-link>
</p>
<section v-show="!desk||panel==='capture'" class="section pc-capture" aria-label="保存整套结构">
<header class="pc-template-action-head"><h2 ref="captureHeading" tabindex="-1">{{desk?'保存为模板':'保存一套结构'}}</h2><button v-if="desk" class="btn" type="button" :disabled="busy" @click="showPanel('browse')">返回浏览</button></header>
<p v-if="desk">保存计划、路线或已保存的新建 AI 草稿。只保存结构，不读取整段 AI 对话。</p>
<p v-else>首版支持周期计划和目标路线。AI来源须先在工作台独立保存完整新建草稿；不读取整段对话，不支持临时待办或旧对象调整草稿。</p>
<form @submit.prevent="makePreview('capture')">
<fieldset :disabled="locked">
<ScheduleSelect v-if="desk" :model-value="form.source" label="结构来源" :options="sourceKinds" :disabled="locked" @update:model-value="selectSource"/>
<label v-else>结构来源<select v-model="form.source" @change="sourcePage=0;run(()=>loadSources())">
<option value="PLAN">本人周期计划</option>
<option value="ROUTE">本人目标路线</option>
<option value="AI_DRAFT">本人已保存AI草稿</option>
</select>
</label>
<ScheduleSelect v-if="desk" v-model="form.sourceId" label="来源对象" :options="sourceOptions" :disabled="locked||loadedSource!==form.source" placeholder="请选择来源"/>
<label v-else>来源对象<select v-model="form.sourceId" required>
<option value="">请选择</option>
<option v-for="item in sources" :key="item.id" :value="item.id">{{item.name}}</option>
</select>
</label>
<p v-if="desk&&loadedSource===form.source&&!sourceOptions.length" class="helper-text">没有可选的来源。</p>
<button v-if="desk&&loadedSource!==form.source&&!busy" class="btn" type="button" @click="run(()=>loadSources(true))">重新读取来源</button>
<div v-if="form.source==='ROUTE'" class="source-query"><label>搜索来源路线<input v-model="sourceSearch" maxlength="120"/></label><div class="button-row"><button class="btn" type="button" @click="sourcePage=0;run(()=>loadSources())">查询来源路线</button><template v-if="sourcePages>1"><button class="btn" type="button" :disabled="sourcePage===0" @click="sourcePage--;run(()=>loadSources())">上一页来源</button><button class="btn" type="button" :disabled="sourcePage+1>=sourcePages" @click="sourcePage++;run(()=>loadSources())">下一页来源</button></template></div><p v-if="!desk">第 {{sourcePage+1}} 页，服务器每页读取20条未归档路线。</p></div>
<label>模板名称<input v-model="form.name" maxlength="120" required/>
</label>
<PlanGrowText v-if="desk" v-model="form.description" label="模板说明" :maxlength="1000" :disabled="locked"/>
<label v-else>模板说明<textarea v-model="form.description" maxlength="1000" rows="3"/>
</label>
<label>模板分类<input v-model="form.category" maxlength="60"/>
</label>
<label class="check">
<input v-model="form.favorite" type="checkbox"/>收藏这份模板</label>
<label v-if="selected" class="check">
<input v-model="form.replace" type="checkbox"/>{{desk?`替换「${selected.name}」的结构，不修改已有副本。`:'用这份来源更新当前选中模板结构（不更新已有副本）'}}</label>
</fieldset>
<button class="btn primary" :disabled="locked||!canWrite||desk&&(!form.sourceId||!form.name.trim()||loadedSource!==form.source)">预览保存结构</button>
</form>
</section>
<section v-if="selected" v-show="!desk||panel!=='capture'" class="section selected" aria-label="所选模板">
<header>
<h2 ref="selectionHeading" tabindex="-1">{{selected.name}}</h2>
<template v-if="desk"><div class="pc-template-meta"><PlanTagPill :name="typeName(selected.kind)" :color="typeColor(selected.kind)"/><span>{{selected.category||'未分类'}}</span><span>版本 {{selected.version+1}}</span><span v-if="selected.favorite">已收藏</span></div><p v-if="selected.description">{{selected.description}}</p></template>
<p v-else>模板版本 {{selected.version+1}} · {{selected.description}}。编辑资料或重新保存结构只影响这份模板，不改变已有对象。</p>
</header>
<div v-if="desk" class="button-row pc-selected-actions">
  <template v-if="panel==='browse'">
    <button class="btn primary" type="button" :disabled="locked" @click="showPanel('use')">使用模板</button>
    <div class="button-row pc-template-maintenance" role="group" aria-label="管理这份模板">
      <button class="btn" type="button" :disabled="locked" @click="showPanel('edit')">编辑资料</button>
      <button class="btn" type="button" :disabled="locked" @click="openCapture(true)">替换结构</button>
    </div>
  </template>
  <button v-else class="btn" type="button" :disabled="busy" @click="showPanel('browse')">返回结构预览</button>
</div>
<form v-show="!desk||panel==='edit'" @submit.prevent="saveEdit">
<h3 v-if="desk" ref="editHeading" tabindex="-1">编辑模板资料</h3>
<fieldset :disabled="locked" @input="dirtyEdit=true">
<div class="form-grid">
<label>修改模板名称<input v-model="edit.name" required maxlength="120"/>
</label>
<label>修改模板分类<input v-model="edit.category" maxlength="60"/>
</label>
</div>
<PlanGrowText v-if="desk" v-model="edit.description" label="修改模板说明" :maxlength="1000" :disabled="locked"/>
<label v-else>修改模板说明<textarea v-model="edit.description" maxlength="1000" rows="2"/>
</label>
<label class="check">
<input v-model="edit.favorite" type="checkbox"/>收藏</label>
</fieldset>
<div class="button-row">
<button class="btn" :disabled="locked||!canWrite">保存模板资料</button>
<button type="button" class="btn" :disabled="locked" @click="choose(selected.id)">重新读取模板</button>
<button type="button" class="btn danger" :disabled="locked||!canWrite" @click="remove">删除此模板</button>
</div>
</form>
<TemplateStructurePreview v-if="selected.blueprint" v-show="!desk||panel==='browse'" :class="{'pc-structure-without-repeat':desk&&selected.name===selected.blueprint.parent.name}" :blueprint="selected.blueprint" :page-size="desk?displaySize:undefined"/>
<form v-show="!desk||panel==='use'" class="use-template" @submit.prevent="makePreview('use')">
<h3 ref="useHeading" tabindex="-1">用模板建立新{{selected.kind==='PLAN'?'计划':'路线'}}</h3>
<fieldset :disabled="locked">
<label>新对象名称<input v-model="use.name" maxlength="120" required/>
</label>
<template v-if="selected.kind==='PLAN'">
<div class="form-grid">
<template v-if="desk"><ScheduleDatePicker v-model="use.startDate" label="新计划开始日期" :disabled="locked" required/><ScheduleDatePicker v-model="use.endDate" label="新计划结束日期" :min="use.startDate" :disabled="locked" required/></template>
<template v-else><label>新计划开始日期<input v-model="use.startDate" type="date" required/>
</label>
<label>新计划结束日期<input v-model="use.endDate" type="date" required/>
</label>
</template>
</div>
<p v-if="desk&&use.endDate<use.startDate" class="error-text">结束日期不能早于开始日期。</p>
<RestDaysPicker v-model="use.restDays" :wide="desk" :disabled="locked"/>
</template>
</fieldset>
<button class="btn primary" :disabled="locked||!canWrite||desk&&!validUse">预览建立新副本</button>
</form>
</section>
<section v-else-if="desk&&panel!=='capture'" class="section pc-library-placeholder"><h2>模板详情</h2><p>{{busy?'正在读取模板…':'选择左侧模板，可查看结构并建立新副本。'}}</p></section>
<section v-if="preview" class="section template-confirm" aria-label="模板提交预览">
<h2 ref="previewHeading" tabindex="-1">{{previewMode==='capture'?'确认保存模板':'确认建立新副本'}}</h2>
<p v-if="previewMode==='capture'">模板名称：{{form.name}} · 分类：{{form.category||'未分类'}} · {{form.favorite?'收藏':'不收藏'}} · {{form.replace?'更新当前所选模板':'保存为新模板'}}</p>
<p>{{preview.counts.items}} 项 · {{preview.counts.stages}} 个阶段 · {{preview.counts.tags}} 个标签 · {{preview.counts.milestones}} 个里程碑</p>
<p v-if="previewMode==='use'&&preview.kind==='PLAN'">新周期：{{use.startDate}} 至 {{use.endDate}}。任务和里程碑按起点等距平移，不因休息日自动调整。</p>
<p v-for="warning in preview.warnings" :key="warning">{{warning}}</p>
<TemplateStructurePreview :blueprint="preview.blueprint" :page-size="desk?displaySize:undefined"/>
<label class="check">
<input v-model="confirmed" type="checkbox" :disabled="locked"/>我已核对完整结构、保存范围及新对象设置，确认继续。</label>
<button class="btn primary" :disabled="locked||!canWrite||!confirmed" @click="apply">{{previewMode==='capture'?'确认保存模板':'确认建立新副本'}}</button>
</section>
</div>
</div>
</template>
</div>
</template>
<style scoped>
.template-page .section{padding:24px;margin-bottom:24px}.template-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:24px;align-items:start}.template-page form,.template-page fieldset{display:grid;gap:16px}.template-page fieldset{border:0;padding:0;min-width:0}.template-page label{display:grid;gap:8px}.template-page .check{display:flex;align-items:center;gap:10px}.template-page input[type=checkbox]{width:20px;min-height:20px;height:20px;flex:0 0 20px;accent-color:#002FA7}.library article{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:20px 8px;border-bottom:1px solid var(--line)}.library article.chosen{border-left:4px solid #002FA7;padding-left:12px}.template-page p,.template-page h2,.template-page strong{overflow-wrap:anywhere}.template-page p{line-height:1.7}.template-page .button-row{flex-wrap:wrap;gap:12px}.template-page .form-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.selected .structure,.use-template{margin-top:24px;border-top:1px solid var(--line);padding-top:24px}.template-confirm,.pending{border:1px solid #002FA7;background:#F7F7F8}.template-page .template-confirm>.check{margin:24px 0}.template-page .btn{white-space:normal}
@media(max-width:700px){.template-layout{grid-template-columns:minmax(0,1fr);gap:0}.template-page .section{padding:16px}.template-page .form-grid{grid-template-columns:minmax(0,1fr)}.library article{align-items:stretch;flex-direction:column}.template-page input,.template-page select{max-width:100%;min-width:0}.template-page .button-row>.btn{flex:1 1 40%}}
.template-detail-column,.template-search,.template-refinements,.template-filter-actions,.template-page:not(.pc-template) :is(.pc-template-action-head,.template-favorite-control){display:contents}
.template-page:not(.pc-template) .template-detail-column > :is(.selected,.template-confirm){grid-column:1/-1}
.pc-template .page-head{gap:12px;align-items:center;padding-block:14px 18px}
.pc-template .page-head h1,.pc-template h2,.pc-template h3{margin:0}
.pc-template .page-head p,.pc-template .section p{margin:5px 0}
.pc-template .page-head>.button-row{justify-content:flex-end}
.pc-template .template-layout{grid-template-columns:minmax(0,2fr) minmax(0,3fr);gap:12px}
.pc-template .template-detail-column{display:block;min-width:0}
.pc-template .section{padding:14px;margin-block:14px 12px;background:var(--paper);border:1px solid var(--line)}
.pc-template .button-row,.pc-template form,.pc-template fieldset{gap:8px}
.pc-template label{gap:4px}
.pc-template :is(form,.form-grid,.source-query) {min-width:0}
.pc-template .template-filter-actions,.pc-library-head,.pc-template-action-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.pc-library-head{margin-bottom:10px}
.pc-library-head span,.pc-template-meta,.pc-template-entry small,.pc-template-pagination span{color:var(--muted);font-size:.875rem}
.pc-template .library form{gap:6px;padding-bottom:8px;border-bottom:1px solid var(--line)}
.pc-template .template-search{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:7px;align-items:end}
.pc-template .template-search label,.pc-template .template-refinements label{min-width:0}
.pc-template .template-search :is(input,.btn),.pc-template .template-refinements input:not([type=checkbox]),.pc-template .template-refinements :deep(.select-trigger),.pc-template .template-favorite-control{height:42px;min-height:42px;padding-block:6px}
.pc-template .template-refinements{display:flex;align-items:end;flex-wrap:wrap;gap:4px 9px}
.pc-template .template-refinements .form-grid{flex:1 1 214px;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
.pc-template .template-favorite-control{display:flex;align-items:center;gap:6px;white-space:nowrap;font-size:.875rem}
.pc-template .template-favorite-control input{margin:0}
.pc-template .pc-filter-label,.pc-template :deep(.template-refinements .select-label){font-size:.8rem;font-weight:650;line-height:1.4;color:var(--muted)}
.pc-template :deep(.template-refinements .select-label){margin-bottom:4px}
.pc-template .library article,.pc-template .library article.chosen{padding:0;border-left:0}
.pc-template-entry{display:grid;width:100%;gap:4px;text-align:left;border:1px solid transparent;padding:7px 10px;background:transparent;color:var(--ink);font:inherit;cursor:pointer}
.pc-template-entry:is(:hover,.chosen){background:color-mix(in srgb,var(--blue) 5%,var(--paper))}
.pc-template-entry.chosen{border-inline-start:3px solid var(--blue);padding-inline-start:8px}
.pc-template-entry:disabled{cursor:default}
.pc-template-entry-head{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:3px 8px}
.pc-template-entry-head small{margin-inline-start:auto;white-space:nowrap}
.pc-template-meta{display:flex;align-items:center;flex-wrap:wrap;column-gap:8px;row-gap:4px}
.pc-template .selected :deep(.structure){border-top:1px solid var(--line);margin-top:10px;padding:10px 0 0}
.pc-structure-without-repeat :deep(header > h3){display:none}
.pc-template :deep(.structure) :is(header,article,details){padding-block:7px}
.pc-template :deep(.structure > header p){margin-block:5px;line-height:1.5}
.pc-template :deep(.structure > article :is(h4,p,ul)){margin-block:3px}
.pc-template :deep(.structure > article p){line-height:1.4}
.pc-template :deep(.structure > article .structure-fact){display:inline;margin-inline-start:8px;font-size:.875rem;color:var(--muted)}
.pc-template :deep(.structure) .button-row{margin-top:8px}
.pc-template .btn{text-decoration:none;text-align:center;justify-content:center}
.pc-template .pc-template-pagination,.pc-selected-actions,.pc-template .selected form{margin-top:10px}
.pc-template .pc-selected-actions{justify-content:space-between;gap:8px 18px}
.pc-template .pc-template-maintenance{gap:6px}
.pc-template .pc-template-maintenance .btn{font-weight:600}
.pc-template .pc-library-empty{padding:12px 0 6px;color:var(--muted)}
.pc-template .template-confirm,.pc-template .pending{border-color:var(--blue)}
.pending-actions{margin-top:12px}
.pc-template .template-confirm>.check{margin:12px 0}
.pc-template .pc-capture form{margin-top:8px}
.pc-template .use-template{margin-top:10px;padding-top:10px}
@media(min-width:881px) and (min-height:800px){
 .pc-template .library--pinnable{position:sticky;top:80px}
}
@media(max-width:880px){
 .pc-template .template-layout{grid-template-columns:minmax(0,1fr)}
 .pc-template .library{margin-bottom:0}
 .pc-template .template-detail-column :is(h2,h3){scroll-margin-top:84px}
}
@media(max-width:620px){
 .pc-template .page-head{align-items:flex-start;flex-wrap:wrap}
 .pc-template .page-head>.button-row{justify-content:flex-start}
 .pc-template .button-row>.btn{flex:0 1 auto}
}
.pc-template--star{
  --template-star-band:#f5edf8;--template-star-border:#d6c6e4;--template-star-ink:#513280;--template-star-accent:#533487;
}
.pc-template--star .page-head{
  padding:14px 16px;border:1px solid var(--template-star-border);border-inline-start:3px solid #bc465b;
  border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--template-star-band));
}
.pc-template--star :is(.page-head h1,.pc-library-head h2,.selected>header h2){color:var(--template-star-ink)}
.pc-template--star :is(.library,.selected){border-color:var(--template-star-border);border-radius:10px}
.pc-template--star .library>form{padding:8px;border:1px solid var(--template-star-border);border-radius:8px;background:var(--template-star-band)}
.pc-template--star .pc-template-entry{border-radius:6px}
.pc-template--star .pc-template-entry[aria-pressed=false]:hover:not(:disabled){background:var(--template-star-band);border-color:var(--template-star-border)}
.pc-template--star .pc-template-entry[aria-pressed=true]{
  background:#eee3f7;color:var(--template-star-ink);border-color:var(--template-star-border);
  border-inline-start-color:var(--template-star-accent);
}
.pc-template--star .pc-template-entry[aria-pressed=true]:hover:not(:disabled){background:#e6d6f1;border-color:var(--template-star-accent)}
.pc-template--star .selected>header{
  margin:-14px -14px 10px;padding:12px 14px;border-bottom:1px solid var(--template-star-border);
  border-start-start-radius:inherit;border-start-end-radius:inherit;background:var(--template-star-band);
}
.pc-template--star .selected :deep(.structure){
  padding:10px 12px;border:1px solid var(--template-star-border);border-radius:8px;background:var(--paper);
}
.pc-template--star .selected :deep(.structure>header){
  margin:-10px -12px 0;padding:8px 12px;background:var(--template-star-band);
  border-color:var(--template-star-border);border-start-start-radius:inherit;border-start-end-radius:inherit;
}
.pc-template--star .selected :deep(.structure>article){border-color:var(--template-star-border)}
.pc-template--star .btn:not(.primary,.danger,[aria-pressed=true],[aria-current=true]):not(:disabled){color:var(--template-star-ink);border-color:var(--template-star-border)}
.pc-template--star .btn:not(.primary,.danger,[aria-pressed=true],[aria-current=true]):hover:not(:disabled){background:var(--template-star-band);border-color:var(--template-star-ink)}
.pc-template--star .btn.primary:not(:disabled){color:#fff;background:var(--template-star-accent);border-color:var(--template-star-accent)}
.pc-template--star .btn.primary:hover:not(:disabled){background:#43276f;border-color:#43276f}
.pc-template--star :is(.pc-template-entry,.btn):focus-visible,.pc-template--star :deep(.structure summary:focus-visible){
  outline:2px solid #2557bd;outline-offset:2px;
}
</style>
