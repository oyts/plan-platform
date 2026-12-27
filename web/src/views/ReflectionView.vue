<script setup lang="ts">
import {computed,onMounted,onUnmounted,reactive,ref,watch} from 'vue';
import {onBeforeRouteLeave,onBeforeRouteUpdate,useRoute,useRouter} from 'vue-router';
import {api,apiMessage,currentQueueOwner,serverScope} from '@/api/client';
import {requiresConnection} from '@/connectionState';
import {cacheResponse} from '@/offlineCache';
import {readPrivateDraft,writePrivateDraft,deletePrivateDraft,deletePrivateDraftIfUnchanged} from '@/privateDrafts';
import {localDate,shiftDate} from '@/todos';
import { usesDesktopWorkspaceLayout } from '@/workspaceLayout';
import {usesAndroidPilotLayout,usesWebPilotLayout,usesWorkspaceLayout} from '@/workspaceLayout';
import {provideStarboundFields} from '@/ui-foundation/starboundFields';
import duoHearts from '@/ui-foundation/motifs/duo-hearts.svg';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import PlanTimeInput from '@/components/PlanTimeInput.vue';
import PlanGrowText from '@/components/PlanGrowText.vue';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import ReflectionRating from '@/components/ReflectionRating.vue';
import {recordedTime} from '@/dailyExperience';
import {parseWeeklyDraft} from '@/weeklyDraft';
import {useWeeklyHistory} from '@/weeklyHistory';
import {guidePreferenceFields,saveReflectionPreferenceFields} from '@/reflectionPreferences';
import {aiPending,aiState} from '@/aiPlanning';
import type {AiSummary} from '@/aiPlanning';
import {aiFailureGuidance} from '@/aiExperience';
import {listOperations} from '@/offlineQueue';
import type {PageResponse} from '@/types';
import {emptyReflection,reflectionStart,reflectionDraft,reflectionDefaults,reflectionItemPath,energyLabels,burdenLabels,type ReviewKind,type ReflectionNotes,type ReflectionFacts,type ReflectionItem,type ReflectionPreferences,type ReflectionDraft,type ReflectionPreview,type Trend,type AnalysisSession,type AnalysisSummary} from '@/reflection';
const route=useRoute(),router=useRouter(),owner=currentQueueOwner()??'',scope=serverScope();let active=true,sequence=0;const inContext=()=>active&&owner===currentQueueOwner()&&scope===serverScope();
const kind=ref<ReviewKind>(route.query.kind==='WEEK'?'WEEK':'DAY'),selected=ref(typeof route.query.date==='string'?route.query.date:localDate()),start=ref('');
const selectedKind=ref<ReviewKind>(kind.value);
const desk=computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout(route.path));
const starHeader=provideStarboundFields(() => usesAndroidPilotLayout(route.path) || usesWebPilotLayout(route.path));
const separateDeviceRules=computed(usesDesktopWorkspaceLayout);
const scopeDate=computed(()=>kind.value==='WEEK'?`${start.value}（周一）至 ${shiftDate(start.value,6)}（周日）`:start.value);
try{start.value=reflectionStart(kind.value,selected.value);}catch{selected.value=localDate();start.value=reflectionStart(kind.value,selected.value);}
const draft=reactive(emptyReflection()),baseVersion=ref<number|null>(null),baseline=ref(''),localClean=ref(''),current=ref<ReflectionNotes|null>(null);
const unifiedWeek=computed(()=>desk.value&&kind.value==='WEEK');
const {month:weekMonth,label:weekMonthLabel,loading:weekHistoryLoading,error:weekHistoryError,refresh:refreshWeeks,reset:resetWeeks,retry:retryWeeks,move:moveWeekMonth}=useWeeklyHistory(()=>inContext()&&unifiedWeek.value);
type DraftSource='reflection'|'weekly';
type DraftChoice={source:DraftSource;purpose:string;raw:unknown;saved:ReflectionDraft;onlyText?:boolean};
const draftChoices=ref<DraftChoice[]>([]),draftSource=ref<DraftSource|'cloud'|null>(null);
const distinctDrafts=computed(()=>draftChoices.value.length===2&&(
 draftChoices.value.some(choice=>choice.onlyText)&&!current.value ||
 new Set(draftChoices.value.map(choice=>JSON.stringify([choice.saved.baseVersion,choice.saved.content]))).size>1));
