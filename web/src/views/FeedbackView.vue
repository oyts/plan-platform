<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import axios from 'axios';
import appPackage from '../../package.json';
import { api, apiMessage, currentQueueOwner, serverScope } from '@/api/client';
import { isAndroid, isDesktop } from '@/desktop';
import { requiresConnection } from '@/connectionState';
import { listOperations } from '@/offlineQueue';
import { useAuthStore } from '@/stores/auth';
import { feedbackCategories, feedbackStatuses, newFeedback, safeDiagnostic, type FeedbackCategory, type FeedbackDetail, type FeedbackStatus, type FeedbackSummary } from '@/feedbackModel';
import { feedbackFailure, feedbackServer } from '@/feedbackDiagnostics';
import { loadFeedbackDraft, removeFeedbackDraft, saveFeedbackDraft } from '@/feedbackStorage';
import { downloadFile } from '@/download';
import type { PageResponse } from '@/types';
import { usesAdminWorkspaceLayout, usesAndroidPilotLayout, usesWebPilotLayout, usesWorkspaceLayout, usesWebWorkspaceLayout } from '@/workspaceLayout';
import { provideStarboundFields } from '@/ui-foundation/starboundFields';
import AppSheet from '@/components/AppSheet.vue';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import PlanGrowText from '@/components/PlanGrowText.vue';
import PlanTagPill from '@/components/PlanTagPill.vue';

