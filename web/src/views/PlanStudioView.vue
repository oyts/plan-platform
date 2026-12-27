<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { api, apiMessage } from '@/api/client';
import AppSheet from '@/components/AppSheet.vue';
import PlanChecklist from '@/components/PlanChecklist.vue';
import PlanConfirm from '@/components/PlanConfirm.vue';
import PlanContentFields from '@/components/PlanContentFields.vue';
import PlanGrowText from '@/components/PlanGrowText.vue';
import PlanTimeInput from '@/components/PlanTimeInput.vue';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import { cleanChecklist, validPlanDate, validPlanTime } from '@/pcPlanFields';
import {usesAndroidPilotLayout,usesWebPilotLayout,usesWorkspaceLayout,usesWebWorkspaceLayout} from '@/workspaceLayout';
import {provideStarboundFields} from '@/ui-foundation/starboundFields';
import type { Milestone, Plan, RecurrenceBatch, Tag, Task, TaskTemplate } from '@/types';
import '@/components/pcPlan.css';

const route = useRoute();
const desk=computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout(route.path));
const starStudio=provideStarboundFields(() => usesWebPilotLayout(route.path) || usesAndroidPilotLayout(route.path));
const planId = String(route.params.id);
const plan = ref<Plan | null>(null);
const tags = ref<Tag[]>([]);
const templates = ref<TaskTemplate[]>([]);
const milestones = ref<Milestone[]>([]);
const recurrences = ref<RecurrenceBatch[]>([]);
const error = ref('');
const loading=ref(true),loaded=ref(false),loadError=ref('');
const message = ref('');
const editingTemplate = ref<TaskTemplate | null>(null);
const editingMilestone = ref<Milestone | null>(null);
const templateDraft = reactive({ name: '', category: 'CUSTOM', title: '', description: '', plannedMinutes: 60, acceptance: [] as string[], resourceUrl: '', required: true });
const milestoneDraft = reactive({ name: '', date: '', description: '', acceptance: [] as string[] });
const legacyTemplateChecks=computed({get:()=>templateDraft.acceptance.join('\n'),set:(text:string)=>{templateDraft.acceptance=text.split('\n');}});
const legacyMilestoneChecks=computed({get:()=>milestoneDraft.acceptance.join('\n'),set:(text:string)=>{milestoneDraft.acceptance=text.split('\n');}});
const instantiate = reactive({ templateId: '', tagId: '', date: '', startTime: '09:00', endTime: '10:00', sortOrder: 0, mode: 'ONCE', until: '' });
const milestoneChecks = reactive<Record<string, boolean[]>>({});
const milestoneNotes = reactive<Record<string, string>>({});
const milestoneBases = reactive<Record<string, Milestone>>({});
const milestoneMode=ref<'compact'|'cards'>('compact'),expandedMilestones=reactive(new Set<string>());
const milestonePage=ref(0),MILESTONE_PAGE=6;
const milestonePages=computed(()=>Math.max(1,Math.ceil(milestones.value.length/MILESTONE_PAGE)));
const visibleMilestones=computed(()=>milestones.value.slice(milestonePage.value*MILESTONE_PAGE,(milestonePage.value+1)*MILESTONE_PAGE));
watch(milestonePages,count=>{milestonePage.value=Math.min(milestonePage.value,count-1);});
const stopFrom = reactive<Record<string, string>>({});
const batchPage=ref(0),BATCH_PAGE=4;
const activeBatch=ref('');
const batchPages=computed(()=>Math.max(1,Math.ceil(recurrences.value.length/BATCH_PAGE)));
const visibleBatches=computed(()=>recurrences.value.slice(batchPage.value*BATCH_PAGE,(batchPage.value+1)*BATCH_PAGE));
watch(batchPages,count=>{batchPage.value=Math.min(batchPage.value,count-1);});
watch(batchPage,()=>{activeBatch.value='';});
function toggleBatch(id:string){activeBatch.value=activeBatch.value===id?'':id;}
const selectedTemplate = computed(() => templates.value.find(item => item.id === instantiate.templateId) ?? null);
const templateNotesOpen=ref(false);
watch(()=>selectedTemplate.value?.id,()=>{templateNotesOpen.value=false;});
const sheet=ref<'template'|'milestone'|null>(null),sheetBusy=ref(false),sheetError=ref(''),activity=ref('');
const confirmAction=ref<{title:string;message:string;action:string;run:()=>Promise<void>}|null>(null),confirmBusy=ref(false),confirmError=ref('');
const templateQuery=ref(''),templatePage=ref(0),TEMPLATE_PAGE=6,taskCategories=ref<string[]>([]);
const categories=computed(()=>[...templates.value.map(item=>item.category),...taskCategories.value]);
const filteredTemplates=computed(()=>{const q=templateQuery.value.trim().toLowerCase();return templates.value.filter(item=>[item.name,item.title,item.category].some(value=>value.toLowerCase().includes(q)));});
const templatePages=computed(()=>Math.max(1,Math.ceil(filteredTemplates.value.length/TEMPLATE_PAGE)));
const visibleTemplates=computed(()=>filteredTemplates.value.slice(templatePage.value*TEMPLATE_PAGE,(templatePage.value+1)*TEMPLATE_PAGE));
watch(templateQuery,()=>{templatePage.value=0;});
watch(templatePages,count=>{templatePage.value=Math.min(templatePage.value,count-1);});
const templateOptions=computed(()=>[{value:'',label:'请选择模板'},...templates.value.map(item=>({value:item.id,label:item.name}))]);
const tagOptions=computed(()=>[{value:'',label:'未分类'},...tags.value.filter(item=>!item.localOnly).map(item=>({value:item.id,label:item.name}))]);
const repeatOptions=[{value:'ONCE',label:'仅此一次'},{value:'DAILY',label:'每天'},{value:'WEEKDAYS',label:'每个工作日'},{value:'WEEKLY',label:'每周同一天'}];