const textOnlyOffline=computed(()=>!current.value&&draftChoices.value.some(choice=>choice.source===draftSource.value&&choice.onlyText));
const mustSelectDraft=computed(()=>draftSource.value==='cloud'&&draftChoices.value.length>0);
const facts=ref<ReflectionFacts|null>(null),items=ref<PageResponse<ReflectionItem>|null>(null),itemMode=ref<'PLAN'|'TODO'|'ROUTE'>('PLAN'),bucket=ref('ARRANGED'),page=ref(0);
const prefs=reactive(reflectionDefaults()),trend=ref<Trend|null>(null),preview=ref<ReflectionPreview|null>(null),includeNotes=ref(true),consent=ref(false),session=ref<AnalysisSession|null>(null),analyses=ref<AnalysisSummary[]>([]),message=ref(''),operation=ref<string|null>(null);
const prefsBaseline=ref<ReflectionPreferences|null>(null),prefsError=ref('');
const targets=ref<PageResponse<{id:string;name:string}>|null>(null),targetPage=ref(0),adjustMode=ref<'PLAN'|'ROUTE'|'TODO'>('PLAN'),target=ref(''),includeTarget=ref(false);
const loading=ref(false),saving=ref(false),busy=ref(false),error=ref(''),notice=ref(''),localError=ref('');
const requestVersion=ref<number|null>(null),analysisLocalClean=ref('');
const recentAdjustments=ref<AiSummary[]>([]);
const energyOptions=(['LOW','STEADY','HIGH'] as const).map(value=>({value,label:energyLabels[value]}));
const burdenOptions=(['LIGHT','MANAGEABLE','HEAVY'] as const).map(value=>({value,label:burdenLabels[value]}));
const weekDayOptions=['一','二','三','四','五','六','日'].map((day,index)=>({value:String(index+1),label:`星期${day}`}));
const modes=[{value:'PLAN',label:'周期计划'},{value:'TODO',label:'今日待办'},{value:'ROUTE',label:'目标路线'}];
const buckets=[{value:'ARRANGED',label:'本期安排，显示当前状态'},{value:'OPEN',label:'本期安排且当前未完成'},{value:'ACTUAL',label:'本期实际完成'}];
const targetOptions=computed(()=>[{value:'',label:'不选择'},...(targets.value?.content??[]).map(t=>({value:t.id,label:t.name}))]);
const analysisOptions=computed(()=>analyses.value.map(s=>({value:s.id,label:`${s.kind==='DAY'?'日':'周'}复盘 · ${s.start}`})));
function changeItemMode(value:string){itemMode.value=value as typeof itemMode.value;page.value=0;void loadItems();}
function changeBucket(value:string){bucket.value=value;page.value=0;void loadItems();}
function changeAdjustMode(value:string){adjustMode.value=value as typeof adjustMode.value;target.value='';targetPage.value=0;void loadTargets();}
const dirty=computed(()=>JSON.stringify(draft)!==baseline.value),needsCompare=computed(()=>current.value!==null&&baseVersion.value!==current.value.version),pending=computed(()=>aiPending(session.value)),key=()=>`reflection:${kind.value}:${start.value}`;
const content=(r:Partial<ReflectionNotes>)=>({...emptyReflection(),wins:r.wins??'',blockers:r.blockers??'',nextFocus:r.nextFocus??'',energy:r.energy??'UNSPECIFIED',burden:r.burden??'UNSPECIFIED',reviewed:r.reviewed??false,openToIncrease:r.openToIncrease??false});
const notesPath=()=>kind.value==='DAY'?`/reflection/days/${start.value}`:`/weekly/reviews/${start.value}`;
function restoreChoice(choice:DraftChoice){
 draftSource.value=choice.source;Object.assign(draft,choice.saved.content);baseVersion.value=choice.saved.baseVersion;
 localClean.value=JSON.stringify(draft);notice.value='本机草稿已恢复，尚未提交云端。';
}
function selectDraft(choice:DraftChoice){if(choice.source!==draftSource.value&&mayLeave())restoreChoice(choice);}
async function rereadGuide(){
 if(!desk.value||busy.value||requiresConnection())return;
 if(prefsBaseline.value&&guidePreferenceFields.some(key=>prefs[key]!==prefsBaseline.value?.[key])&&!confirm('重新读取会放弃尚未保存的复盘引导修改。继续？'))return;
 busy.value=true;prefsError.value='';
 try{const result=(await api.get<ReflectionPreferences>('/reflection/preferences')).data;if(inContext()){Object.assign(prefs,result);prefsBaseline.value=result;}}
 catch(e){if(inContext())prefsError.value=apiMessage(e);}finally{busy.value=false;}
}
async function load(){const request=++sequence;loading.value=true;error.value='';preview.value=null;consent.value=false;try{
 const period=start.value,reviewKind=kind.value,purpose=key(),legacyPurpose=`weekly:${period}`;
 const [results,local,legacy]=await Promise.all([
   Promise.allSettled([api.get<ReflectionFacts>('/reflection/facts',{params:{kind:reviewKind,start:period}}),api.get<ReflectionNotes>(notesPath()),api.get<ReflectionPreferences>('/reflection/preferences')]),
   readPrivateDraft(scope,owner,purpose).then(raw=>({raw,saved:reflectionDraft(raw,reviewKind,period)})).catch(e=>({error:apiMessage(e)})),
   unifiedWeek.value?readPrivateDraft(scope,owner,legacyPurpose).then(raw=>({raw,saved:parseWeeklyDraft(raw,period),extended:reflectionDraft((raw as {reflection?:unknown}|undefined)?.reflection,'WEEK',period)})).catch(e=>({error:apiMessage(e)})):Promise.resolve({raw:undefined,saved:null,extended:null}),
 ]);
 if(request!==sequence||!inContext())return;
 const keep=dirty.value&&JSON.stringify(draft)!==localClean.value;
 localError.value=('error' in local?local.error:'')||('error' in legacy?String(legacy.error):'')||'';
 if(results[0].status==='fulfilled')facts.value=results[0].value.data;
 if(results[1].status==='fulfilled'){current.value=results[1].value.data;if(!keep){Object.assign(draft,content(current.value));baseVersion.value=current.value.version;baseline.value=JSON.stringify(draft);}}
 if(results[2].status==='fulfilled'){
   if(!separateDeviceRules.value||!prefsBaseline.value||guidePreferenceFields.every(key=>prefs[key]===prefsBaseline.value?.[key])){Object.assign(prefs,results[2].value.data);prefsBaseline.value=results[2].value.data;}
   prefsError.value='';
 }else prefsError.value=apiMessage(results[2].reason);
 const choices:DraftChoice[]=[];
 if('saved' in local&&local.saved)choices.push({source:'reflection',purpose,raw:local.raw,saved:local.saved});
 if('saved' in legacy&&legacy.saved){
   const {saved,extended}=legacy;
   // The old editor owns only three text fields. A newer local extension is valid
   // only while the old writer's text and base version still agree with it.
   const extensionMatches=extended&&extended.baseVersion===saved.baseVersion&&(['wins','blockers','nextFocus'] as const).every(key=>saved.content[key]===extended.content[key]);
   const original=current.value?content(current.value):emptyReflection();
   choices.push({source:'weekly',purpose:legacyPurpose,raw:legacy.raw,onlyText:!extensionMatches,saved:extensionMatches?extended:{schemaVersion:1,kind:'WEEK',start:period,savedAt:saved.savedAt,baseVersion:saved.baseVersion,content:{...original,...saved.content}}});
 }
 draftChoices.value=choices;
 if(!keep){localClean.value='';const choice=choices.find(option=>option.source===draftSource.value)??[...choices].sort((a,b)=>Date.parse(b.saved.savedAt)-Date.parse(a.saved.savedAt))[0];if(choice&&draftSource.value!=='cloud')restoreChoice(choice);}
 else notice.value='云端版本已读取，当前编辑仍保留，请比较后再决定。';
 for(const result of results)if(result.status==='rejected')error.value=apiMessage(result.reason);
 if(!requiresConnection()){await loadItems();if(kind.value==='WEEK')trend.value=(await api.get<Trend>('/reflection/trend',{params:{start:start.value}})).data;}
 }catch(e){if(inContext())error.value=apiMessage(e);}finally{if(request===sequence)loading.value=false;}}
function resetAnalysisInput(){operation.value=null;requestVersion.value=null;message.value='';analysisLocalClean.value='';}
function mayLeave(){return !saving.value&&!busy.value&&((!dirty.value||JSON.stringify(draft)===localClean.value)&&(!message.value||message.value===analysisLocalClean.value)||confirm('还有未保存到本机或云端的复盘或讨论文字，确定离开？'));}
function switchKind(next:ReviewKind){if(next===kind.value||loading.value||saving.value||busy.value)return;selectedKind.value=next;void choose();}
async function showPeriod(nextKind:ReviewKind,date:string){
 const next=reflectionStart(nextKind,date);
 selectedKind.value=nextKind;selected.value=date;
 if(kind.value===nextKind&&start.value===next)return;
 kind.value=nextKind;start.value=next;page.value=0;current.value=null;facts.value=null;items.value=null;trend.value=null;session.value=null;
 draftSource.value=null;draftChoices.value=[];baseVersion.value=null;localClean.value='';notice.value='';resetAnalysisInput();
 Object.assign(draft,emptyReflection());baseline.value=JSON.stringify(draft);await load();
}
async function choose(){try{
 const next=reflectionStart(selectedKind.value,selected.value);
 if(desk.value){await router.replace({path:'/reflection',query:{kind:selectedKind.value,date:next}});if(route.query.kind!==selectedKind.value||route.query.date!==next){selectedKind.value=kind.value;selected.value=start.value;}}
 else if(mayLeave())await showPeriod(selectedKind.value,selected.value);
 else {selectedKind.value=kind.value;selected.value=start.value;}
 }catch(e){error.value=apiMessage(e);}}