const props=withDefaults(defineProps<{adminMode?:boolean}>(),{adminMode:false});
const compact=computed(()=>!props.adminMode&&(usesWorkspaceLayout()||usesAndroidPilotLayout('/feedback')));
const adminCompact=computed(()=>props.adminMode&&usesAdminWorkspaceLayout());
const starSurfaces=provideStarboundFields(() => props.adminMode?usesAdminWorkspaceLayout():usesWebPilotLayout('/feedback')||usesAndroidPilotLayout('/feedback'));
const adminStar=computed(()=>adminCompact.value&&starSurfaces.value);
const sheetMode=computed(()=>compact.value||adminCompact.value);
const auth=useAuthStore(), owner=currentQueueOwner(), scope=serverScope();
const draft=reactive(newFeedback()), saved=ref(JSON.stringify(draft)), reply=ref('');
const busy=ref(false), ready=ref(false), error=ref(''), notice=ref(''), admin=ref(props.adminMode), status=ref('ALL'), page=ref(0);
const storageError=ref('');
const composeOpen=ref(!props.adminMode);
const rows=ref<PageResponse<FeedbackSummary>|null>(null), selected=ref<FeedbackDetail|null>(null), handling=ref<FeedbackStatus>('IN_PROGRESS');
const preview=ref(false), consent=ref(false);
const previewHeading=ref<HTMLElement>(), previewButton=ref<HTMLButtonElement>();
const listLoading=ref(true), listError=ref(''), ticketLoading=ref(false), ticketError=ref(''), ticketTarget=ref('');
const sheetOpen=ref(false), detailNotice=ref(''), detailError=ref(''), inboxHeading=ref<HTMLElement>();
const refreshRequired=ref(false);
const categoryChoices=Object.entries(feedbackCategories).map(([value,label])=>({value,label}));
const statusChoices=[{value:'ALL',label:'全部'},...Object.entries(feedbackStatuses).map(([value,label])=>({value,label}))];
const handlingChoices=statusChoices.slice(1);
const queues=[{value:'PENDING',label:'待处理',states:['OPEN','IN_PROGRESS','NEEDS_INFO']},{value:'HANDLED',label:'已处理',states:['RESOLVED','CLOSED']}] as const;
type FeedbackQueue=typeof queues[number]['value'];
const queue=ref<FeedbackQueue>('PENDING');
const activeQueue=computed(()=>queues.find(group=>group.value===queue.value)!);
const queueChoices=computed(()=>[{value:'ALL',label:'全部状态'},...activeQueue.value.states.map(value=>({value,label:feedbackStatuses[value]}))]);
const listStatus=computed(()=>adminCompact.value&&status.value==='ALL'?queue.value:status.value);
const detailReady=computed(()=>!!selected.value&&selected.value.ticket.id===ticketTarget.value);
const statusColor:Record<FeedbackStatus,string>={OPEN:'#98610a',IN_PROGRESS:'#002fa7',NEEDS_INFO:'#7046a8',RESOLVED:'#047857',CLOSED:'#526074'};
let detailTrigger:HTMLElement|undefined, detailScroll=0;
let active=true, listRead=0, ticketRead=0;
const dirty=computed(()=>JSON.stringify(draft)!==saved.value);
const statusEdited=computed(()=>adminCompact.value&&selected.value!==null&&handling.value!==selected.value.ticket.status);
const edited=computed(()=>dirty.value||Boolean(reply.value.trim())||statusEdited.value);
const requiresHandlingNote=computed(()=>['NEEDS_INFO','RESOLVED','CLOSED'].includes(handling.value));
const valid=computed(()=>[draft.title,draft.steps,draft.expectedResult,draft.actualResult].every(value=>value.trim().length>0));
const root=computed(()=>admin.value?'/admin/feedback':'/feedback');
const inContext=()=>active&&owner===currentQueueOwner()&&scope===serverScope();
function clean(){saved.value=JSON.stringify(draft);}
watch(()=>[draft.title,draft.steps,draft.category,draft.expectedResult,draft.actualResult,draft.diagnostic],()=>{preview.value=false;consent.value=false;});
async function showPreview(){
  preview.value=true;consent.value=false;
  if(compact.value){await nextTick();previewHeading.value?.focus();}
}
async function closePreview(){
  preview.value=false;consent.value=false;
  await nextTick();previewButton.value?.focus();
}
async function saveLocal(){
  if(!owner||busy.value||!ready.value)return;busy.value=true;error.value='';notice.value='';
  try{await saveFeedbackDraft(scope,owner,JSON.parse(JSON.stringify(draft)));if(inContext()){clean();notice.value='反馈草稿已保存在当前设备，仅当前服务器和账号可读取；尚未发送。';}}
  catch(e){error.value=apiMessage(e);}finally{busy.value=false;}
}
async function loadList():Promise<void>{
  const n=++listRead;
  if(requiresConnection()){rows.value=null;listLoading.value=false;listError.value='';return;}
  const path=root.value;
  if(!sheetMode.value)error.value='';
  listLoading.value=true;listError.value='';
  try{
    const data=(await api.get<PageResponse<FeedbackSummary>>(path,{params:{status:listStatus.value,page:page.value,size:sheetMode.value?5:10}})).data;
    if(inContext()&&n===listRead){
      if(adminCompact.value&&page.value>Math.max(0,data.totalPages-1)){page.value=Math.max(0,data.totalPages-1);return void await loadList();}
      rows.value=data;
    }
  }
  catch(e){if(inContext()&&n===listRead){if(sheetMode.value)listError.value=apiMessage(e);else error.value=apiMessage(e);}}
  finally{if(inContext()&&n===listRead)listLoading.value=false;}
}
async function readTicket(id:string,event?:MouseEvent){
  const same=id===ticketTarget.value;
  if(!sheetMode.value||!same){
    if((reply.value.trim()||statusEdited.value)&&!confirm(adminCompact.value?'当前处理说明或状态尚未保存，确定切换反馈吗？':'当前补充文字尚未发送，切换反馈会丢失它。确定切换吗？'))return;
    reply.value='';detailNotice.value='';detailError.value='';refreshRequired.value=false;
    if(adminCompact.value)selected.value=null;
  }
  if(sheetMode.value){
    detailTrigger=event?.currentTarget instanceof HTMLElement?event.currentTarget:undefined;
    detailScroll=window.scrollY;sheetOpen.value=true;
  }
  await refreshTicket(id,adminCompact.value&&same&&statusEdited.value&&!refreshRequired.value);
}
async function closeDetail(){
  if(busy.value)return;
  sheetOpen.value=false;ticketRead++;ticketLoading.value=false;
  await nextTick();
  if(!active||sheetOpen.value)return;
  window.scrollTo({top:detailScroll,behavior:'instant'});
  const fallback=Array.from(document.querySelectorAll<HTMLButtonElement>('.pc-feedback-page [data-feedback-item]')).find(button=>button.dataset.feedbackItem===ticketTarget.value);
  const focus=detailTrigger?.isConnected?detailTrigger:fallback??inboxHeading.value;
  focus?.focus({preventScroll:true});
}
async function refreshTicket(id=selected.value?.ticket.id, keepHandling=false){
  if(!id)return;const n=++ticketRead;
  if(!sheetMode.value)error.value='';
  ticketTarget.value=id;ticketLoading.value=true;ticketError.value='';detailError.value='';
  try{
    const data=(await api.get<FeedbackDetail>(`${root.value}/${id}`)).data;
    if(inContext()&&n===ticketRead){
      selected.value=data;if(!keepHandling)handling.value=data.ticket.status;
      if(refreshRequired.value)detailNotice.value='已读取最新记录，处理说明已保留。请核对状态后再保存。';
      refreshRequired.value=false;
    }
  }
  catch(e){if(inContext()&&n===ticketRead){if(sheetMode.value)ticketError.value=apiMessage(e);else error.value=apiMessage(e);}}
  finally{if(inContext()&&n===ticketRead)ticketLoading.value=false;}
}
async function chooseAdmin(value:boolean,compose=false){if(busy.value||reply.value.trim()&&!confirm('切换列表将丢失尚未发送的补充文字，确定继续吗？'))return;admin.value=value;composeOpen.value=compose;page.value=0;ticketRead++;ticketTarget.value='';ticketLoading.value=false;ticketError.value='';selected.value=null;reply.value='';rows.value=null;await loadList();}
async function filter(){page.value=0;await loadList();}
function chooseQueue(value:FeedbackQueue){if(busy.value||queue.value===value)return;queue.value=value;status.value='ALL';void filter();}
async function move(delta:number){page.value+=delta;await loadList();}
async function diagnostic(){
  if(!owner||busy.value||draft.uncertain)return;busy.value=true;error.value='';
  try{
    const operations=await listOperations(owner);
    const summary=safeDiagnostic({schemaVersion:1,clientVersion:appPackage.version,platform:isAndroid()?'ANDROID':isDesktop()?'WINDOWS':'WEB',...feedbackServer(scope),...feedbackFailure(JSON.stringify([scope,owner])),queueCount:operations.length,conflictCount:operations.filter(row=>row.status==='CONFLICT').length});
    if(inContext())draft.diagnostic=summary;
  }catch(e){error.value=`无法生成诊断摘要：${apiMessage(e)}。可不附带诊断，直接反馈。`;}finally{busy.value=false;}
}
function removeDiagnostic(){draft.diagnostic=null;}
async function exportDiagnostic(){if(draft.diagnostic)try{await downloadFile(new Blob([`# 计划舱脱敏诊断\n\n${JSON.stringify(draft.diagnostic,null,2)}\n`],{type:'text/markdown;charset=utf-8'}),'plan-feedback-diagnostic.md');}catch(e){error.value=apiMessage(e);}}
async function submit(){
  if(!owner||busy.value||!ready.value||!valid.value||!preview.value||!consent.value||requiresConnection())return;
  busy.value=true;error.value='';notice.value='';
  // Persist the exact body and key before dispatch. A lost response must not turn into a second ticket.
  const wasUncertain=draft.uncertain;let dispatched=false;draft.uncertain=true;
  try{
    await saveFeedbackDraft(scope,owner,JSON.parse(JSON.stringify(draft)));clean();
    const {uncertain:_,...body}=JSON.parse(JSON.stringify(draft));
    dispatched=true;
    const result=(await api.post<FeedbackDetail>('/feedback',body)).data;
    if(!inContext())return;
    await removeFeedbackDraft(scope,owner);
    Object.assign(draft,newFeedback());clean();preview.value=false;consent.value=false;
    admin.value=false;composeOpen.value=false;ticketRead++;ticketTarget.value=result.ticket.id;ticketLoading.value=false;ticketError.value='';selected.value=result;reply.value='';page.value=0;status.value='ALL';
    if(compact.value){detailTrigger=undefined;detailScroll=0;detailNotice.value='反馈已发送。';detailError.value='';sheetOpen.value=true;}
    notice.value='反馈已发送。可在下方查看处理状态与管理员回复。';await loadList();
  }catch(e){
    if(!inContext())return;
    // Only definite rejection before creation unlocks editing. A replay conflict stays frozen for investigation.
    if(!dispatched||!wasUncertain&&axios.isAxiosError(e)&&[400,401,403,429].includes(e.response?.status??0)){
      draft.uncertain=false;try{await saveFeedbackDraft(scope,owner,JSON.parse(JSON.stringify(draft)));clean();}catch{ /* Leave dirty and warn through the main error. */ }
    }
    error.value=`${apiMessage(e)}${draft.uncertain?' 原提交内容和编号已保留；请联网后重新预览并重试同一份，不要重复新建。':''}`;
  }finally{busy.value=false;}
}
async function sendReply(){
  if(!selected.value||busy.value||requiresConnection()||(!admin.value&&!reply.value.trim())||
    (sheetMode.value&&(ticketLoading.value||Boolean(ticketError.value)))||
    (adminCompact.value&&(refreshRequired.value||(requiresHandlingNote.value&&!reply.value.trim()))))return;
  busy.value=true;error.value='';notice.value='';const item=selected.value;
  detailError.value='';detailNotice.value='';
  try{
    const data=admin.value?(await api.put<FeedbackDetail>(`${root.value}/${item.ticket.id}`,{status:handling.value,body:reply.value,version:item.ticket.version})).data
      :(await api.post<FeedbackDetail>(`${root.value}/${item.ticket.id}/replies`,{body:reply.value,version:item.ticket.version})).data;
    if(inContext()){selected.value=data;handling.value=data.ticket.status;reply.value='';const result=admin.value?'处理记录已保存。':'补充已发送，反馈重新进入待处理列表。';if(sheetMode.value)detailNotice.value=result;else notice.value=result;await loadList();}
  }catch(e){
    if(inContext()){
      if(adminCompact.value&&axios.isAxiosError(e)&&e.response?.status===409)refreshRequired.value=true;
      const result=`${apiMessage(e)} 当前文字仍保留；可读取最新记录后核对再提交。`;
      if(sheetMode.value)detailError.value=result;else error.value=result;
    }
  }finally{busy.value=false;}
}
function mayLeave(){return !currentQueueOwner()||!busy.value&&(!edited.value||confirm('反馈有尚未保存在本机的修改或未发送的补充，确定离开吗？'));}
function beforeUnload(event:BeforeUnloadEvent){if(edited.value||busy.value){event.preventDefault();event.returnValue='';}}
onBeforeRouteLeave(mayLeave);
onMounted(async()=>{window.addEventListener('beforeunload',beforeUnload);try{if(owner&&!props.adminMode){const row=await loadFeedbackDraft(scope,owner);if(inContext()&&row){Object.assign(draft,row);clean();notice.value='已恢复当前设备的反馈草稿，尚未自动发送。';}}ready.value=true;}catch(e){storageError.value=apiMessage(e);/* Do not overwrite an unreadable draft. */}await loadList();});
onUnmounted(()=>{active=false;listRead++;ticketRead++;window.removeEventListener('beforeunload',beforeUnload);});
</script>