function resetProgress(milestone:Milestone){
  const {id}=milestone;
  milestoneBases[id]=milestone;
  milestoneChecks[id]=milestone.acceptance.map((_,i)=>milestone.checks[i]??false);
  milestoneNotes[id]=milestone.note??'';
}
function dirtyProgress(id:string){
  const base=milestoneBases[id];
  return !!base && (milestoneNotes[id] !== (base.note??'') || milestoneChecks[id]?.some((checked,i)=>checked!==(base.checks[i]??false)));
}
function progressItems(milestone:Milestone){return milestoneBases[milestone.id]?.acceptance??milestone.acceptance;}
function toggleMilestone(id:string){
  if(expandedMilestones.has(id))expandedMilestones.delete(id);
  else expandedMilestones.add(id);
}
async function load() {
  loading.value=true;loadError.value='';
  try{
  const [plansResponse, tagsResponse, templatesResponse, milestonesResponse, recurrencesResponse] = await Promise.all([
    api.get<Plan[]>('/plans'), api.get<Tag[]>(`/plans/${planId}/tags`), api.get<TaskTemplate[]>('/templates'), api.get<Milestone[]>(`/plans/${planId}/milestones`), api.get<RecurrenceBatch[]>(`/plans/${planId}/recurrences`),
  ]);
  plan.value = plansResponse.data.find(item => item.id === planId) ?? null;
  tags.value = tagsResponse.data; templates.value = templatesResponse.data; milestones.value = milestonesResponse.data; recurrences.value = recurrencesResponse.data;
  if (!loaded.value) {
    instantiate.tagId ||= tags.value.find(tag => !tag.overall)?.id ?? tags.value[0]?.id ?? '';
    instantiate.date ||= plan.value?.startDate ?? new Date().toLocaleDateString('sv-SE');
    instantiate.until ||= plan.value?.endDate ?? instantiate.date;
    resetMilestone();
  }
  if (!instantiate.templateId) instantiate.templateId = templates.value[0]?.id ?? '';
  for (const milestone of milestones.value) {
    if (!desk.value || !dirtyProgress(milestone.id)) resetProgress(milestone);
  }
  for (const batch of recurrences.value) stopFrom[batch.recurrenceId] = stopFrom[batch.recurrenceId] ?? batch.firstDate;
  loaded.value=true;
  }catch(e){loadError.value=apiMessage(e);}
  finally{loading.value=false;}
}
function resetTemplate() { editingTemplate.value = null; Object.assign(templateDraft, { name: '', category: 'CUSTOM', title: '', description: '', plannedMinutes: 60, acceptance: [], resourceUrl: '', required: true }); }
function editTemplate(template: TaskTemplate) { editingTemplate.value = template; Object.assign(templateDraft, { name: template.name, category: template.category, title: template.title, description: template.description, plannedMinutes: template.plannedMinutes, acceptance: [...template.acceptance], resourceUrl: template.resourceUrl, required: template.required });if(desk.value){sheetError.value='';sheet.value='template';} }
function templatePayload(version?: number) { return { ...templateDraft, acceptance: cleanChecklist(templateDraft.acceptance), version }; }
async function saveTemplate() {
  if(sheetBusy.value)return;sheetBusy.value=true;sheetError.value='';error.value='';
  try {
    if (editingTemplate.value) await api.put(`/templates/${editingTemplate.value.id}`, templatePayload(editingTemplate.value.version));
    else await api.post('/templates', templatePayload());
    message.value = '任务模板已保存。'; resetTemplate();sheet.value=null; await refreshAfterWrite();
  } catch (exception) { if(desk.value)sheetError.value=apiMessage(exception);else error.value = apiMessage(exception); }
  finally{sheetBusy.value=false;}
}
function openTemplate(){resetTemplate();sheetError.value='';sheet.value='template';}
function closeStudioSheet(){if(!sheetBusy.value){sheet.value=null;sheetError.value='';}}
function ask(title:string,message:string,action:string,run:()=>Promise<void>){if(!confirmBusy.value){confirmError.value='';confirmAction.value={title,message,action,run};}}
async function applyConfirm(){const action=confirmAction.value;if(!action||confirmBusy.value)return;confirmBusy.value=true;confirmError.value='';try{await action.run();confirmAction.value=null;await refreshAfterWrite();}catch(exception){confirmError.value=apiMessage(exception);}finally{confirmBusy.value=false;}}
async function refreshAfterWrite(){await load();}
async function deleteTemplate(template: TaskTemplate) {
  const remove=async()=>{await api.delete(`/templates/${template.id}`);if(instantiate.templateId===template.id)instantiate.templateId='';};
  if(desk.value){ask('删除任务模板',`删除「${template.name}」？已生成的任务不会删除。`,'删除模板',remove);return;}
  if(confirm(`删除模板“${template.name}”？已生成的任务不会删除。`))try{await remove();await load();}catch(exception){error.value=apiMessage(exception);}
}
async function createFromTemplate() {
  if (!selectedTemplate.value||activity.value) return;
  error.value = ''; message.value = '';activity.value='instance';
  const base = { tagId: instantiate.tagId || null, date: instantiate.date, startTime: instantiate.startTime || null, endTime: instantiate.endTime || null, plannedMinutes: selectedTemplate.value.plannedMinutes, category: selectedTemplate.value.category, title: selectedTemplate.value.title, description: selectedTemplate.value.description, acceptance: selectedTemplate.value.acceptance, resourceUrl: selectedTemplate.value.resourceUrl, required: selectedTemplate.value.required, sortOrder: instantiate.sortOrder };
  try {
    if(desk.value&&!validPlanDate(instantiate.date,plan.value?.startDate,plan.value?.endDate))throw new Error('任务日期必须在计划日期范围内。');
    if(desk.value&&(!validPlanTime(instantiate.startTime)||!validPlanTime(instantiate.endTime)))throw new Error('时间请使用 24 小时格式，例如 09:17。');
    if(desk.value&&instantiate.mode!=='ONCE'&&!validPlanDate(instantiate.until,instantiate.date,plan.value?.endDate))throw new Error('请选择不早于任务日期、且不晚于计划结束日的重复截止日期。');
    if (instantiate.mode === 'ONCE') await api.post(`/templates/${selectedTemplate.value.id}/instantiate`, { planId, tagId: instantiate.tagId || null, date: instantiate.date, startTime: instantiate.startTime || null, endTime: instantiate.endTime || null, sortOrder: instantiate.sortOrder });
    else await api.post(`/plans/${planId}/tasks/recurring`, { task: base, mode: instantiate.mode, until: instantiate.until });
    message.value = instantiate.mode === 'ONCE' ? '任务已从模板创建。' : '重复任务已按规则创建。';
    if(desk.value&&instantiate.mode!=='ONCE')await refreshAfterWrite();
  } catch (exception) { error.value = apiMessage(exception); }
  finally{activity.value='';}
}
function resetMilestone() { editingMilestone.value = null; Object.assign(milestoneDraft, { name: '', date: plan.value?.startDate ?? '', description: '', acceptance: [] }); }
function openMilestone(){resetMilestone();sheetError.value='';sheet.value='milestone';}
function editMilestone(milestone: Milestone) { editingMilestone.value = milestone; Object.assign(milestoneDraft, { name: milestone.name, date: milestone.date, description: milestone.description, acceptance: [...milestone.acceptance] });if(desk.value){sheetError.value='';sheet.value='milestone';} }
function milestonePayload(version?: number) { return { ...milestoneDraft, acceptance: cleanChecklist(milestoneDraft.acceptance), version }; }
async function saveMilestone() {
  if(sheetBusy.value)return;sheetBusy.value=true;sheetError.value='';error.value='';
  try {
    if(desk.value&&!validPlanDate(milestoneDraft.date,plan.value?.startDate,plan.value?.endDate))throw new Error('目标日期必须在计划日期范围内。');
    if (editingMilestone.value) await api.put(`/milestones/${editingMilestone.value.id}`, milestonePayload(editingMilestone.value.version));
    else await api.post(`/plans/${planId}/milestones`, milestonePayload());
    message.value = '里程碑已保存。'; resetMilestone();sheet.value=null;await refreshAfterWrite();
  } catch (exception) { if(desk.value)sheetError.value=apiMessage(exception);else error.value = apiMessage(exception); }
  finally{sheetBusy.value=false;}
}
async function saveMilestoneProgress(milestone: Milestone) {
  if(activity.value||loading.value)return;activity.value=milestone.id;error.value='';
  try {
    const {data}=await api.put<Milestone>(`/milestones/${milestone.id}/progress`, { checks: milestoneChecks[milestone.id] ?? [], note: milestoneNotes[milestone.id] ?? '', version: milestoneBases[milestone.id]?.version ?? milestone.version });
    message.value=`已保存「${milestone.name}」的验收与复盘。`;
    if(desk.value){milestones.value=milestones.value.map(item=>item.id===data.id?data:item);resetProgress(data);}
    else await load();
  } catch (exception) { error.value = apiMessage(exception); }
  finally{activity.value='';}
}
async function deleteMilestone(milestone: Milestone) {
  const remove=async()=>{await api.delete(`/milestones/${milestone.id}`);};
  if(desk.value){ask('删除里程碑',`删除「${milestone.name}」？此操作不会删除计划任务。`,'删除里程碑',remove);return;}
  if(confirm(`删除里程碑“${milestone.name}”？`))try{await remove();await load();}catch(exception){error.value=apiMessage(exception);}
}
async function stopBatch(batch: RecurrenceBatch) {
  const from = stopFrom[batch.recurrenceId] || batch.firstDate;
  if(desk.value&&!validPlanDate(from,batch.firstDate,batch.lastDate)){error.value='停止日期必须在该批次的日期范围内。';return;}
  const remove=async()=>{const { data } = await api.post(`/plans/${planId}/recurrences/${batch.recurrenceId}/stop`, { from, reason: '在重复任务批次管理中停止' });message.value = `已停止 ${data.stoppedCount} 项未来实例。`;};
  if(desk.value){ask('停止未来任务',`停止「${batch.title}」从 ${from} 起尚未完成的实例？已完成和已跳过的记录会保留。`,'停止未来任务',remove);return;}
  if (!confirm(`停止“${batch.title}”从 ${from} 起尚未完成的实例？已完成和已跳过的记录会保留。`)) return;
  try { await remove();await load(); } catch (exception) { error.value = apiMessage(exception); }
}
onMounted(() => {void load();if(desk.value)void api.get<Task[]>(`/plans/${planId}/tasks`).then(({data})=>{taskCategories.value=data.map(item=>item.category);}).catch(()=>undefined);});
</script>