function chooseHistory(week:string){selectedKind.value='WEEK';selected.value=week;void choose();}
async function loadItems(){try{const result=await api.get<PageResponse<ReflectionItem>>('/reflection/items',{params:{kind:kind.value,start:start.value,mode:itemMode.value,bucket:itemMode.value==='ROUTE'?'ACTUAL':bucket.value,page:page.value,size:20}});if(inContext())items.value=result.data;}catch(e){error.value=apiMessage(e);}}
async function save(local=false){if(!inContext()||saving.value||localError.value||!local&&(needsCompare.value||requiresConnection()))return;saving.value=true;error.value='';try{
 const choice=draftChoices.value.find(option=>option.source===draftSource.value);
 if(local){
   if(mustSelectDraft.value)return;
   const value:ReflectionDraft={schemaVersion:1,kind:kind.value,start:start.value,savedAt:new Date().toISOString(),baseVersion:baseVersion.value,content:{...draft}};
   const isLegacy=unifiedWeek.value&&choice?.source==='weekly';
   const purpose=isLegacy?choice.purpose:key();
   const raw=isLegacy?{schemaVersion:1,weekStart:start.value,savedAt:value.savedAt,baseVersion:value.baseVersion,content:{wins:draft.wins,blockers:draft.blockers,nextFocus:draft.nextFocus},...(current.value||!choice.onlyText?{reflection:value}:{})}:value;
   await writePrivateDraft(scope,owner,purpose,raw);
   const source=isLegacy?'weekly':'reflection';
   draftSource.value=source;
   draftChoices.value=[...draftChoices.value.filter(option=>option.source!==source),{source,purpose,raw,saved:value,onlyText:isLegacy&&!current.value&&choice.onlyText}];
   localClean.value=JSON.stringify(draft);notice.value='已存本机，关闭重开可恢复；不会自动调用AI或提交队列。';
 }else{
   const path=notesPath(),r=(await api.put<ReflectionNotes>(path,{...draft,version:baseVersion.value})).data;if(!inContext())return;
   current.value=r;baseVersion.value=r.version;Object.assign(draft,content(r));baseline.value=JSON.stringify(draft);localClean.value='';
   notice.value='复盘已保存，原任务和计时记录没有改变。';preview.value=null;consent.value=false;
   try{await cacheResponse(scope,owner,path,undefined,r);}catch{/* Cloud save already succeeded. */}
   try{if(choice){if(await deletePrivateDraftIfUnchanged(scope,owner,choice.purpose,choice.raw))draftChoices.value=draftChoices.value.filter(option=>option.source!==choice.source);else notice.value+=' 本机有更新的草稿，已保留。';}}
   catch{notice.value+=' 本机草稿暂未移除。';}
   draftSource.value='cloud';if(unifiedWeek.value)void refreshWeeks();
 }
 }catch(e){error.value=apiMessage(e);}finally{saving.value=false;}}
function adopt(){if(current.value&&confirm('已比较当前草稿和下方云端内容？采用最新版本号后，请再次核对并保存。')){baseVersion.value=current.value.version;notice.value='已采用最新版本号，请核对草稿后保存。';}}
async function savePrefs(){if(separateDeviceRules.value&&!prefsBaseline.value)return;busy.value=true;prefsError.value='';try{
 const result=separateDeviceRules.value?await saveReflectionPreferenceFields(prefsBaseline.value!,{...prefs},guidePreferenceFields,()=>inContext()&&separateDeviceRules.value):(await api.put<ReflectionPreferences>('/reflection/preferences',{...prefs})).data;
 if(inContext()){Object.assign(prefs,result);prefsBaseline.value=result;notice.value='复盘引导设置已保存；系统通知仍须在本设备单独开启。';}
 }catch(e){prefsError.value=apiMessage(e);}finally{busy.value=false;}}
const related=()=>includeTarget.value?{relatedMode:adjustMode.value,relatedId:target.value}:{};
async function prepare(){if(dirty.value&&includeNotes.value){error.value='请先保存要交给AI的复盘文字，或取消包含文字。仅保存到本机不会发送。';return;}if(includeTarget.value&&!target.value){error.value='请先选择一份本人规划，或取消附带规划。';return;}busy.value=true;error.value='';try{preview.value=(await api.post<ReflectionPreview>('/reflection/analysis-preview',{kind:kind.value,start:start.value,includeNotes:includeNotes.value,...related()})).data;consent.value=false;}catch(e){error.value=apiMessage(e);}finally{busy.value=false;}}
async function createAnalysis(){if(!preview.value||!consent.value||requiresConnection()||!mayLeave())return;busy.value=true;error.value='';try{const created=(await api.post<AnalysisSession>('/reflection/analyses',{kind:preview.value.kind,start:preview.value.start,includeNotes:includeNotes.value,fingerprint:preview.value.fingerprint,consent:true,...related()})).data;session.value=created;resetAnalysisInput();preview.value=null;consent.value=false;message.value=kind.value==='DAY'?'请基于已同意的事实和文字，帮我做简短日复盘。只分析，不调整计划。':'请先总结本周事实和阻塞，不要直接调整或加量。';await history();notice.value='分析会话已建立，尚未调用AI。点击发送才使用每日次数。';}catch(e){error.value=apiMessage(e);}finally{busy.value=false;}}
async function send(){if(!session.value||pending.value||!message.value.trim()||requiresConnection())return;busy.value=true;try{operation.value??=crypto.randomUUID();requestVersion.value??=session.value.version;await saveAnalysisLocal();await api.post(`/ai/sessions/${session.value.id}/jobs`,{version:requestVersion.value,message:message.value,operationKey:operation.value});operation.value=null;requestVersion.value=null;message.value='';analysisLocalClean.value='';await deletePrivateDraft(scope,owner,'reflection-analysis:'+session.value.id);await refreshAnalysis();}catch(e){error.value=apiMessage(e)+'；若结果不确定，请先刷新核对，不要换请求编号重复发送。';}finally{busy.value=false;}}
async function saveAnalysisLocal(){if(!session.value||!inContext())return;await writePrivateDraft(scope,owner,'reflection-analysis:'+session.value.id,{schemaVersion:1,message:message.value,operationKey:operation.value,version:requestVersion.value});analysisLocalClean.value=message.value;notice.value='讨论输入已存本机，不会自动发送或调用AI。';}
async function refreshAnalysis(){if(!session.value)return;const id=session.value.id;try{const r=(await api.get<AnalysisSession>(`/ai/sessions/${id}`)).data;if(inContext()&&session.value?.id===id)session.value=r;}catch(e){error.value=apiMessage(e);}}
async function history(){try{analyses.value=(await api.get<AnalysisSummary[]>('/reflection/analyses')).data;recentAdjustments.value=(await api.get<AiSummary[]>('/ai/sessions')).data.filter(s=>s.adjustment&&s.applied);}catch(e){error.value=apiMessage(e);}}
async function openAnalysis(id:string){if(busy.value||!mayLeave())return;try{const value=(await api.get<AnalysisSession>(`/ai/sessions/${id}`)).data;if(!value.review)throw Error('这不是复盘分析会话。');session.value=value;operation.value=null;requestVersion.value=null;message.value='';analysisLocalClean.value='';const local=await readPrivateDraft(scope,owner,'reflection-analysis:'+id) as {schemaVersion:number;message:string;operationKey:string|null;version:number|null}|null;if(local){if(local.schemaVersion!==1||typeof local.message!=='string'||local.message.length>8000||!(local.operationKey===null||typeof local.operationKey==='string'&&/^[a-zA-Z0-9._:-]{8,100}$/.test(local.operationKey))||!(local.version===null||Number.isSafeInteger(local.version)&&local.version>=0))throw Error('讨论本机草稿格式无效，未发送任何内容。');message.value=local.message;operation.value=local.operationKey;requestVersion.value=local.version;analysisLocalClean.value=local.message;}}catch(e){error.value=apiMessage(e);}}
async function deleteAnalysis(){if(!session.value||pending.value||!confirm('删除这份AI分析会话？不会删除你的日周复盘和计划；历史数据库备份不因此清除。'))return;try{await api.delete(`/ai/sessions/${session.value.id}`,{params:{version:session.value.version}});session.value=null;await history();}catch(e){error.value=apiMessage(e);}}
async function decision(value:'OPENED'|'DECLINED'|'LATER'){try{trend.value=(await api.post<Trend>(`/reflection/trend/${start.value}/decision`,{decision:value})).data;notice.value='已记录选择，主动趋势提示冷却14天；手动分析仍可用。';}catch(e){error.value=apiMessage(e);}}
async function cleanQueue(){if((await listOperations(owner)).length)throw Error('请先处理同步队列和冲突；不会自动清理队列。');}
async function loadTargets(){try{targets.value=(await api.get<PageResponse<{id:string;name:string}>>('/reflection/targets',{params:{mode:adjustMode.value,page:targetPage.value}})).data;}catch(e){error.value=apiMessage(e);}}
const adjustmentLink=computed(()=>({path:'/ai',query:{mode:adjustMode.value,target:target.value}}));
async function checkTarget(event:MouseEvent){
 event.preventDefault();
 const destination=adjustmentLink.value;
 try{await cleanQueue();if(!target.value||target.value!==destination.query.target||!inContext())throw Error('请填入你本人要调整的对象编号。');await router.push(destination);}catch(e){error.value=apiMessage(e);}
}
watch([includeNotes,includeTarget,target,adjustMode,()=>JSON.stringify(draft)],()=>{preview.value=null;consent.value=false;});
watch(()=>route.fullPath,()=>{if(route.path==='/reflection'){
 const next=route.query.kind==='WEEK'?'WEEK':'DAY',date=typeof route.query.date==='string'?route.query.date:localDate();
 void showPeriod(next,date).catch(()=>showPeriod(next,localDate()));
}});
watch(unifiedWeek,value=>{if(value)void refreshWeeks();else resetWeeks();},{immediate:true});
watch(desk,()=>{if(kind.value==='WEEK')void load();});
function beforeUnload(e:BeforeUnloadEvent){if(dirty.value&&JSON.stringify(draft)!==localClean.value||message.value&&message.value!==analysisLocalClean.value||saving.value||busy.value){e.preventDefault();e.returnValue='';}}
let timer:ReturnType<typeof setInterval>|undefined;
onBeforeRouteLeave(mayLeave);onBeforeRouteUpdate(mayLeave);
onMounted(()=>{baseline.value=JSON.stringify(draft);void load();if(!requiresConnection())void history();window.addEventListener('beforeunload',beforeUnload);timer=setInterval(()=>{if(pending.value&&!busy.value&&!requiresConnection())void refreshAnalysis();},2000);});
onUnmounted(()=>{active=false;sequence++;resetWeeks();clearInterval(timer);window.removeEventListener('beforeunload',beforeUnload);});
</script>
<template>
<div class="page reflection-page" :class="{'pc-reflection':desk,'pc-reflection--star':desk&&starHeader}">
 <header class="page-head" :class="{'reflection-head--star':starHeader}">