<template><div class="page feedback-page" :class="{'pc-feedback-page':sheetMode,'pc-admin-feedback':adminCompact,'pc-admin-feedback--star':adminStar,'pc-feedback-page--star':!props.adminMode&&starSurfaces}">
  <header class="page-head"><div><p v-if="!sheetMode" class="feedback-eyebrow">一起改进计划舱</p><h1>{{props.adminMode?'反馈处理':'反馈与诊断'}}</h1><p>{{compact?'反馈仅你和管理员可见。':props.adminMode?'仅处理用户主动提交的反馈，不进入成员的私人计划或AI对话。':'告诉我们遇到了什么。你的反馈仅本人和管理员可见，不会公开展示。'}}</p></div><router-link v-if="!props.adminMode" class="btn" to="/learn">查看使用教学</router-link></header>
  <nav v-if="!props.adminMode" class="button-row feedback-tabs" aria-label="反馈功能"><button class="btn" :aria-pressed="composeOpen&&!admin" :disabled="busy" @click="chooseAdmin(false,true)">填写反馈</button><button class="btn" :aria-pressed="!composeOpen&&!admin" :disabled="busy" @click="chooseAdmin(false)">我的反馈</button><router-link v-if="auth.user?.role==='ADMIN'" class="btn" to="/admin/feedback">前往管理中心处理反馈</router-link></nav>
  <p v-if="error" class="error-text" role="alert">{{error}}</p><p v-if="notice" class="success-text" role="status">{{notice}}</p>
  <p v-if="storageError" class="error-text" role="alert">{{storageError}} 本机草稿暂不可读取，为避免覆盖，已暂停新建反馈；请勿清理存储。</p>
  <p v-if="requiresConnection()" class="feedback-offline" role="status">当前离线：可编辑并手动保存本机反馈草稿。提交、历史与处理回复需要联网，不会加入任务同步队列。</p>
  <div class="feedback-layout" :class="{'feedback-layout--single':admin||!composeOpen}"><section v-show="composeOpen&&!admin" class="feedback-compose" aria-labelledby="feedback-create"><h2 id="feedback-create">写一条反馈</h2>
    <p class="helper-text">{{compact?'请勿填写密码、验证码、邀请链接、API Key 或私人信息。此处仅接收文字。':'请勿填写密码、验证码、邀请链接、API Key、私人计划或其他人的信息。首版不接收附件、截图或完整日志。'}}</p>
    <p v-if="draft.uncertain" class="feedback-offline">上次发送结果尚未确认，内容已锁定。可先查阅“我的反馈”，或原样重试；服务端会按同一编号防止重复创建。</p>
    <form @submit.prevent="submit"><fieldset :disabled="busy||!ready||draft.uncertain">
      <ScheduleSelect v-if="compact" :model-value="draft.category" label="反馈分类" :options="categoryChoices" :disabled="busy||!ready||draft.uncertain" @update:model-value="draft.category=$event as FeedbackCategory"/>
      <label v-else>反馈分类<select v-model="draft.category"><option v-for="(label,key) in feedbackCategories" :key="key" :value="key">{{label}}</option></select></label>
      <label>问题摘要<input v-model="draft.title" maxlength="120" required placeholder="例如：教学日期提示不清楚"/></label>
      <template v-if="compact">
        <PlanGrowText v-model="draft.steps" class="pc-feedback-steps" label="操作步骤" :maxlength="4000" required placeholder="从哪个入口开始，进行了哪些操作？"/>
        <PlanGrowText v-model="draft.expectedResult" label="期望的结果" :maxlength="2000" required/>
        <PlanGrowText v-model="draft.actualResult" label="实际的结果" :maxlength="2000" required/>
      </template>
      <template v-else>
        <label>操作步骤<textarea v-model="draft.steps" rows="4" maxlength="4000" required placeholder="从哪个入口开始，进行了哪些操作？请使用不含私人数据的例子。"/></label>
        <label>期望的结果<textarea v-model="draft.expectedResult" rows="3" maxlength="2000" required/></label>
        <label>实际的结果<textarea v-model="draft.actualResult" rows="3" maxlength="2000" required/></label>
      </template>
    </fieldset>
    <section class="feedback-diagnostic" aria-label="可选诊断摘要"><h3>可选 · 脱敏诊断</h3><p>只包含版本、平台、时间、错误分类、随机关联编号与队列数量。不包含任务内容、账号、设备序列号或网络地址。不会自动上传。</p>
      <button v-if="!draft.diagnostic" class="btn" type="button" :disabled="busy||draft.uncertain" @click="diagnostic">生成并查看诊断摘要</button>
      <template v-else><pre data-testid="diagnostic-preview">{{JSON.stringify(draft.diagnostic,null,2)}}</pre><div class="button-row"><button class="btn" type="button" @click="exportDiagnostic">仅导出诊断到本机</button><button class="btn" type="button" :disabled="busy||draft.uncertain" @click="removeDiagnostic">不附带诊断</button></div></template>
    </section>
    <div class="button-row feedback-draft-actions"><button class="btn" type="button" :disabled="busy||!ready" @click="saveLocal">保存本机草稿</button><button ref="previewButton" class="btn" :class="{primary:compact&&!preview}" type="button" :disabled="busy||!ready||!valid" @click="showPreview">预览待发送内容</button></div>
    <p class="helper-text feedback-draft-status">本机草稿需手动保存，不跨设备同步。{{dirty?'有尚未保存的修改。':'当前输入无未保存修改。'}}</p>
    <section v-if="preview" class="feedback-preview" aria-label="发送前预览">
      <h3 ref="previewHeading" :tabindex="compact?-1:undefined">发送前核对</h3>
      <dl><dt>分类</dt><dd>{{feedbackCategories[draft.category]}}</dd><dt>摘要</dt><dd>{{draft.title}}</dd><dt>步骤</dt><dd>{{draft.steps}}</dd><dt>期望</dt><dd>{{draft.expectedResult}}</dd><dt>实际</dt><dd>{{draft.actualResult}}</dd><dt>诊断</dt><dd>{{draft.diagnostic?(compact?'附带以下诊断摘要':'附带上方显示的诊断摘要'):'不附带'}}</dd></dl>
      <pre v-if="compact&&draft.diagnostic" aria-label="即将附带的诊断摘要">{{JSON.stringify(draft.diagnostic,null,2)}}</pre>
      <label class="feedback-check"><input v-model="consent" type="checkbox"/>我已核对内容不含敏感信息，同意将以上内容发送给管理员。</label>
      <div :class="compact?'button-row':undefined"><button class="btn primary" :disabled="busy||!consent||requiresConnection()">{{busy?'正在保存并提交…':draft.uncertain?'重试同一份反馈':'确认发送反馈'}}</button><button v-if="compact" class="btn" type="button" :disabled="busy" @click="closePreview">关闭预览</button></div>
    </section>
    </form>
  </section>
  <section class="feedback-inbox" aria-labelledby="feedback-inbox">
    <header class="feedback-inbox-head">
      <h2 id="feedback-inbox" ref="inboxHeading" :tabindex="sheetMode?-1:undefined">{{adminCompact?'反馈列表':admin?'管理员处理':'我的反馈'}}</h2>
      <div v-if="sheetMode&&rows&&rows.totalPages>1&&!listLoading&&!listError&&!requiresConnection()" class="feedback-pager button-row" role="group" aria-label="反馈记录分页">
        <button class="btn" type="button" :disabled="busy||page===0" @click="move(-1)">上一页</button>
        <span role="status">第 {{page+1}} / {{rows.totalPages}} 页</span>
        <button class="btn" type="button" :disabled="busy||page>=rows.totalPages-1" @click="move(1)">下一页</button>
      </div>
    </header>
    <div v-if="adminCompact" class="pc-feedback-queues" role="group" aria-label="反馈分组"><button v-for="group in queues" :key="group.value" class="btn" type="button" :aria-pressed="queue===group.value" :disabled="busy" @click="chooseQueue(group.value)">{{group.label}}</button></div>
    <div class="feedback-filters">
      <ScheduleSelect v-if="sheetMode || (usesWorkspaceLayout() && admin)" v-model="status" label="处理状态" :options="adminCompact?queueChoices:statusChoices" :disabled="busy||(sheetMode&&requiresConnection())" @update:model-value="filter"/>
      <label v-else>处理状态<select v-model="status" :disabled="busy" @change="filter"><option value="ALL">全部</option><option v-for="(label,key) in feedbackStatuses" :key="key" :value="key">{{label}}</option></select></label>
      <button class="btn" :disabled="busy||requiresConnection()||(sheetMode&&listLoading)" @click="loadList">刷新列表</button>
    </div>
    <p v-if="sheetMode&&requiresConnection()" class="helper-text">联网后可读取反馈记录。</p>
    <p v-else-if="sheetMode&&listLoading" class="helper-text" role="status">正在读取反馈记录…</p>
    <p v-else-if="sheetMode&&listError" class="error-text" role="alert">未能读取反馈列表：{{listError}}</p>
    <p v-else-if="!rows" class="helper-text">{{sheetMode?'点击「刷新列表」读取反馈。':'联网后可读取反馈记录。草稿不会自动发送。'}}</p><p v-else-if="!rows.content.length" class="empty">{{sheetMode&&status!=='ALL'?'没有符合所选状态的反馈。':adminCompact?`暂无${activeQueue.label}反馈。`:'这个列表还没有反馈。'}}</p>
    <template v-if="!sheetMode||(!listLoading&&!listError&&!requiresConnection())">
      <p v-if="adminCompact&&rows&&rows.totalElements" class="pc-admin-feedback-count">{{status==='ALL'?activeQueue.label:feedbackStatuses[status as FeedbackStatus]}} · 共 {{rows.totalElements}} 条</p>
      <button v-for="item in rows?.content" :key="item.id" class="feedback-item" :data-feedback-item="sheetMode?item.id:undefined" :aria-haspopup="sheetMode?'dialog':undefined" :aria-current="(sheetMode?ticketTarget:selected?.ticket.id)===item.id?'true':undefined" :disabled="busy" @click="readTicket(item.id,$event)">
        <template v-if="adminCompact"><span class="pc-feedback-item-copy"><strong>{{item.title}}</strong><small>{{feedbackCategories[item.category]}}</small></span><PlanTagPill :name="feedbackStatuses[item.status]" :color="statusColor[item.status]"/><time :datetime="item.updatedAt">{{new Date(item.updatedAt).toLocaleString('zh-CN')}}</time></template>
        <template v-else><span class="feedback-status">{{feedbackStatuses[item.status]}} · {{feedbackCategories[item.category]}}</span><strong>{{item.title}}</strong><small>{{new Date(item.updatedAt).toLocaleString('zh-CN')}}</small></template>
      </button>
      <footer v-if="!adminCompact&&rows&&(!sheetMode||rows.totalElements>0)" class="pagination-bar"><span>共 {{rows.totalElements}} 条</span><div class="button-row" v-if="!sheetMode&&rows.totalPages>1"><button class="btn" :disabled="busy||page===0" @click="move(-1)">上一页</button><button class="btn" :disabled="busy||page>=rows.totalPages-1" @click="move(1)">下一页</button></div></footer>
    </template>
    <component :is="sheetMode?AppSheet:'div'" v-show="sheetMode||selected" v-bind="sheetMode?{open:sheetOpen,title:adminCompact?'处理反馈':'反馈详情',titleId:'pc-feedback-detail-heading',class:['pc-feedback-sheet',{'pc-admin-feedback-sheet':adminCompact,'pc-admin-feedback-sheet--star':adminStar}],busy,initialFocus:'.sheet-close',exactBackdrop:true,fitWebViewport:usesWebWorkspaceLayout()||(!props.adminMode&&usesAndroidPilotLayout('/feedback'))}:{}" @close="closeDetail">
    <p v-if="sheetMode&&!adminCompact&&detailNotice" class="success-text" role="status">{{detailNotice}}</p>
    <p v-if="sheetMode&&!adminCompact&&detailError" class="error-text" role="alert">{{detailError}}</p>
    <p v-if="sheetMode&&ticketLoading" class="helper-text" role="status">正在读取反馈详情…</p>
    <div v-if="sheetMode&&ticketError"><p class="error-text" role="alert">未能读取反馈详情：{{ticketError}}</p><button class="btn" type="button" :disabled="busy||requiresConnection()" @click="refreshTicket(ticketTarget)">重试读取详情</button></div>
    <article v-if="selected&&(!sheetMode||selected.ticket.id===ticketTarget)" class="feedback-detail" aria-label="反馈详情">
      <header v-if="adminCompact" class="pc-admin-ticket-title"><h3>{{selected.ticket.title}}</h3><PlanTagPill :name="feedbackStatuses[selected.ticket.status]" :color="statusColor[selected.ticket.status]"/><p>{{feedbackCategories[selected.ticket.category]}} · 更新于 {{new Date(selected.ticket.updatedAt).toLocaleString('zh-CN')}}</p></header>
      <template v-else><p class="feedback-status">{{feedbackStatuses[selected.ticket.status]}} · {{selected.ticket.id}}</p><h3>{{selected.ticket.title}}</h3></template>
      <section v-if="adminCompact" class="pc-admin-report"><h4>反馈原文</h4><dl><dt>操作步骤</dt><dd>{{selected.steps}}</dd><dt>期望结果</dt><dd>{{selected.expectedResult}}</dd><dt>实际结果</dt><dd>{{selected.actualResult}}</dd></dl></section>
      <dl v-else><dt>操作步骤</dt><dd>{{selected.steps}}</dd><dt>期望结果</dt><dd>{{selected.expectedResult}}</dd><dt>实际结果</dt><dd>{{selected.actualResult}}</dd></dl>
      <details v-if="!adminCompact&&selected.diagnostic"><summary>已提交的诊断摘要</summary><pre>{{JSON.stringify(selected.diagnostic,null,2)}}</pre></details>
      <div :class="{'pc-admin-history':adminCompact}"><h3>{{adminCompact?'补充与处理记录':'处理与补充'}}</h3><p v-if="!selected.messages.length" class="helper-text">{{adminCompact?'暂无补充或处理记录。':'暂时没有处理记录。'}}</p><ol class="feedback-messages"><li v-for="message in selected.messages" :key="message.id" :class="{'by-admin':adminCompact&&message.authorKind==='ADMIN'}"><header><strong>{{adminCompact?(message.authorKind==='ADMIN'?'管理员处理':'用户补充'):(message.authorKind==='ADMIN'?'管理员':'反馈用户')}}</strong><time :datetime="message.createdAt">{{new Date(message.createdAt).toLocaleString('zh-CN')}}</time></header><p>{{message.body}}</p></li></ol></div>
      <form v-if="!adminCompact" @submit.prevent="sendReply">
        <ScheduleSelect v-if="admin&&usesAdminWorkspaceLayout()" :model-value="handling" label="更新状态" :options="handlingChoices" :disabled="busy" @update:model-value="handling=$event as FeedbackStatus"/>
        <label v-else-if="admin">更新状态<select v-model="handling" aria-label="更新状态" :disabled="busy"><option v-for="(label,key) in feedbackStatuses" :key="key" :value="key">{{label}}</option></select></label>
        <PlanGrowText v-if="compact" v-model="reply" label="补充信息" :maxlength="4000" :disabled="busy" required/>
        <label v-else>{{admin?'处理说明':'补充信息'}}<textarea v-model="reply" :disabled="busy" rows="4" maxlength="4000" :required="!admin||['NEEDS_INFO','RESOLVED','CLOSED'].includes(handling)"/></label>
        <p class="helper-text">不要填写秘密或私人计划内容。若记录已在其他设备更新，会保留你的输入并要求核对，不会强行覆盖。</p>
        <div class="button-row"><button class="btn primary" :disabled="busy||requiresConnection()||(sheetMode&&(ticketLoading||!!ticketError))">{{admin?'保存处理记录':'发送补充'}}</button><button class="btn" type="button" :disabled="busy||requiresConnection()||(sheetMode&&ticketLoading)" @click="refreshTicket()">读取最新记录（保留输入）</button></div>
      </form>
      <details v-if="adminCompact" class="pc-admin-ticket-diagnostic"><summary>{{selected.diagnostic?'诊断摘要与反馈编号':'反馈编号'}}</summary><p>反馈编号：{{selected.ticket.id}}</p><pre v-if="selected.diagnostic">{{JSON.stringify(selected.diagnostic,null,2)}}</pre></details>
    </article>
    <template v-if="adminCompact" #footer>
      <form v-if="detailReady" class="pc-admin-reply" aria-labelledby="pc-admin-reply-heading" @submit.prevent="sendReply">
        <header class="pc-admin-reply-heading">
          <h3 id="pc-admin-reply-heading">更新状态与回复</h3>
          <button class="btn pc-admin-reply-read" :class="{'needs-read':refreshRequired}" type="button" aria-label="读取最新记录（保留输入）" :disabled="busy||requiresConnection()||ticketLoading" @click="refreshTicket()">读取最新记录</button>
        </header>
        <p v-if="detailNotice" class="success-text" role="status">{{detailNotice}}</p>
        <p v-if="detailError" class="error-text" role="alert">{{detailError}}</p>
        <ScheduleSelect class="pc-admin-reply-state" :model-value="handling" label="更新状态" :options="handlingChoices" :disabled="busy||ticketLoading||!!ticketError||refreshRequired" @update:model-value="handling=$event as FeedbackStatus"/>
        <PlanGrowText v-model="reply" label="处理说明" :maxlength="4000" :disabled="busy" :required="requiresHandlingNote"/>
        <div class="pc-admin-reply-actions"><button class="btn primary" type="submit" :disabled="busy||requiresConnection()||ticketLoading||!!ticketError||refreshRequired||(requiresHandlingNote&&!reply.trim())">保存处理记录</button></div>
      </form>
    </template>
    </component>
  </section></div>