<template>
  <div class="page studio-page" :class="{'pc-plan':desk,'pc-studio--star':starStudio}">
  <div v-if="loading" class="pc-read-notice" role="status"><p>{{ loaded?'正在刷新计划工作台…':'正在读取计划工作台…' }}</p></div>
  <div v-if="loadError" class="pc-read-notice"><p class="error-text" role="alert">{{ loaded?'刷新失败，仍显示上次数据，草稿未清除。':'工作台读取失败。' }}{{ loadError }}</p><button class="btn" type="button" :disabled="!!activity||sheetBusy||confirmBusy" @click="load">重试读取</button></div>
  <template v-if="desk">
    <header class="pc-studio-heading"><div><h1>{{ plan?.name ?? '计划工作台' }}</h1><p class="helper-text">安排阶段里程碑、维护常用模板，并在指定日期创建任务。</p></div><button v-if="loaded" class="btn" type="button" :disabled="loading||!!activity||sheetBusy||confirmBusy" @click="load">刷新工作台</button></header>
    <p v-if="error" class="error-text" role="alert">{{ error }}</p><p v-if="message" class="success-text" role="status">{{ message }}</p>
    <template v-if="loaded">
    <section class="studio-section" aria-labelledby="pc-milestones">
      <header class="section-title">
        <div><h2 id="pc-milestones">阶段里程碑</h2><p class="helper-text">{{ milestones.length }} 项</p></div>
        <div class="pc-plan-actions">
          <div v-if="milestones.length" class="pc-milestone-mode" role="group" aria-label="里程碑显示方式"><button class="btn" type="button" :aria-pressed="milestoneMode==='compact'" @click="milestoneMode='compact'">紧凑列表</button><button class="btn" type="button" :aria-pressed="milestoneMode==='cards'" @click="milestoneMode='cards'">卡片</button></div>
          <button class="btn primary pc-plan-action" type="button" :disabled="!plan||loading" @click="openMilestone">新增里程碑</button>
        </div>
      </header>
      <div v-if="milestones.length" class="pc-studio-milestones" :class="{'pc-milestone-compact':milestoneMode==='compact'}">
        <article v-for="(milestone,index) in visibleMilestones" :key="milestone.id" class="milestone-card">
          <header class="pc-milestone-summary">
            <p class="milestone-meta"><b>{{ String(milestonePage*MILESTONE_PAGE+index+1).padStart(2,'0') }}</b><time :datetime="milestone.date">{{ milestone.date }}</time></p>
            <h3>{{ milestone.name }}</h3>
            <div class="pc-milestone-count">
              <span v-if="progressItems(milestone).length">{{ milestoneChecks[milestone.id].filter(Boolean).length }} / {{ progressItems(milestone).length }} 已勾选</span><span v-else>无验收项</span>
              <span v-if="dirtyProgress(milestone.id)" class="pc-milestone-dirty">未保存</span>
            </div>
            <button v-if="milestoneMode==='compact'" type="button" class="btn" :aria-expanded="expandedMilestones.has(milestone.id)" :aria-controls="`pc-milestone-${milestone.id}`" :aria-label="`${expandedMilestones.has(milestone.id)?'收起':'展开'} ${milestone.name}`" @click="toggleMilestone(milestone.id)">{{ expandedMilestones.has(milestone.id)?'收起':'展开' }}</button>
          </header>
          <div v-show="milestoneMode==='cards'||expandedMilestones.has(milestone.id)" :id="`pc-milestone-${milestone.id}`" class="pc-milestone-detail">
            <p v-if="milestone.description">{{ milestone.description }}</p>
            <div v-if="milestoneBases[milestone.id]?.version!==milestone.version" class="pc-milestone-conflict"><p>此里程碑已在别处更新。为避免覆盖，当前草稿仍基于原版本。</p><button class="btn" type="button" :disabled="!!activity||loading" @click="ask('放弃此条草稿？','仅清除此里程碑未保存的勾选与备注，其他草稿不受影响。','读取最新',async()=>{resetProgress(milestone);})">查看最新版本</button></div>
            <label v-for="(item,i) in progressItems(milestone)" :key="i" class="check acceptance-check"><input v-model="milestoneChecks[milestone.id][i]" type="checkbox" :disabled="activity===milestone.id"/><span>{{ item }}</span></label>
            <PlanGrowText v-model="milestoneNotes[milestone.id]" label="复盘备注" :maxlength="2000" :disabled="activity===milestone.id"/>
            <p class="helper-text">保存此里程碑的验收勾选和复盘备注。</p>
            <div class="pc-plan-actions"><button type="button" class="btn primary" :disabled="!!activity||loading||milestoneBases[milestone.id]?.version!==milestone.version" @click="saveMilestoneProgress(milestone)">{{ activity===milestone.id?'保存中…':'保存' }}</button><button type="button" class="btn" :disabled="loading" @click="editMilestone(milestone)">编辑</button><button type="button" class="btn danger" :disabled="loading" @click="deleteMilestone(milestone)">删除</button></div>
          </div>
        </article>
      </div>
      <p v-else-if="!loading&&!loadError" class="empty">尚无里程碑。可以添加一个要验收的阶段结果。</p>
      <div v-if="milestonePages>1" class="pagination-bar" aria-label="里程碑分页"><span>第 {{ milestonePage+1 }} / {{ milestonePages }} 页 · {{ milestones.length }} 项</span><div class="pc-plan-actions"><button class="btn" type="button" :disabled="!milestonePage" @click="milestonePage--">上一页</button><button class="btn" type="button" :disabled="milestonePage+1>=milestonePages" @click="milestonePage++">下一页</button></div></div>
    </section>
    <section class="studio-section pc-template-workspace" aria-labelledby="pc-workspace-heading">
    <header class="pc-workspace-heading"><h2 id="pc-workspace-heading">模板与实例</h2><p>管理常用模板，选择一份安排到日程。</p></header>
    <div class="studio-grid pc-studio-grid">
      <section class="studio-section" aria-labelledby="pc-templates">
        <header class="section-title"><div><h2 id="pc-templates">任务模板</h2><p class="helper-text">{{ templates.length }} 项</p></div><button class="btn pc-plan-action" type="button" @click="openTemplate">新增模板</button></header>
        <label v-if="templates.length" class="pc-template-search">搜索模板<input v-model="templateQuery" type="search" placeholder="名称、任务标题或分类"/></label>
        <div v-if="visibleTemplates.length">
          <article v-for="item in visibleTemplates" :key="item.id" class="pc-template-row" :class="{'pc-template-selected':item.id===instantiate.templateId}"><div><strong>{{ item.name }}</strong><small>{{ item.title }} · {{ item.plannedMinutes }} 分钟 · {{ item.category }}</small></div><div class="pc-plan-actions"><button class="btn pc-template-choice" type="button" :aria-label="`选用模板 ${item.name}`" :aria-pressed="item.id===instantiate.templateId" :disabled="!!activity" @click="instantiate.templateId=item.id">{{ item.id===instantiate.templateId?'已选':'选用' }}</button><button class="btn" type="button" :aria-label="`编辑模板 ${item.name}`" @click="editTemplate(item)">编辑</button><button class="btn danger" type="button" :aria-label="`删除模板 ${item.name}`" @click="deleteTemplate(item)">删除</button></div></article>
          <div class="pagination-bar" aria-label="模板分页"><span><template v-if="templatePages>1">第 {{ templatePage+1 }} / {{ templatePages }} 页 · </template>{{ filteredTemplates.length }} 项</span><div v-if="templatePages>1" class="pc-plan-actions"><button class="btn" type="button" :disabled="!templatePage" @click="templatePage--">上一页</button><button class="btn" type="button" :disabled="templatePage+1>=templatePages" @click="templatePage++">下一页</button></div></div>
        </div>
        <p v-else-if="!loading&&!loadError" class="empty">{{ templates.length?'没有匹配的模板。':'保存常用动作后，可快速创建单次或重复任务。' }}</p>
      </section>
      <section class="studio-section instance-panel" aria-labelledby="pc-instance">
        <header class="section-title"><div><h2 id="pc-instance">创建任务实例</h2><p class="helper-text">按模板安排实例，创建后可独立编辑和完成。</p></div></header>
        <form class="pc-plan-fields pc-instance-fields" @submit.prevent="createFromTemplate">
          <ScheduleSelect v-model="instantiate.templateId" label="选择模板" :options="templateOptions" :disabled="!templates.length||!!activity"/>
          <div class="form-grid"><ScheduleDatePicker v-model="instantiate.date" label="任务日期" :min="plan?.startDate" :max="plan?.endDate" :disabled="!!activity" required/><ScheduleSelect v-model="instantiate.tagId" label="标签" :options="tagOptions" :disabled="!!activity"/></div>
          <div class="form-grid"><PlanTimeInput v-model="instantiate.startTime" label="开始时间" :disabled="!!activity"/><PlanTimeInput v-model="instantiate.endTime" label="结束时间" :disabled="!!activity"/></div>
          <ScheduleSelect v-model="instantiate.mode" label="重复规则" :options="repeatOptions" :disabled="!!activity"/>
          <ScheduleDatePicker v-if="instantiate.mode!=='ONCE'" v-model="instantiate.until" label="重复至" :min="instantiate.date" :max="plan?.endDate" :disabled="!!activity" required/>
          <div class="pc-plan-actions"><button class="btn primary" :disabled="!selectedTemplate||!plan||!!activity">{{ activity==='instance'?'创建中…':instantiate.mode==='ONCE'?'创建任务':'创建重复任务' }}</button></div>
        </form>
        <section class="pc-template-preview" aria-labelledby="pc-template-preview-title">
          <h3 id="pc-template-preview-title">所选模板内容</h3>
          <template v-if="selectedTemplate">
            <p class="pc-template-preview-meta">{{ selectedTemplate.name }} · {{ selectedTemplate.plannedMinutes }} 分钟 · {{ selectedTemplate.category }}</p>
            <p class="pc-template-preview-task">{{ selectedTemplate.title }}</p>
            <div id="pc-template-preview-content" :class="{'pc-template-preview-expanded':templateNotesOpen}">
              <p v-if="selectedTemplate.description" class="pc-template-preview-description">{{ selectedTemplate.description }}</p>
              <p v-else class="helper-text">未填写任务说明。</p>
              <p class="pc-template-preview-label">验收项 · {{ selectedTemplate.acceptance.length }} 条</p>
              <ol v-if="selectedTemplate.acceptance.length"><li v-for="(criterion,index) in (templateNotesOpen?selectedTemplate.acceptance:selectedTemplate.acceptance.slice(0,2))" :key="index">{{ criterion }}</li></ol>
            </div>
            <button v-if="selectedTemplate.description || selectedTemplate.acceptance.length" class="btn" type="button" :aria-expanded="templateNotesOpen" aria-controls="pc-template-preview-content" @click="templateNotesOpen=!templateNotesOpen">{{ templateNotesOpen?'收起内容':'查看完整内容' }}</button>
          </template>
          <p v-else class="helper-text">{{ templates.length?'从左侧选用模板，或使用上方的「选择模板」。':'先在任务模板中新增一份，再安排到日程。' }}</p>
        </section>
      </section>
    </div>
    </section>
    <section class="studio-section pc-batches" aria-labelledby="pc-batches">
      <header class="pc-batch-heading"><div><h2 id="pc-batches">重复任务批次</h2><span>{{ recurrences.length }} 批</span></div><p>从指定日期起跳过未完成的实例，保留历史记录。</p></header>
      <article v-for="batch in visibleBatches" :key="batch.recurrenceId" class="pc-batch-row" :class="{'pc-batch-row--open':activeBatch===batch.recurrenceId}">
        <div class="pc-batch-summary">
          <h3 :title="batch.title">{{ batch.title }}</h3>
          <div class="pc-batch-meta">
            <span><time :datetime="batch.firstDate">{{ batch.firstDate }}</time> 至 <time :datetime="batch.lastDate">{{ batch.lastDate }}</time></span>
            <span>{{ batch.completedCount }}/{{ batch.taskCount }} 已完成 · {{ batch.openCount }} 未完成</span>
          </div>
          <button class="btn pc-batch-toggle" type="button" :aria-expanded="activeBatch===batch.recurrenceId"
            :aria-label="`${activeBatch===batch.recurrenceId?'收起':'展开'} ${batch.title}`" :aria-controls="`pc-batch-${batch.recurrenceId}`" @click="toggleBatch(batch.recurrenceId)">
            {{ activeBatch===batch.recurrenceId?'收起':'展开' }}
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>
          </button>
        </div>
        <div v-show="activeBatch===batch.recurrenceId" :id="`pc-batch-${batch.recurrenceId}`" class="pc-batch-detail">
          <template v-if="activeBatch===batch.recurrenceId">
            <p v-if="batch.category" class="helper-text">分类：{{ batch.category }}</p>
            <p v-if="!batch.openCount" class="helper-text">此批次没有可停止的未来任务。</p>
            <div v-else class="pc-stop-actions"><ScheduleDatePicker v-model="stopFrom[batch.recurrenceId]" label="停止自" :min="batch.firstDate" :max="batch.lastDate" :disabled="loading" required/><button class="btn danger" type="button" :disabled="loading" @click="stopBatch(batch)">停止未来任务</button></div>
          </template>
        </div>
      </article>
      <p v-if="!recurrences.length&&!loading&&!loadError" class="empty">还没有重复任务批次。</p>
      <div v-if="batchPages>1" class="pagination-bar" aria-label="批次分页"><span>第 {{ batchPage+1 }} / {{ batchPages }} 页 · {{ recurrences.length }} 批</span><div class="pc-plan-actions"><button class="btn" type="button" :disabled="!batchPage" @click="batchPage--">上一页</button><button class="btn" type="button" :disabled="batchPage+1>=batchPages" @click="batchPage++">下一页</button></div></div>
    </section>
    </template>
    <AppSheet :fit-web-viewport="usesWebWorkspaceLayout() || usesAndroidPilotLayout(route.path)" :open="!!sheet" :title="sheet==='template'?(editingTemplate?'编辑任务模板':'新增任务模板'):(editingMilestone?'编辑里程碑':'新增里程碑')" title-id="pc-studio-editor" :busy="sheetBusy" @close="closeStudioSheet">
      <form v-if="sheet==='template'" class="sheet-form pc-plan-fields" @submit.prevent="saveTemplate">
        <p v-if="sheetError" class="error-text" role="alert">{{ sheetError }}</p>
        <label>模板名称<input v-model="templateDraft.name" maxlength="80" required/></label><PlanContentFields :model-value="templateDraft" :categories="categories"/>
        <div class="pc-plan-actions sheet-actions"><button class="btn" type="button" :disabled="sheetBusy" @click="closeStudioSheet">取消</button><button class="btn primary" :disabled="sheetBusy">保存模板</button></div>
      </form>
      <form v-else-if="sheet==='milestone'" class="sheet-form pc-plan-fields" @submit.prevent="saveMilestone">
        <p v-if="sheetError" class="error-text" role="alert">{{ sheetError }}</p>
        <div class="form-grid"><label>名称<input v-model="milestoneDraft.name" maxlength="120" required/></label><ScheduleDatePicker v-model="milestoneDraft.date" label="目标日期" :min="plan?.startDate" :max="plan?.endDate" required/></div>
        <PlanGrowText v-model="milestoneDraft.description" label="说明" :maxlength="1000"/><PlanChecklist v-model="milestoneDraft.acceptance"/>
        <div class="pc-plan-actions sheet-actions"><button class="btn" type="button" :disabled="sheetBusy" @click="closeStudioSheet">取消</button><button class="btn primary" :disabled="sheetBusy">保存里程碑</button></div>
      </form>
    </AppSheet>
    <PlanConfirm :open="!!confirmAction" :title="confirmAction?.title??''" :message="confirmAction?.message??''" :action="confirmAction?.action??''" :busy="confirmBusy" :error="confirmError" @close="confirmAction=null" @confirm="applyConfirm"/>
  </template>
  <template v-else>
    <template v-if="loaded">
    <header class="page-head"><div><p class="eyebrow">PLAN / MILESTONES / TEMPLATES</p><h1>{{ plan?.name ?? '计划工作台' }}</h1><p>把阶段目标、可重复动作和日程实例放到同一个计划工作台。</p></div></header>
    <p v-if="error" class="error-text">{{ error }}</p><p v-if="message" class="success-text">{{ message }}</p>
    <section class="studio-section">
      <header class="section-title"><div><p class="eyebrow">MILESTONE SCALE</p><h2>阶段里程碑</h2></div><span>{{ milestones.length }}</span></header>
      <div v-if="milestones.length" class="milestone-scale"><article v-for="(milestone, index) in milestones" :key="milestone.id" class="milestone-card"><div class="milestone-index">{{ String(index + 1).padStart(2, '0') }}</div><div><p class="eyebrow">{{ milestone.date }}</p><h3>{{ milestone.name }}</h3><p>{{ milestone.description || '暂无说明' }}</p><label v-for="(item, checkIndex) in milestone.acceptance" :key="item" class="check acceptance-check"><input v-model="milestoneChecks[milestone.id][checkIndex]" type="checkbox" />{{ item }}</label><label>复盘备注<textarea v-model="milestoneNotes[milestone.id]" rows="2" /></label><div class="button-row"><button class="btn primary" @click="saveMilestoneProgress(milestone)">保存证据</button><button class="btn" @click="editMilestone(milestone)">编辑</button><button class="btn danger" @click="deleteMilestone(milestone)">删除</button></div></div></article></div>
      <p v-else class="empty">还没有里程碑。可以把原来的 G1—G5 或任何阶段验收目标加到这里。</p>
      <details class="studio-compose" :open="!!editingMilestone"><summary>{{ editingMilestone ? '编辑里程碑' : '新增里程碑' }}</summary><form class="studio-form" @submit.prevent="saveMilestone"><p class="eyebrow">{{ editingMilestone ? 'EDIT MILESTONE' : 'NEW MILESTONE' }}</p><div class="form-grid"><label>名称<input v-model="milestoneDraft.name" required /></label><label>目标日期<input v-model="milestoneDraft.date" type="date" :min="plan?.startDate" :max="plan?.endDate" required /></label></div><label>说明<textarea v-model="milestoneDraft.description" rows="2" /></label><label>验收标准（每行一项）<textarea v-model="legacyMilestoneChecks" rows="3" /></label><div class="button-row"><button class="btn primary">{{ editingMilestone ? '保存里程碑' : '新增里程碑' }}</button><button v-if="editingMilestone" class="btn" type="button" @click="resetMilestone">取消</button></div></form></details>
    </section>
    <div class="studio-grid">
      <section class="studio-section"><header class="section-title"><div><p class="eyebrow">TEMPLATE LIBRARY</p><h2>任务模板</h2></div><span>{{ templates.length }}</span></header><div v-if="templates.length" class="template-list"><article v-for="template in templates" :key="template.id"><strong>{{ template.name }}</strong><span>{{ template.title }} · {{ template.plannedMinutes }} 分钟</span><small>{{ template.category }}</small><div class="button-row"><button class="text-btn" @click="editTemplate(template)">编辑</button><button class="text-btn danger-text" @click="deleteTemplate(template)">删除</button></div></article></div><p v-else class="empty">保存常用动作后，可以快速创建单次或重复任务。</p><details class="studio-compose" :open="!!editingTemplate"><summary>{{ editingTemplate ? '编辑任务模板' : '新增任务模板' }}</summary><form class="studio-form" @submit.prevent="saveTemplate"><p class="eyebrow">{{ editingTemplate ? 'EDIT TEMPLATE' : 'NEW TEMPLATE' }}</p><label>模板名称<input v-model="templateDraft.name" maxlength="80" required /></label><label>任务标题<input v-model="templateDraft.title" required /></label><div class="form-grid"><label>分类<input v-model="templateDraft.category" maxlength="40" required /></label><label>计划分钟<input v-model.number="templateDraft.plannedMinutes" type="number" min="1" max="1440" required /></label></div><label>任务内容<textarea v-model="templateDraft.description" rows="2" /></label><label>验收标准（每行一项）<textarea v-model="legacyTemplateChecks" rows="3" /></label><label>资料链接<input v-model="templateDraft.resourceUrl" type="url" /></label><label class="check"><input v-model="templateDraft.required" type="checkbox" />计入核心完成率</label><div class="button-row"><button class="btn primary">{{ editingTemplate ? '保存模板' : '新增模板' }}</button><button v-if="editingTemplate" class="btn" type="button" @click="resetTemplate">取消</button></div></form></details></section>
      <section class="studio-section instance-panel"><header class="section-title"><div><p class="eyebrow">CREATE FROM TEMPLATE</p><h2>创建任务实例</h2></div></header><p>模板只保存规则；创建后每项任务都可以独立编辑、延期或完成。</p><details class="studio-compose"><summary>选择模板并创建任务</summary><div class="instance-fields"><label>选择模板<select v-model="instantiate.templateId"><option value="">请选择模板</option><option v-for="template in templates" :key="template.id" :value="template.id">{{ template.name }}</option></select></label><div class="form-grid"><label>日期<input v-model="instantiate.date" type="date" :min="plan?.startDate" :max="plan?.endDate" /></label><label>标签<select v-model="instantiate.tagId"><option value="">未分类</option><option v-for="tag in tags" :key="tag.id" :value="tag.id">{{ tag.name }}</option></select></label></div><div class="form-grid"><label>开始时间<input v-model="instantiate.startTime" type="time" /></label><label>结束时间<input v-model="instantiate.endTime" type="time" /></label></div><label>重复规则<select v-model="instantiate.mode"><option value="ONCE">仅此一次</option><option value="DAILY">每天</option><option value="WEEKDAYS">每个工作日</option><option value="WEEKLY">每周同一天</option></select></label><label v-if="instantiate.mode !== 'ONCE'">重复至<input v-model="instantiate.until" type="date" :min="instantiate.date" :max="plan?.endDate" /></label><button class="btn primary" :disabled="!selectedTemplate" @click="createFromTemplate">{{ instantiate.mode === 'ONCE' ? '创建任务' : '创建重复任务' }}</button></div></details></section>
    </div>
    <section class="studio-section"><header class="section-title"><div><p class="eyebrow">RECURRENCE BATCHES</p><h2>重复任务批次</h2></div><span>{{ recurrences.length }}</span></header><p>重复任务在创建时已经生成具体实例。停止批次只会跳过指定日期起尚未完成的实例，不会删改历史。</p><div v-if="recurrences.length" class="template-list"><article v-for="batch in recurrences" :key="batch.recurrenceId"><strong>{{ batch.title }}</strong><span>{{ batch.firstDate }} — {{ batch.lastDate }} · {{ batch.completedCount }}/{{ batch.taskCount }} 已完成 · {{ batch.openCount }} 未完成</span><small>{{ batch.category }}</small><div class="button-row"><label>停止自<input v-model="stopFrom[batch.recurrenceId]" type="date" :min="batch.firstDate" :max="batch.lastDate" /></label><button class="btn danger" @click="stopBatch(batch)">停止未来任务</button></div></article></div><p v-else class="empty">还没有重复任务批次。</p></section>
    </template>
  </template>
  </div>
</template>