<div>
<h1>{{desk?'跨工作区复盘':'日周复盘'}}</h1>
<p v-if="!desk">先看发生了什么，再决定下一步。不用每日完成率给自己打分。</p>
</div>
<router-link v-if="!desk" class="btn" to="/reviews">原周期计划日复盘</router-link>
<img v-if="starHeader" class="reflection-duo-hearts" :src="duoHearts" alt="" aria-hidden="true" width="54" height="54" draggable="false"/>
</header>
 <section v-if="desk" class="pc-reflection-select" aria-label="复盘范围">
  <div class="pc-reflection-tools">
    <div class="button-row" role="group" aria-label="日周切换">
      <button v-for="entry in (['DAY','WEEK'] as const)" :key="entry" type="button" class="btn" :aria-pressed="kind===entry" :disabled="loading||saving||busy" @click="switchKind(entry)">{{entry==='DAY'?'日复盘':'周复盘'}}</button>
    </div>
    <ScheduleDatePicker v-model="selected" label="选择日期" :disabled="loading||saving||busy" required/>
    <button class="btn" type="button" :disabled="loading||saving||busy" @click="choose">查看所选日期</button>
    <router-link class="btn" to="/reviews">周期计划每日复盘</router-link>
  </div>
  <p class="pc-reflection-period"><strong>{{kind==='DAY'?'当前日期':'本周范围'}}</strong> {{scopeDate}}</p>
 </section>
 <section v-else class="review-select">
<label>复盘范围<select v-model="selectedKind">
<option value="DAY">日复盘</option>
<option value="WEEK">周复盘</option>
</select>
</label>
<label>选择日期<input v-model="selected" type="date"/>
</label>
<button class="btn primary" :disabled="loading||saving||busy" @click="choose">查看所选范围</button>
<router-link class="btn" to="/weekly-review">原周复盘入口</router-link>
</section>
 <p v-if="error||localError" class="error-text" role="alert">{{error||localError}}</p>
<p v-if="notice" class="success-text" role="status">{{notice}}</p>
<p v-if="loading" role="status">正在读取已同步复盘…</p>
 <p v-if="requiresConnection()" class="helper-text">当前为离线快照。本机草稿可保存重开；保存云端与AI分析需要联网，不自动加入任务队列。</p>
 <div class="pc-reflection-workspace">
 <section v-if="facts" class="section pc-reflection-facts">
<h2><template v-if="desk">事项摘要</template><template v-else>{{facts.start}}<template v-if="kind==='WEEK'"> 至 {{facts.end}}</template></template>
</h2>
<div class="reflection-metrics">
<article>
<h3>周期计划</h3>
<strong><small v-if="desk">实际完成 </small>{{facts.plan.actuallyCompleted}}</strong>
<p>按实际完成时间归属</p>
<small>安排 {{facts.plan.arranged}} · 当前完成 {{facts.plan.arrangedCompleted}} · 当前未完成 {{facts.plan.open}} · 跳过 {{facts.plan.skipped}}</small>
</article>
<article>
<h3>今日待办</h3>
<strong><small v-if="desk">实际完成 </small>{{facts.todo.actuallyCompleted}}</strong>
<p>按实际完成时间归属</p>
<small>安排 {{facts.todo.arranged}} · 当前完成 {{facts.todo.arrangedCompleted}} · 当前未完成 {{facts.todo.open}}</small>
</article>
<article>
<h3>目标路线</h3>
<strong><small v-if="desk">完成步骤 </small>{{facts.routeCompleted}}</strong>
<p>实际完成的步骤</p>
<small>不设每日配额，不计作未完成或逾期</small>
</article>
</div>
 <p v-if="desk" class="pc-reflection-total">周期计划已结算投入 <strong>{{recordedTime(facts.recordedPlanSeconds)}}</strong></p>
 <Teleport to="#reflection-full-width-details" defer :disabled="!desk">
 <component :is="desk?'details':'div'" class="pc-reflection-explain">
 <summary v-if="desk">统计口径与时间来源</summary>
 <p><template v-if="!desk">已结算周期计划投入：{{recordedTime(facts.recordedPlanSeconds)}}。</template>流水按开始时间归属，手工修正按记录时间；跨日不按分钟拆分，不包含尚未结算计时，不估算路线或待办实际用时。</p>
<p class="helper-text">北京时间统计，仅含已同步数据；当前记录可因后续修改变化，并非历史冻结快照。安排日期与完成日期口径不同，不能直接相除。保留的归档任务计入事实，删除的事项不列入完成清单。</p>
<p v-if="facts.plan.completedWithoutTime||facts.todo.completedWithoutTime" class="helper-text">旧记录中周期任务 {{facts.plan.completedWithoutTime}} 项、待办 {{facts.todo.completedWithoutTime}} 项没有完成时间，无法归属具体日期；这里是全部旧记录的未知数量，不计入本期实际完成。</p>
<p class="helper-text">汇总于 {{new Date(facts.calculatedAt).toLocaleString('zh-CN')}}。</p>
 </component>
 <component :is="desk?'details':'div'" :key="desk?`${kind}:${start}`:'legacy'" class="pc-reflection-items">
 <summary v-if="desk">查看事项明细</summary>
 <div class="item-filters">
 <template v-if="desk">
 <ScheduleSelect :model-value="itemMode" label="事项类型" :options="modes" @update:model-value="changeItemMode"/>
 <ScheduleSelect v-if="itemMode!=='ROUTE'" :model-value="bucket" label="列表口径" :options="buckets" @update:model-value="changeBucket"/>
 </template>
 <template v-else><label>事项类型<select v-model="itemMode" @change="page=0;loadItems()">