</div></template>

<style scoped>
.feedback-check input[type=checkbox]{width:18px;height:18px;min-height:18px;padding:0;flex:0 0 18px}
.feedback-tabs{margin:24px 0}.feedback-tabs .btn{min-width:max-content}.feedback-layout.feedback-layout--single{grid-template-columns:minmax(0,1fr)}
.feedback-page p{line-height:1.8}.feedback-eyebrow{color:#002fa7;font-size:13px;letter-spacing:.1em;margin:0 0 10px}.feedback-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:40px;margin:28px 0}.feedback-compose,.feedback-inbox{min-width:0;border-top:2px solid #002fa7;padding-top:20px}.feedback-compose form,.feedback-detail form{display:grid;gap:18px}.feedback-page fieldset{border:0;padding:0;margin:0;display:grid;gap:18px;min-width:0}.feedback-page label{display:grid;gap:8px}.feedback-page textarea,.feedback-page input:not([type=checkbox]),.feedback-page select{width:100%;min-width:0}.feedback-page .button-row{flex-wrap:wrap}.feedback-diagnostic,.feedback-preview{border:1px solid #d8dbe2;padding:20px;background:#f7f7f8;min-width:0}.feedback-page h3{margin-top:0}.feedback-page pre{font-size:12px;line-height:1.7;white-space:pre-wrap;overflow-wrap:anywhere;max-width:100%;background:#fff;border:1px solid #ddd;padding:12px}.feedback-page dl{margin:16px 0}.feedback-page dt{font-size:13px;color:#646b77;margin-top:16px}.feedback-page dd{margin:6px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.8}.feedback-page .feedback-check{display:flex;align-items:flex-start;gap:10px;line-height:1.8;margin:20px 0}.feedback-check input{flex:0 0 auto;margin-top:6px}.feedback-offline{border-left:3px solid #002fa7;background:#f7f7f8;padding:16px}.feedback-filters{display:flex;align-items:end;gap:12px;margin:24px 0}.feedback-item{display:grid;gap:12px;width:100%;background:transparent;border:0;border-bottom:1px solid #ddd;padding:22px 0;text-align:left;cursor:pointer;color:#131a26}.feedback-item strong{overflow-wrap:anywhere;font-size:18px}.feedback-item small{color:#646b77}.feedback-item[aria-current=true]{border-left:3px solid #002fa7;padding-left:14px}.feedback-status{font-size:12px;color:#002fa7;overflow-wrap:anywhere}.feedback-page .pagination-bar{gap:12px;flex-wrap:wrap;margin:20px 0}.feedback-detail{border-top:1px solid #ddd;margin-top:28px;padding-top:24px}.feedback-messages{list-style:none;margin:0 0 24px;padding:0}.feedback-messages li{padding:18px 0;border-bottom:1px solid #ddd}.feedback-messages header{display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between}.feedback-messages time{font-size:12px;color:#646b77}.feedback-messages p{white-space:pre-wrap;overflow-wrap:anywhere}.feedback-page [aria-pressed=true]{border-color:#002fa7;color:#002fa7;background:#edf2ff}
@media(max-width:850px){.feedback-layout{grid-template-columns:minmax(0,1fr);gap:32px}.feedback-diagnostic,.feedback-preview{padding:16px}.feedback-page .button-row .btn{flex:1}.feedback-filters label{flex:1}.feedback-page .page-head{align-items:flex-start}.feedback-inbox{scroll-margin-top:90px}}
</style>
<style scoped>
.pc-feedback-page .page-head{align-items:center;gap:8px 16px;padding-block:10px;flex-wrap:wrap}
.pc-feedback-page h1{font-size:clamp(1.35rem,3vw,1.9rem)}
.pc-feedback-page a.btn{display:inline-flex;align-items:center;justify-content:center;text-align:center;text-decoration:none}
.pc-feedback-page :is(button,a,summary):focus-visible,.pc-feedback-page .feedback-preview h3:focus{outline:2px solid var(--blue);outline-offset:3px}
.pc-feedback-page .feedback-tabs{margin:14px 0 10px}
.pc-feedback-page .feedback-layout{grid-template-columns:minmax(0,1.45fr) minmax(0,1fr);gap:12px;margin:10px 0;align-items:start}
.pc-feedback-page :is(.feedback-compose,.feedback-inbox){padding:14px;border:1px solid var(--line);border-radius:8px;background:var(--paper)}
.pc-feedback-page :is(.feedback-compose,.feedback-inbox) h2{margin:0 0 8px;font-size:1.125rem}
.pc-feedback-page p{line-height:1.55}
.pc-feedback-page :is(.feedback-compose,.feedback-detail) form,.pc-feedback-page fieldset{gap:8px}
.pc-feedback-page fieldset{grid-template-columns:repeat(2,minmax(0,1fr))}
.pc-feedback-steps{grid-column:1/-1}
.pc-feedback-page label{gap:4px;font-size:.85rem;font-weight:650}
.pc-feedback-page :is(.feedback-diagnostic,.feedback-preview){padding:9px 10px;box-shadow:none}
.pc-feedback-page :is(.feedback-diagnostic,.feedback-preview) h3{margin:0 0 5px;font-size:1rem}
.pc-feedback-page .feedback-diagnostic p{margin:0 0 8px}
.pc-feedback-page :is(.feedback-diagnostic,.feedback-preview) pre{margin:5px 0 8px;padding:8px}
.pc-feedback-page .feedback-draft-status{margin:0}
.pc-feedback-page .feedback-check{margin:10px 0}
.pc-feedback-page .feedback-preview h3{scroll-margin-top:86px}
.pc-feedback-page :is(.feedback-preview,.feedback-detail) dl{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 12px;margin:8px 0}
.pc-feedback-page :is(dt,dd){margin:0}
.pc-feedback-page .feedback-filters{margin:8px 0;flex-wrap:wrap;gap:8px}
.pc-feedback-page .feedback-filters label{flex:1 1 9rem}
.pc-feedback-page .feedback-filters .schedule-select{flex:1 1 9rem}
.pc-feedback-page .feedback-inbox-head{display:flex;align-items:center;justify-content:space-between;gap:6px 10px;flex-wrap:wrap}
.pc-feedback-page .feedback-inbox-head h2{margin:0}
.pc-feedback-page .feedback-pager{gap:5px;font-size:.8rem;font-variant-numeric:tabular-nums;color:var(--muted)}
.pc-feedback-page .feedback-pager .btn{min-height:32px;padding:4px 8px}
.pc-feedback-page .feedback-item{padding:9px 6px;gap:3px;color:var(--ink)}
.pc-feedback-page .feedback-item:hover,.pc-feedback-page .feedback-item[aria-current=true]{background:var(--blue-soft)}
.pc-feedback-page .feedback-item strong{font-size:1rem}
.pc-feedback-page .feedback-detail{margin-top:12px;padding-top:12px}
.pc-feedback-page .pc-feedback-sheet .feedback-detail{margin:0;padding:0;border:0}
.pc-feedback-page .pc-feedback-sheet .feedback-status{margin:0 0 6px}
.pc-feedback-page .feedback-messages{margin-bottom:10px}
.pc-feedback-page .feedback-messages li{padding:9px 0}
.pc-feedback-page .feedback-messages p{margin:5px 0 0}
.pc-feedback-page .pagination-bar{margin:10px 0}
.pc-feedback-page .empty{padding:12px 0}
.pc-feedback-page--star{
 --feedback-star-band:#f5edf8;--feedback-star-border:#d6c6e4;--feedback-star-ink:#513280;--feedback-star-accent:#533487;
}
.pc-feedback-page--star .page-head{
 padding:14px 16px;border:1px solid var(--feedback-star-border);border-inline-start:3px solid #bc465b;
 border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--feedback-star-band));
}
.pc-feedback-page--star :is(h1,h2,h3){color:var(--feedback-star-ink)}
.pc-feedback-page--star :is(.feedback-compose,.feedback-inbox){border-color:var(--feedback-star-border);border-radius:10px}
.pc-feedback-page--star :is(.feedback-diagnostic,.feedback-preview){background:var(--feedback-star-band);border-color:var(--feedback-star-border);border-radius:8px}
.pc-feedback-page--star :is(.feedback-item,.feedback-messages li,.feedback-page pre){border-color:var(--feedback-star-border)}
.pc-feedback-page--star .feedback-item:hover{background:var(--feedback-star-band)}
.pc-feedback-page--star .feedback-item[aria-current=true]{background:#e9dcf4;border-inline-start-color:var(--feedback-star-accent)}
.pc-feedback-page--star input:not([type=checkbox],[aria-invalid=true]){border-color:var(--feedback-star-border)}
.pc-feedback-page--star .feedback-check input{accent-color:var(--feedback-star-accent)}
.pc-feedback-page--star :deep(.pc-feedback-sheet .sheet-header){background:var(--feedback-star-band);border-color:var(--feedback-star-border)}
.pc-feedback-page--star :deep(.pc-feedback-sheet .sheet-header h2){color:var(--feedback-star-ink)}
.pc-feedback-page--star :deep(.pc-feedback-sheet .sheet-close:not(:disabled)){color:var(--feedback-star-ink);border-color:var(--feedback-star-border)}
.pc-feedback-page--star :deep(.btn:not(.primary,.danger,:disabled,[aria-pressed=true])){
 color:var(--feedback-star-ink);background:var(--paper);border-color:var(--feedback-star-border);
}
.pc-feedback-page--star :deep(.btn:not(.primary,.danger,:disabled,[aria-pressed=true]):hover){background:var(--feedback-star-band);border-color:var(--feedback-star-ink)}
.pc-feedback-page--star .feedback-tabs .btn[aria-pressed=true],
.pc-feedback-page--star :deep(.btn.primary:not(.danger,:disabled)){color:#fff;background:var(--feedback-star-accent);border-color:var(--feedback-star-accent)}
.pc-feedback-page--star .feedback-tabs .btn[aria-pressed=true]:hover:not(:disabled),
.pc-feedback-page--star :deep(.btn.primary:not(.danger,:disabled):hover){background:#43276f;border-color:#43276f}
.pc-feedback-page--star :deep(:is(button,a,input,summary):focus-visible),
.pc-feedback-page--star .feedback-preview h3:focus{outline:2px solid #2557bd;outline-offset:3px}
@media(max-width:850px){
  .pc-feedback-page .feedback-layout,.pc-feedback-page fieldset{grid-template-columns:minmax(0,1fr)}
  .pc-feedback-page .button-row .btn{flex:0 1 auto}
}
@media(max-width:540px){.pc-feedback-page .pc-feedback-sheet{width:100%;border-left:0}}
</style>
<style scoped>
.pc-admin-feedback.page{padding:16px clamp(12px,2vw,26px) 36px}
.pc-admin-feedback .feedback-layout{grid-template-columns:minmax(0,1fr)}
.pc-admin-feedback .page-head{padding-block:5px;margin-block:0 8px}
.pc-admin-feedback .page-head p{margin:4px 0;color:var(--muted);font-size:.86rem}
.pc-admin-feedback .feedback-inbox{padding:10px 12px}
.pc-admin-feedback .feedback-filters .schedule-select{flex:0 1 12rem;min-width:8rem}
.pc-admin-feedback .feedback-filters .btn{min-height:36px;padding:4px 9px}
.pc-admin-feedback .feedback-item{grid-template-columns:minmax(8rem,.65fr) minmax(0,2fr) auto;align-items:center;gap:4px 12px;border-inline-start:3px solid transparent;padding:9px 6px}
.pc-admin-feedback .feedback-item[aria-current=true]{border-color:var(--blue)}
.pc-admin-feedback .feedback-item small{font-variant-numeric:tabular-nums}
.pc-admin-feedback-sheet .feedback-detail h3,.pc-admin-feedback-sheet .feedback-detail h4{margin:0 0 5px;font-size:1rem}
.pc-admin-feedback-sheet .feedback-detail summary{color:var(--blue);cursor:pointer}
.pc-admin-feedback-sheet .pc-admin-report,.pc-admin-feedback-sheet .feedback-detail form{margin:10px 0;padding:9px;border:1px solid var(--line);border-radius:6px}
.pc-admin-feedback-sheet .feedback-detail details{margin:8px 0 12px}
.pc-admin-feedback-sheet .feedback-detail form p{margin:0}
.pc-admin-feedback .feedback-filters{padding:8px 10px;margin:6px 0;border:1px solid var(--line);border-radius:7px;background:#f7f7f8}
.pc-admin-feedback .pc-admin-feedback-count{color:var(--muted);font-size:.79rem;font-variant-numeric:tabular-nums;margin:8px 0 2px;padding-inline:6px}
.pc-admin-feedback .feedback-item{grid-template-columns:minmax(0,1fr) minmax(4.5rem,auto) minmax(8.6rem,auto);gap:4px 12px;padding:8px 12px}
.pc-feedback-item-copy{display:grid;gap:2px;min-width:0}.pc-feedback-item-copy strong{font-size:.94rem}.pc-admin-feedback .feedback-item time{font-size:.79rem;color:var(--muted);font-variant-numeric:tabular-nums;text-align:right}
.pc-admin-feedback-sheet .pc-admin-ticket-title{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 8px;align-items:start;overflow-wrap:anywhere}
.pc-admin-feedback-sheet .pc-admin-ticket-title h3{font-size:1.15rem}.pc-admin-ticket-title p{grid-column:1/-1;margin:0;color:var(--muted);font-size:.8rem}
.pc-admin-feedback-sheet .pc-admin-report dl{margin:0}.pc-admin-feedback-sheet .pc-admin-report dt{margin-top:9px}.pc-admin-feedback-sheet .pc-admin-report dd{margin-top:2px}
.pc-admin-history{margin:14px 0}.pc-admin-feedback-sheet .pc-admin-history li{margin:5px 0;padding:8px;border-bottom:0;border-inline-start:2px solid var(--line);background:#f7f7f8}.pc-admin-feedback-sheet .pc-admin-history li.by-admin{border-inline-start-color:var(--blue);background:var(--blue-soft)}
.pc-admin-history li p{margin:4px 0 0}.pc-admin-feedback-sheet .feedback-detail form{border-top:2px solid var(--blue)}.pc-admin-ticket-diagnostic{overflow-wrap:anywhere}
@media(max-width:600px){.pc-admin-feedback .feedback-item{grid-template-columns:minmax(0,1fr) auto}.pc-admin-feedback .feedback-item time{grid-column:1/-1;text-align:left}}
.pc-feedback-queues{display:flex;gap:8px;margin:8px 0}
.pc-feedback-queues .btn{flex:0 1 auto;min-width:90px}
.pc-admin-feedback-sheet .pc-admin-reply{display:grid;grid-template-columns:minmax(0,1fr);gap:9px;margin:0;padding:9px 16px max(10px,env(safe-area-inset-bottom));}
.pc-admin-reply-heading{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 12px}
.pc-admin-reply-heading h3{margin:0;font-size:.95rem;line-height:1.3}
.pc-admin-reply-read.btn{min-height:32px;padding:3px 8px;border-color:transparent;background:transparent;color:var(--blue);font-size:.8rem;line-height:1.25}
.pc-admin-reply-read.btn:not(:disabled):is(:hover,.needs-read){border-color:var(--line);background:var(--blue-soft)}
.pc-admin-reply :is(.success-text,.error-text){margin:0;font-size:.8rem;line-height:1.35}.pc-admin-reply .error-text{border-inline-start:2px solid currentColor;padding-inline-start:7px}
.pc-admin-reply-state{display:grid;grid-template-columns:auto minmax(0,132px);align-items:center;gap:10px;width:fit-content;max-width:100%}
.pc-admin-reply :deep(.select-label),.pc-admin-reply :deep(.grow-field label){margin:0;color:var(--muted);font-size:.8rem;font-weight:650;line-height:1.35}
.pc-admin-reply-state :deep(.select-trigger){min-width:108px;min-height:34px;padding:4px 7px;font-size:.88rem}
.pc-admin-reply :deep(.grow-field){gap:5px}
.pc-admin-reply :deep(.grow-body)::after,.pc-admin-reply :deep(textarea){min-height:52px;max-height:clamp(54px,15dvh,118px);padding:7px 9px}
.pc-admin-reply :deep(textarea){overflow-y:auto;overscroll-behavior:contain}
.pc-admin-reply-state :deep(.select-options){inset:auto 0 calc(100% + 5px) auto;width:max-content;min-width:108px;max-height:min(11rem,30dvh)}
.pc-admin-reply-actions{display:flex;justify-content:flex-end;border-top:1px solid var(--line);padding-top:8px}.pc-admin-reply-actions .btn{min-height:36px;padding:5px 12px}
@media(max-width:460px){.pc-admin-feedback-sheet .pc-admin-reply{padding-inline:12px;gap:7px}.pc-admin-reply-actions{padding-top:6px}}
@media(max-width:620px){
  .pc-admin-feedback .feedback-item{grid-template-columns:minmax(0,1fr) auto}
  .pc-admin-feedback .feedback-item strong{grid-column:1/-1;grid-row:1}
}
.pc-admin-feedback--star,.pc-admin-feedback--star :deep(.pc-admin-feedback-sheet--star){
 --admin-feedback-band:#f5edf8;--admin-feedback-border:#d6c6e4;--admin-feedback-ink:#513280;--admin-feedback-accent:#533487;
}
.pc-admin-feedback--star .page-head{padding:12px 14px;border:1px solid var(--admin-feedback-border);border-inline-start:3px solid #bc465b;border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--admin-feedback-band))}
.pc-admin-feedback--star .page-head h1{font-size:1.4rem;margin:0}
.pc-admin-feedback--star .page-head p{font-size:.82rem;margin:4px 0 0}
.pc-admin-feedback--star :is(h1,h2){color:var(--admin-feedback-ink)}
.pc-admin-feedback--star :is(.feedback-inbox,.feedback-filters,.feedback-item){border-color:var(--admin-feedback-border)}
.pc-admin-feedback--star :is(.feedback-filters,.feedback-item:hover){background:var(--admin-feedback-band)}
.pc-admin-feedback--star .feedback-item[aria-current=true]{background:#e9dcf4;border-inline-start-color:var(--admin-feedback-accent)}
.pc-admin-feedback--star .pc-feedback-queues .btn[aria-pressed=true]{color:#fff;background:var(--admin-feedback-accent);border-color:var(--admin-feedback-accent)}
.pc-admin-feedback--star .pc-feedback-queues .btn[aria-pressed=true]:hover:not(:disabled){background:#43276f;border-color:#43276f}
.pc-admin-feedback--star :deep(.btn:not(.primary,.danger,:disabled,[aria-pressed=true])){color:var(--admin-feedback-ink);border-color:var(--admin-feedback-border);background:var(--paper)}
.pc-admin-feedback--star :deep(.btn:not(.primary,.danger,:disabled,[aria-pressed=true]):hover){background:var(--admin-feedback-band);border-color:var(--admin-feedback-ink)}
.pc-admin-feedback--star :deep(.pc-admin-feedback-sheet--star :is(.sheet-header,.sheet-footer)){background:var(--admin-feedback-band);border-color:var(--admin-feedback-border)}
.pc-admin-feedback--star :deep(.pc-admin-feedback-sheet--star :is(h2,h3,h4,summary,.sheet-close)){color:var(--admin-feedback-ink)}
.pc-admin-feedback-sheet--star :is(.pc-admin-report,.pc-admin-history li,.pc-admin-reply-actions){border-color:var(--admin-feedback-border)}
.pc-admin-feedback-sheet--star :is(.pc-admin-report,.pc-admin-history li){background:var(--paper)}
.pc-admin-feedback-sheet--star .pc-admin-history li.by-admin{background:var(--admin-feedback-band);border-inline-start-color:var(--admin-feedback-accent)}
.pc-admin-feedback--star .pc-admin-feedback-sheet--star .pc-admin-reply-read.needs-read:not(:disabled){color:var(--admin-feedback-ink);background:var(--admin-feedback-band);border-color:var(--admin-feedback-accent)}
.pc-admin-feedback-sheet--star .pc-admin-reply-actions .primary:not(:disabled){color:#fff;background:var(--admin-feedback-accent);border-color:var(--admin-feedback-accent)}
.pc-admin-feedback-sheet--star .pc-admin-reply-actions .primary:hover:not(:disabled){background:#43276f;border-color:#43276f}
.pc-admin-feedback--star :deep(:is(button,summary,textarea):focus-visible){outline:2px solid #2557bd;outline-offset:2px}
</style>