<option value="PLAN">周期计划</option>
<option value="TODO">今日待办</option>
<option value="ROUTE">目标路线</option>
</select>
</label>
<label v-if="itemMode!=='ROUTE'">列表口径<select v-model="bucket" @change="page=0;loadItems()">
<option value="ARRANGED">本期安排，显示当前状态</option>
<option value="OPEN">本期安排且当前未完成</option>
<option value="ACTUAL">本期实际完成</option>
</select>
</label></template>
</div>
<p v-if="items&&!items.content.length">所选口径暂无事项。</p>
<router-link v-for="item in items?.content" :key="item.id" :to="reflectionItemPath(item)" class="reflection-item">
<span>{{item.title}}</span>
<small>{{item.completedAt?new Date(item.completedAt).toLocaleString('zh-CN'):item.status==='COMPLETED'?'完成时间未知':'当前未完成'}} · {{item.arrangedDate??'不按日期安排'}}</small>
<svg v-if="desk" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m6 4 4 4-4 4"/></svg>
</router-link>
<div v-if="items" class="button-row">
<span>共 {{items.totalElements}} 项</span>
<template v-if="items.totalPages>1"><button class="btn" :disabled="page===0" @click="page--;loadItems()">上一页事项</button>
<button class="btn" :disabled="page>=items.totalPages-1" @click="page++;loadItems()">下一页事项</button></template>
</div>
 </component>
 </Teleport>
 </section>
 <section class="section pc-reflection-editor">
<h2>自己的记录</h2>
<div v-if="unifiedWeek&&(distinctDrafts||mustSelectDraft)" class="reflection-drafts">
  <p>{{distinctDrafts?'这台设备有两份周草稿。选择要编辑的一份，另一份会保留。':'还有一份本机草稿。选择后可以继续查看和编辑。'}}</p>
  <div class="button-row" role="group" aria-label="周复盘本机草稿">
    <button v-for="choice in draftChoices" :key="choice.source" type="button" class="btn" :aria-pressed="draftSource===choice.source" :disabled="loading||saving||busy" @click="selectDraft(choice)">{{choice.source==='weekly'?'旧周复盘草稿':'跨工作区复盘草稿'}}</button>
  </div>
</div>
<form class="reflection-editor" @submit.prevent="save()">
<fieldset :disabled="loading||saving" class="review-fields">
<template v-if="desk">
<PlanGrowText v-model="draft.wins" label="收获" :maxlength="4000" :disabled="loading||saving"/>
<PlanGrowText v-model="draft.blockers" label="阻塞与感受" :maxlength="4000" :disabled="loading||saving"/>
<PlanGrowText v-model="draft.nextFocus" label="下一步" :maxlength="4000" :disabled="loading||saving"/>
</template>
<template v-else><label>收获<textarea v-model="draft.wins" maxlength="4000" rows="4"/>
</label>
<label>阻塞与感受<textarea v-model="draft.blockers" maxlength="4000" rows="4"/>
</label>
<label>下一步<textarea v-model="draft.nextFocus" maxlength="4000" rows="4"/>
</label></template>
<p v-if="textOnlyOffline" class="helper-text">旧草稿只含三段文字。联网读取本周记录后，即可填写精力、负担及其他选项。</p>
<div v-else class="self-report">
<template v-if="desk">
<ReflectionRating v-model="draft.energy" label="精力自述（可选）" icon="battery" :options="energyOptions" clear-value="UNSPECIFIED" :disabled="loading||saving"/>
<ReflectionRating v-model="draft.burden" label="负担自述（可选）" icon="weight" :options="burdenOptions" clear-value="UNSPECIFIED" :disabled="loading||saving"/>
</template>
<template v-else><label>精力自述（可选）<select v-model="draft.energy">
<option v-for="(label,value) in energyLabels" :key="value" :value="value">{{label}}</option>
</select>
</label>
<label>负担自述（可选）<select v-model="draft.burden">
<option v-for="(label,value) in burdenLabels" :key="value" :value="value">{{label}}</option>
</select>
</label></template>
</div>
<label v-if="kind==='WEEK'&&!textOnlyOffline" class="check">
<input v-model="draft.openToIncrease" type="checkbox"/>我愿意讨论少量增加投入（不代表同意修改计划）</label>
<label v-if="!textOnlyOffline" class="check">
<input v-model="draft.reviewed" type="checkbox"/>我已完成这次复盘，不再提醒本期复盘</label>
<p class="helper-text">{{desk?'按你的感受填写精力和负担，也可以留空。':'自述不是健康评估，不根据完成率推断你的精力。保存文字不会改写任务或调用AI。'}}</p>
<div v-if="needsCompare&&current" class="review-conflict">
<h3>云端版本不同，草稿仍保留</h3>
<p>云端收获：{{current.wins||'未填写'}}</p>
<p>云端阻塞：{{current.blockers||'未填写'}}</p>
<p>云端下一步：{{current.nextFocus||'未填写'}}</p>
<p>云端自述：{{energyLabels[current.energy]}}／{{burdenLabels[current.burden]}}</p>
<button class="btn" type="button" @click="adopt">已比较，采用最新版本号</button>
</div>
<div class="button-row">
<button class="btn" type="button" :disabled="saving||!!localError||mustSelectDraft" @click="save(true)">保存本机草稿</button>
<button class="btn primary" :disabled="saving||requiresConnection()||needsCompare||!current||!!localError">保存云端复盘</button>
<button class="btn" type="button" :disabled="saving||requiresConnection()" @click="load">读取最新云端版本</button>
</div>
</fieldset>
</form>
</section>
 </div>
 <div id="reflection-full-width-details" class="pc-reflection-details"></div>
 <section v-if="unifiedWeek" class="section pc-week-history" aria-labelledby="reflection-history-title">
   <h2 id="reflection-history-title">周复盘历史</h2>
   <p v-if="weekHistoryLoading" role="status">正在读取历史…</p>
   <div v-if="weekHistoryError"><p class="error-text" role="alert">{{weekHistoryError}}</p><button type="button" class="btn" @click="retryWeeks">重新读取历史</button></div>
   <template v-if="weekMonth?.rows.length">
     <div class="pc-week-history-head"><h3>{{weekMonthLabel}}</h3><div v-if="weekMonth.older||weekMonth.first>0" class="button-row" role="group" aria-label="按月翻阅周复盘">
       <button type="button" class="btn" :disabled="weekHistoryLoading||!weekMonth.older" @click="moveWeekMonth(1)">上一月</button>
       <button type="button" class="btn" :disabled="weekHistoryLoading||weekMonth.first===0" @click="moveWeekMonth(-1)">下一月</button>
     </div></div>
     <button v-for="item in weekMonth.rows" :key="item.weekStart" type="button" class="btn pc-week-history-item" :aria-current="item.weekStart===start?'true':undefined" :disabled="weekHistoryLoading||loading||saving||busy" @click="chooseHistory(item.weekStart)"><strong>{{item.weekStart}} 这一周</strong><span>{{item.nextFocus||item.wins||'已保存，尚未填写重点'}}</span></button>
   </template>
   <p v-else-if="weekMonth&&!weekHistoryError&&!weekHistoryLoading">保存第一篇周复盘后，会在这里列出。</p>
 </section>
 <section v-if="kind==='WEEK'&&trend" class="section">
<h2>节奏回顾</h2>
<p>{{trend.reason}}</p>
<p v-if="trend.nextEligibleAt" class="helper-text">主动提示最早恢复于 {{new Date(trend.nextEligibleAt).toLocaleString('zh-CN')}}。上次选择：{{({OPENED:'讨论',DECLINED:'不调整',LATER:'稍后再看'} as Record<string,string>)[trend.lastDecision??'']??'未记录'}}。</p>
<div v-if="trend.eligible" class="button-row">
<button class="btn" @click="decision('OPENED')">我想讨论节奏</button>
<button class="btn" @click="decision('DECLINED')">保持现状，不调整</button>
<button class="btn" @click="decision('LATER')">14天后再提醒</button>
</div>
<p class="helper-text">至少两周已完成且含实际事项的记录才主动提示，一次讨论或拒绝后冷却14天。手动分析不受该提示限制；完成率好也不自动加量。</p>
</section>
 <section class="section pc-reflection-ai">
<h2>AI 复盘分析</h2>
<div class="pc-ai-prepare">
<h3 v-if="desk">准备分析范围</h3>
<p>主动发送才扣每日次数。先预览范围；不扫描其他私人计划，不自动发送，不在离线队列中重放。</p>
 <details>
<summary>选择一份相关规划（可选）</summary>
<p>只读取你选择的对象；预览并同意后才发送其结构和说明，不包含执行备注。最多100项，超过时可只分析汇总。</p>
<div class="self-report">
<template v-if="desk"><ScheduleSelect :model-value="adjustMode" label="相关对象类型" :options="modes" :disabled="busy" @update:model-value="changeAdjustMode"/>
<ScheduleSelect v-model="target" label="本人相关规划" :options="targetOptions" :disabled="busy"/></template>
<template v-else><label>相关对象类型<select v-model="adjustMode" @change="target='';targetPage=0;loadTargets()">
<option value="PLAN">周期计划</option>
<option value="ROUTE">目标路线</option>
<option value="TODO">今日待办</option>
</select>
</label>
<label>本人相关规划<select v-model="target">
<option value="">不选择</option>
<option v-for="t in targets?.content" :key="t.id" :value="t.id">{{t.name}}</option>
</select>
</label></template>
</div>
<div class="button-row">
<button class="btn" :disabled="requiresConnection()||busy" @click="loadTargets">读取本人对象</button>
<button v-if="targets&&targets.totalPages>1" class="btn" :disabled="targetPage===0" @click="targetPage--;loadTargets()">上一页对象</button>
<button v-if="targets&&targets.totalPages>1" class="btn" :disabled="targetPage>=targets.totalPages-1" @click="targetPage++;loadTargets()">下一页对象</button>
</div>
<label class="check">
<input v-model="includeTarget" type="checkbox" :disabled="!target||busy"/>在本次分析中附带这份规划的必要结构与说明</label>
</details>
 <label class="check">
<input v-model="includeNotes" type="checkbox" :disabled="busy"/>包含本次已保存的复盘文字和精力／负担自述</label>
<button class="btn" :disabled="busy||requiresConnection()" @click="prepare">预览将发送的内容</button>
</div>
<div v-if="preview" class="analysis-preview">
<h3>只发送以下内容</h3>
<pre>{{preview.contentJson}}</pre>
<label class="check">
<input v-model="consent" type="checkbox"/>我已核对本次范围，同意发送给DeepSeek处理；不包含账号凭据</label>
<button class="btn primary" :disabled="busy||!consent||requiresConnection()" @click="createAnalysis">建立分析会话，尚不调用AI</button>
</div>
 <details v-if="desk" class="pc-ai-history"><summary>已保存的分析{{analyses.length ? '（'+analyses.length+'）' : ''}}</summary>
   <ScheduleSelect v-if="analyses.length" :model-value="session?.id??''" label="分析记录" placeholder="选择分析记录" :options="analysisOptions" :disabled="busy" @update:model-value="openAnalysis"/>
   <p v-else class="helper-text">暂无已保存的分析。</p>
 </details>
 <label v-else>已保存的分析<select :value="session?.id??''" :disabled="busy" @change="openAnalysis(($event.target as HTMLSelectElement).value)">
<option value="" disabled>选择分析记录</option>
<option v-for="s in analyses" :key="s.id" :value="s.id">{{s.kind==='DAY'?'日':'周'}}复盘 · {{s.start}}</option>
</select>
</label>
 <div v-if="session" class="analysis-conversation">
<h3 v-if="desk">分析会话</h3>
<p>会话保留至 {{new Date(session.expiresAt).toLocaleString('zh-CN')}}；只分析，不生成或修改计划。使用的是建立会话时已同意的快照，事实变化后请重新预览。</p>
<article v-for="turn in session.turns" :key="turn.id">
<h3>{{aiState(turn.state)}}</h3>
<p class="review-prose">{{turn.message}}</p>
<p v-if="turn.reply" class="review-prose">{{turn.reply}}</p>
<p v-if="turn.error" class="helper-text">{{aiFailureGuidance(turn.state,turn.error)}}</p>
</article>
<PlanGrowText v-if="desk" v-model="message" label="与AI讨论" :maxlength="8000" :disabled="pending||busy||!!operation"/>
<label v-else>与AI讨论<textarea v-model="message" rows="4" maxlength="8000" :disabled="pending||busy||!!operation"/>
</label>
<div class="button-row">
<button class="btn primary" :disabled="busy||pending||!message.trim()||requiresConnection()" @click="send">发送分析请求</button>
<button class="btn" :disabled="busy" @click="saveAnalysisLocal().catch(e=>error=apiMessage(e))">保存讨论本机草稿</button>
<button class="btn" :disabled="busy||requiresConnection()" @click="refreshAnalysis">刷新核对结果</button>
<button class="btn" :disabled="busy||pending||requiresConnection()" @click="deleteAnalysis">删除分析会话</button>
</div>
<p class="helper-text">超时或结果未知时不自动重试、不自动退回占用，先刷新核对；手动业务和已保存文字仍可用。</p>
</div>
 <div id="reflection-ai-adjustment"></div>
 </section>
 <Teleport defer to="#reflection-ai-adjustment" :disabled="!desk">
 <section v-if="kind==='WEEK'&&current?.reviewed" :class="desk?'pc-adjustment':'section'">
<component :is="desk?'h3':'h2'">从建议到调整</component>
<details><summary>回顾最近已确认的调整</summary><p>只列当前会话保留期内的已确认调整；这是应用记录，不代表已获得效果，下一次周复盘可写下实际感受。</p><p v-if="!recentAdjustments.length">暂没有仍在保留期内的已确认调整。</p><router-link v-for="s in recentAdjustments" :key="s.id" class="reflection-item" :to="{path:'/ai',query:{session:s.id}}">{{new Date(s.createdAt).toLocaleString('zh-CN')}} · {{s.mode==='PLAN'?'周期计划':s.mode==='ROUTE'?'目标路线':'今日待办'}}调整</router-link></details>
<p>AI分析不会修改规划。如你主动决定调整，请在上方选择本人相关规划，再进入既有调整流程：重新同意载入、逐项比较、版本校验并确认。历史与已完成事项继续受保护。</p>
<router-link v-if="/^[a-f0-9-]{36}$/.test(target)" v-slot="{href}" :to="adjustmentLink" custom><a class="btn" :class="{'pc-reflection-system-link':desk}" :href="href" @click="checkTarget">预览所选对象的AI调整</a></router-link>
<p v-else>先在“选择一份相关规划”中读取并选择对象。</p>
<p class="helper-text">也可在计划、路线或待办详情中使用“AI调整”。目标路线仍是自由推进，不强加日期；这里不会删掉重建。</p>
 </section>
 </Teleport>
 <details class="section pc-reflection-settings">
<summary>{{separateDeviceRules?'复盘引导与节奏设置':'复盘引导与时间设置'}}</summary>
<form class="reflection-preferences" @submit.prevent="savePrefs">
<div class="pc-reflection-setting-grid">
<div class="pc-reflection-setting">
<h3 v-if="desk">复盘引导</h3>
<label class="check">
<input v-model="prefs.completionGuide" type="checkbox" :disabled="desk&&(busy||!prefsBaseline)"/>当天适用事项首次全部完成时，显示一次轻量引导</label>
<label v-if="desk" class="check"><input v-model="prefs.trendEnabled" type="checkbox" :disabled="busy||!prefsBaseline"/>符合两周记录和冷却条件时显示节奏讨论入口</label>
</div>
<div v-if="!separateDeviceRules" class="pc-reflection-setting">
<label class="check">
<input v-model="prefs.dailyEnabled" type="checkbox"/>日复盘定时提醒</label>
<PlanTimeInput v-if="desk" v-model="prefs.dailyTime" label="日复盘时间（北京时间）" :disabled="busy||!prefsBaseline" required minute-only/>
<label v-else>日复盘时间（北京时间）<input v-model="prefs.dailyTime" type="time" required/>
</label>
</div>
<div v-if="!separateDeviceRules" class="pc-reflection-setting">
<label class="check">
<input v-model="prefs.weeklyEnabled" type="checkbox"/>周复盘定时提醒</label>
<ScheduleSelect v-if="desk" :model-value="String(prefs.weekDay)" label="周复盘提醒日" :options="weekDayOptions" :disabled="busy||!prefsBaseline" @update:model-value="prefs.weekDay=Number($event)"/>
<label v-else>周复盘提醒日<select v-model.number="prefs.weekDay">
<option v-for="(day,i) in ['一','二','三','四','五','六','日']" :key="i" :value="i+1">星期{{day}}</option>
</select>
</label>
<PlanTimeInput v-if="desk" v-model="prefs.weeklyTime" label="周复盘时间（北京时间）" :disabled="busy||!prefsBaseline" required minute-only/>
<label v-else>周复盘时间（北京时间）<input v-model="prefs.weeklyTime" type="time" required/>
</label>
</div>
</div>
<label v-if="!desk" class="check">
<input v-model="prefs.trendEnabled" type="checkbox"/>符合两周记录和冷却条件时显示节奏讨论入口</label>
<div class="pc-reflection-settings-actions">
<button class="btn" :disabled="busy||requiresConnection()||desk&&!prefsBaseline">保存复盘引导设置</button>
<router-link v-if="separateDeviceRules" class="btn pc-reflection-system-link" to="/reminders#reflection-reminders">设置日周复盘提醒</router-link>
</div>
<p v-if="prefsError" class="error-text" role="alert">{{prefsError}}</p>
<button v-if="desk&&prefsError" class="btn" type="button" :disabled="loading||busy||requiresConnection()" @click="rereadGuide">重新读取设置</button>
<p v-if="!separateDeviceRules">日、周、待办收尾开关独立；相同时刻合并成一次系统通知。无适用事项、已完成对应复盘或免打扰时不发。系统通知仍须在“系统提醒”页单独开启，关闭浏览器不承诺投递。</p>
</form>
<router-link v-if="!separateDeviceRules" class="btn" to="/reminders">查看设备系统提醒</router-link>
</details>
</div>
</template>
<style scoped>
.review-fields{border:0;padding:0;margin:0;min-width:0}
.review-select,.item-filters,.self-report{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin:24px 0}.review-select{grid-template-columns:1fr 1fr auto auto;align-items:end}.reflection-page label{display:grid;gap:8px;margin:12px 0}.reflection-page .check{display:flex;align-items:flex-start;gap:10px;line-height:1.8}.check input{width:18px;min-height:18px;flex:0 0 18px;margin-top:5px}.reflection-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-left:1px solid var(--line);border-top:1px solid var(--line);margin:24px 0}.reflection-metrics article{padding:24px;border-bottom:1px solid var(--line);border-right:1px solid var(--line)}.reflection-metrics strong{font-size:48px;color:#002fa7;font-weight:500}.reflection-page p,.reflection-page small{line-height:1.8}.reflection-item{display:flex;justify-content:space-between;gap:20px;padding:16px 0;border-bottom:1px solid var(--line)}.reflection-item small{color:var(--muted)}.reflection-editor,.reflection-preferences{max-width:860px}.reflection-page textarea{width:100%;min-width:0}.button-row{flex-wrap:wrap}.review-conflict,.analysis-preview{padding:20px;background:#f7f7f8;border:1px solid var(--line);margin:20px 0}.analysis-preview pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:320px;overflow:auto}.analysis-conversation{max-width:860px;max-height:720px;overflow:auto;margin-top:24px}.analysis-conversation article{border-top:1px solid var(--line);padding:20px 0}.review-prose{white-space:pre-wrap;overflow-wrap:anywhere}.reflection-page details>summary{cursor:pointer;color:#002fa7}.reflection-page input,.reflection-page select{min-width:0;max-width:100%}@media(max-width:800px){.review-select{grid-template-columns:repeat(2,minmax(0,1fr))}.reflection-metrics{grid-template-columns:minmax(0,1fr)}.reflection-metrics article{padding:20px}.reflection-item{flex-direction:column;gap:8px}.self-report,.item-filters{grid-template-columns:minmax(0,1fr)}.reflection-page .button-row .btn{flex:1;min-width:140px}.analysis-conversation{max-height:70dvh}}
.pc-reflection .page-head{border:0;padding-block:12px 14px}
.pc-week-history-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;border-bottom:1px solid var(--line);padding-bottom:8px}
.pc-week-history-item{width:100%;display:grid;grid-template-columns:minmax(0,13em) minmax(0,1fr);justify-items:start;gap:8px 14px;text-align:left;border:0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
.pc-week-history-item[aria-current=true],.reflection-drafts button[aria-pressed=true]{color:var(--blue);background:var(--blue-soft)}
.reflection-drafts,.pc-adjustment{border-top:1px solid var(--line);padding:10px 0}
@media(max-width:720px){.pc-week-history-item{grid-template-columns:1fr}}
.pc-reflection .page-head .btn,.pc-reflection-tools a{text-decoration:none;text-align:center}
.pc-reflection .reflection-head--star{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px}
.reflection-duo-hearts{display:block;inline-size:clamp(34px,8vw,54px);block-size:auto;pointer-events:none}
.pc-reflection:has(.reflection-head--star) .reflection-metrics strong{color:var(--blue)}
.pc-reflection-workspace{display:contents}
.pc-reflection .pc-reflection-workspace{display:grid;grid-template-columns:minmax(0,1.75fr) minmax(0,1fr);grid-template-areas:"editor facts";gap:12px;align-items:start}
.pc-reflection-editor{grid-area:editor}.pc-reflection-facts{grid-area:facts}
.pc-reflection .pc-reflection-workspace>.section,.pc-reflection-select{min-width:0;margin:0 0 12px;padding:12px 15px;border:1px solid var(--line);border-radius:9px;background:var(--paper)}
.pc-reflection-tools,.pc-reflection-tools>.button-row{display:flex;gap:7px;flex-wrap:wrap;align-items:flex-end}
.pc-reflection-tools :deep(.schedule-date-control){min-width:170px}
.pc-reflection-tools :deep(.calendar-label){margin:0}
.pc-reflection-tools :deep(.calendar-trigger),.pc-reflection-tools .btn{min-height:36px}
.pc-reflection-tools .btn[aria-pressed=true]{color:var(--blue);background:var(--blue-soft);border-color:var(--blue);font-weight:700}
.pc-reflection-legacy{position:relative}
.pc-reflection .pc-reflection-legacy summary{display:flex;align-items:center;list-style:none}
.pc-reflection-legacy summary::-webkit-details-marker{display:none}
.pc-reflection-legacy>div{position:absolute;z-index:18;background:var(--paper);border:1px solid var(--line);border-radius:7px;padding:5px;margin-top:5px;display:grid;gap:4px;min-width:max-content}
.pc-reflection-period{margin:7px 0 0;color:var(--muted);font-size:.875rem}
.pc-reflection-period strong{margin-inline-end:8px;color:var(--ink)}
.pc-reflection .reflection-metrics{grid-template-columns:minmax(0,1fr);margin:9px 0;border:0}
.pc-reflection .reflection-metrics article{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 8px;padding:7px 0;border:0;border-top:1px solid var(--line)}
.pc-reflection .reflection-metrics :is(h3,p){margin:0}
.pc-reflection .reflection-metrics :is(p,small){grid-column:1/-1;color:var(--muted)}
.pc-reflection .reflection-metrics p{display:none}
.pc-reflection .reflection-metrics strong{font-size:1.25rem;font-weight:700;white-space:nowrap}
.pc-reflection .reflection-metrics strong small{font-size:.72rem;font-weight:400}
.pc-reflection .pc-reflection-items,.pc-reflection .pc-reflection-explain{margin-bottom:9px;padding:9px 15px;border:1px solid var(--line);border-radius:8px;background:var(--paper)}
.pc-reflection .pc-reflection-items[open]{padding-bottom:16px}
.pc-reflection .pc-reflection-items>.button-row,.pc-reflection .pc-ai-prepare>details>.button-row{margin-top:12px}
.pc-reflection-details summary:focus-visible{outline:2px solid var(--blue);outline-offset:3px}
.pc-reflection-details .reflection-item{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto) 16px;align-items:center;gap:6px 12px;text-decoration:none;color:var(--ink);padding:9px 8px;border-radius:6px;overflow-wrap:anywhere}
.pc-reflection-details .reflection-item:hover,.pc-reflection-details .reflection-item:focus-visible{background:var(--blue-soft);color:var(--blue)}
.pc-reflection-details .reflection-item:focus-visible{outline:2px solid var(--blue);outline-offset:-2px}
.pc-reflection-details .reflection-item svg{width:16px;fill:none;stroke:var(--blue);stroke-width:1.5}
@media(max-width:640px){.pc-reflection-details .reflection-item{grid-template-columns:minmax(0,1fr) 16px}.pc-reflection-details .reflection-item small{grid-column:1;grid-row:2}.pc-reflection-details .reflection-item svg{grid-column:2;grid-row:1/3}}
.pc-reflection-total{margin:8px 0;color:var(--muted);font-size:.875rem}
.pc-reflection-total strong{color:var(--ink)}
.pc-reflection :deep(.grow-field){margin-bottom:9px}
.pc-reflection :deep(.grow-field label){margin:0}
.pc-reflection .self-report,.pc-reflection .item-filters{margin:7px 0;gap:8px}
.pc-reflection .pc-reflection-ai,.pc-reflection .pc-reflection-settings{min-width:0;margin-block:12px;padding:14px 16px;border:1px solid var(--line);border-radius:9px;background:var(--paper)}
.pc-reflection .pc-reflection-ai :is(h2,h3),.pc-reflection .pc-reflection-setting h3{margin:0}
.pc-reflection .pc-ai-prepare,.pc-reflection .pc-ai-history,.pc-reflection .analysis-conversation{margin-top:12px;padding:10px 12px;border:1px solid var(--line);border-radius:7px}
.pc-reflection .analysis-conversation{max-width:none;max-height:none;overflow:visible}
.pc-reflection .pc-ai-history .schedule-select{max-width:340px;margin-top:8px}
.pc-reflection .reflection-preferences{max-width:none}
.pc-reflection .pc-reflection-setting-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:12px}
.pc-reflection .pc-reflection-setting{min-width:0;padding:9px 10px;border:1px solid var(--line);border-radius:7px}
.pc-reflection .pc-reflection-setting :deep(.plan-time),.pc-reflection .pc-reflection-setting :deep(.schedule-select){margin-top:8px}
.pc-reflection .pc-reflection-setting :deep(.plan-time label){margin:0}
.pc-reflection .pc-reflection-settings-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px}
.pc-reflection-system-link{display:inline-flex;align-items:center;justify-content:center;text-align:center;text-decoration:none}
@media(max-width:1040px){.pc-reflection .pc-reflection-workspace{grid-template-columns:minmax(0,1fr);grid-template-areas:"editor" "facts"}}
@media(max-width:760px){.pc-reflection .pc-reflection-setting-grid{grid-template-columns:minmax(0,1fr)}}
@media(max-width:530px){.pc-reflection-tools>.button-row{flex:0 0 100%}.pc-reflection-tools>.button-row .btn{flex:1;min-width:0}.pc-reflection .self-report{grid-template-columns:minmax(0,1fr)}}
.pc-reflection--star{
  --reflection-star-band:#f5edf8;--reflection-star-border:#d6c6e4;--reflection-star-ink:#513280;--reflection-star-accent:#533487;
}
.pc-reflection--star .reflection-head--star{
  margin-bottom:12px;padding:12px 14px;border:1px solid var(--reflection-star-border);border-inline-start:3px solid #bc465b;
  border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--reflection-star-band));
}
.pc-reflection--star :is(.page-head h1,.pc-reflection-workspace>.section>h2,.pc-week-history>h2,.pc-reflection-period strong){color:var(--reflection-star-ink)}
.pc-reflection--star :is(.pc-reflection-select,.pc-reflection-workspace>.section,.pc-reflection-items,.pc-reflection-explain,.pc-week-history){border-color:var(--reflection-star-border);border-radius:10px}
.pc-reflection--star .pc-reflection-select{background:var(--reflection-star-band)}
.pc-reflection--star .pc-reflection-workspace>.section>h2{
  margin:-12px -15px 12px;padding:10px 15px;border-bottom:1px solid var(--reflection-star-border);
  border-start-start-radius:inherit;border-start-end-radius:inherit;background:var(--reflection-star-band);
}
.pc-reflection--star .reflection-metrics{gap:6px}
.pc-reflection--star .reflection-metrics article{
  padding:7px 9px;border:1px solid var(--reflection-star-border);border-radius:7px;background:var(--reflection-star-band);
}
.pc-reflection--star :is(.pc-reflection-explain,.pc-reflection-items)>summary{color:var(--reflection-star-ink)}
.pc-reflection--star .pc-reflection-details .reflection-item:hover,.pc-reflection--star .pc-reflection-details .reflection-item:focus-visible{background:var(--reflection-star-band);color:var(--reflection-star-ink)}
.pc-reflection--star .pc-reflection-details .reflection-item svg{stroke:var(--reflection-star-ink)}
.pc-reflection--star :is(.pc-reflection-select,.pc-reflection-editor,.pc-reflection-details,.pc-week-history) .btn:not(.primary,.danger,[aria-pressed=true]):not(:disabled){color:var(--reflection-star-ink)}
.pc-reflection--star :is(.pc-reflection-select,.pc-reflection-editor,.pc-reflection-details) .btn:not(.primary,.danger,[aria-pressed=true]):not(:disabled){border-color:var(--reflection-star-border)}
.pc-reflection--star :is(.pc-reflection-select,.pc-reflection-editor,.pc-reflection-details,.pc-week-history) .btn:not(.primary,.danger,[aria-pressed=true]):hover:not(:disabled){background:var(--reflection-star-band)}
.pc-reflection--star :is(.pc-reflection-tools,.reflection-drafts) .btn[aria-pressed=true],
.pc-reflection--star .pc-reflection-editor .btn.primary:not(:disabled){
  color:#fff;background:var(--reflection-star-accent);border-color:var(--reflection-star-accent);
}
.pc-reflection--star :is(.pc-reflection-tools,.reflection-drafts) .btn[aria-pressed=true]:hover:not(:disabled),
.pc-reflection--star .pc-reflection-editor .btn.primary:hover:not(:disabled){background:#43276f;border-color:#43276f}
.pc-reflection--star .pc-week-history-item[aria-current=true]{color:var(--reflection-star-ink);background:#eee3f7;box-shadow:inset 2px 0 var(--reflection-star-accent)}
.pc-reflection--star :is(.btn,summary,.reflection-item):focus-visible{outline:2px solid #2557bd;outline-offset:2px}
</style>
