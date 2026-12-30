<script setup lang="ts">
import ColorPicker from '@/components/ColorPicker.vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, apiMessage, OfflineQueuedError, serverScope } from '@/api/client';
import LocalBadge from '@/components/LocalBadge.vue';
import RestDaysPicker from '@/components/RestDaysPicker.vue';
import AppSheet from '@/components/AppSheet.vue';
import PlanGrowText from '@/components/PlanGrowText.vue';
import PlanTimeInput from '@/components/PlanTimeInput.vue';
import PlanContentFields from '@/components/PlanContentFields.vue';
import PlanConfirm from '@/components/PlanConfirm.vue';
import PlanTagColor from '@/components/PlanTagColor.vue';
import PlanTagPill from '@/components/PlanTagPill.vue';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import { cleanChecklist, displayPlanTime, validPlanDate, validPlanTime } from '@/pcPlanFields';
import {usesAndroidPilotLayout,usesWebPilotLayout,usesWorkspaceLayout,usesWebWorkspaceLayout} from '@/workspaceLayout';
import {provideStarboundFields} from '@/ui-foundation/starboundFields';
import { defaultTagPalette, readTagPalette, saveTagPalette } from '@/tagPalette';
import { useAuthStore } from '@/stores/auth';
import { routeStatus } from '@/routeProgress';
import { restDaySummary } from '@/restDays';
import type { Plan, Tag, Task, TaskTemplate } from '@/types';
import '@/components/pcPlan.css';

const route = useRoute();
const router = useRouter();
const auth=useAuthStore();const desk=computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout(route.path));
const starSurfaces=provideStarboundFields(() => usesWebPilotLayout(route.path) || usesAndroidPilotLayout(route.path));
const planId = String(route.params.id);
const plan = ref<Plan | null>(null);
const tags = ref<Tag[]>([]);
const tasks = ref<Task[]>([]);
const error = ref('');
const loading = ref(true), loadError = ref('');
const editingPlan = ref(false);
const planEditVersion = ref<number>();
const savingPlan = ref(false);
const planDraft = reactive({ name: '', description: '', startDate: '', endDate: '', restDays: [] as number[] });
const editingTask = ref<Task | null>(null);
const taskEditorOpen = ref(false); const savingTask = ref(false);
const taskQuery = ref(''); const taskFilter = ref('ALL'); const taskPage = ref(0); const pageSize = computed(()=>desk.value?6:10);
const editingTag = ref<Tag | null>(null);
const tagDraft = reactive({ name: '', color: '#002FA7' });
const tagOpen=ref(false),tagBusy=ref(false),tagError=ref(''),tagNameError=ref(false),tagColorValid=ref(true),tagNameInput=ref<HTMLInputElement>(),palette=ref(defaultTagPalette());
const deletePrompt=ref<{title:string;message:string;action:string;run:()=>Promise<unknown>;after?:()=>Promise<unknown>}|null>(null);
const deleteBusy=ref(false),deleteError=ref(''),planFormError=ref('');
const templateCategories=ref<string[]>([]);
const taskDraft = reactive({ tagId: '', date: new Date().toLocaleDateString('sv-SE'), startTime: '09:00', endTime: '10:00', plannedMinutes: 60, category: 'CUSTOM', title: '', description: '', acceptance: ['完成验收'], resourceUrl: '', required: true, sortOrder: 0 });
const acceptanceText=computed({get:()=>taskDraft.acceptance.join('\n'),set:(text:string)=>{taskDraft.acceptance=text.split('\n');}});
const categories=computed(()=>[...tasks.value.map(task=>task.category),...templateCategories.value]);
const tagOptions=computed(()=>[{value:'',label:'未分类'},...tags.value.filter(tag=>!tag.localOnly).map(tag=>({value:tag.id,label:tag.name}))]);
const stateOptions=[{value:'ALL',label:'全部任务'},{value:'ACTIVE',label:'未完成'},{value:'COMPLETED',label:'已完成'}];
const sortedTasks = computed(() => [...tasks.value].sort((a, b) => a.date.localeCompare(b.date) || a.sortOrder - b.sortOrder));
const filteredTasks = computed(() => sortedTasks.value.filter(task =>
  (taskFilter.value === 'ALL' || (taskFilter.value === 'COMPLETED' ? task.progress.status === 'COMPLETED' : task.progress.status !== 'COMPLETED')) &&
  `${task.title} ${task.description}`.toLowerCase().includes(taskQuery.value.trim().toLowerCase())));
const taskPages = computed(() => Math.max(1, Math.ceil(filteredTasks.value.length / pageSize.value)));
const visibleTasks = computed(() => filteredTasks.value.slice(taskPage.value * pageSize.value, (taskPage.value + 1) * pageSize.value));
watch([taskQuery, taskFilter], () => { taskPage.value = 0; });
watch(taskPages, count => { taskPage.value = Math.min(taskPage.value, count - 1); });
function openNewTask() { if (savingTask.value) return; error.value=''; resetTask(); taskEditorOpen.value = true; }
function closeTaskEditor() { if (!savingTask.value) { taskEditorOpen.value = false; resetTask(); } }

function resetTask() {
  editingTask.value = null;
  Object.assign(taskDraft, { tagId: tags.value.find(tag => !tag.overall)?.id ?? tags.value[0]?.id ?? '', date: plan.value?.startDate ?? new Date().toLocaleDateString('sv-SE'), startTime: '09:00', endTime: '10:00', plannedMinutes: 60, category: 'CUSTOM', title: '', description: '', acceptance: ['完成验收'], resourceUrl: '', required: true, sortOrder: 0 });
}
function resetTag() { editingTag.value = null; Object.assign(tagDraft, { name: '', color: '#002FA7' }); }
async function load() {
  loading.value = true; loadError.value='';
  try {
  const [plansResponse, tagsResponse, tasksResponse] = await Promise.all([api.get<Plan[]>('/plans'), api.get<Tag[]>(`/plans/${planId}/tags`), api.get<Task[]>(`/plans/${planId}/tasks`)]);
  plan.value = plansResponse.data.find(item => item.id === planId) ?? null;
  tags.value = tagsResponse.data; tasks.value = tasksResponse.data;
  if (!editingTask.value && !taskDraft.tagId) taskDraft.tagId = tags.value.find(tag => !tag.overall)?.id ?? tags.value[0]?.id ?? '';
  } catch(e){loadError.value=apiMessage(e);}
  finally { loading.value = false; }
}
function editPlan() {
  if (!plan.value || plan.value.localState) return;
  Object.assign(planDraft, { name: plan.value.name, description: plan.value.description, startDate: plan.value.startDate, endDate: plan.value.endDate, restDays: [...(plan.value.restDays ?? [])] });
  editingPlan.value = true;
  planEditVersion.value = plan.value.version;
  planFormError.value='';
}
async function savePlan() {
  if (!plan.value || savingPlan.value) return;
  if (plan.value.restDays === undefined) { error.value = '当前服务器尚未支持休息日配置，请先升级服务器。'; return; }
  savingPlan.value = true; error.value = ''; planFormError.value='';
  try {
    if(desk.value&&(!validPlanDate(planDraft.startDate)||!validPlanDate(planDraft.endDate,planDraft.startDate)))throw new Error('请选择有效日期，结束日期不能早于开始日期。');
    await api.put(`/plans/${planId}`, { ...planDraft, version: planEditVersion.value });
    editingPlan.value = false; await load();
  } catch (exception) {
    if (exception instanceof OfflineQueuedError) { editingPlan.value = false; await load().catch(failure => { error.value = apiMessage(failure); }); }
    else if(desk.value) planFormError.value=apiMessage(exception);else error.value = apiMessage(exception);
  } finally { savingPlan.value = false; }
}
function openTag(tag?:Tag) {
  if (tagBusy.value || tag?.localState) return;
  tagError.value='';tagNameError.value=false;tagColorValid.value=true;
  if (tag) editTag(tag);else resetTag();
  if(auth.user)try{palette.value=readTagPalette(localStorage,serverScope(),auth.user.id);}catch{palette.value=defaultTagPalette();}
  tagOpen.value=true;
}
function closeTag(){if(tagBusy.value)return;tagOpen.value=false;resetTag();tagError.value='';}
async function saveTag() {
  if(tagBusy.value)return;
  error.value = '';tagError.value='';tagNameError.value=false;
  if(desk.value&&!tagDraft.name.trim()){tagError.value='请输入标签名称。';tagNameError.value=true;tagNameInput.value?.focus();return;}
  if(desk.value&&!tagColorValid.value)return;
  tagBusy.value=true;
  const owner=auth.user?.id,scope=serverScope();
  try {
    const changes={name:tagDraft.name.trim(),color:tagDraft.color};
    const editing = editingTag.value;
    const response = editing
      ? await api.put<Tag>(`/tags/${editing.id}`, { ...changes, version: editing.version })
      : await api.post<Tag>(`/plans/${planId}/tags`, changes);
    if(desk.value&&owner&&auth.user?.id===owner&&serverScope()===scope)try{palette.value=saveTagPalette(localStorage,scope,owner,changes.color);}catch{/* Tag already saved; storage preference is optional. */}
    // Keep the editor locked through the refresh. If the read falls back to an
    // older cache, the successful write still supplies the current version.
    await load();
    const saved = response.data;
    const current = tags.value.find(tag => tag.id === saved?.id);
    if (saved?.id && (!current || saved.version > current.version)) {
      tags.value = current ? tags.value.map(tag => tag.id === saved.id ? saved : tag) : [...tags.value, saved];
      tasks.value = tasks.value.map(task => task.tagId === saved.id ? { ...task, tagName: saved.name, tagColor: saved.color } : task);
    }
    resetTag();tagOpen.value=false;
  } catch (exception) {
    if (exception instanceof OfflineQueuedError) { await load();resetTag();tagOpen.value=false; }
    else if(desk.value) tagError.value=apiMessage(exception);else error.value=apiMessage(exception);
  } finally { tagBusy.value=false; }
}
function editTag(tag: Tag) { if (tagBusy.value) return; if (tag.localState) { error.value = '请先同步此标签，再继续编辑。'; return; } editingTag.value = tag; Object.assign(tagDraft, { name: tag.name, color: tag.color }); }
async function removeTag(tag: Tag) {
  if (tag.overall || tag.localState) return;
  if(desk.value){askDelete('移除标签',`移除「${tag.name}」？仍被任务使用的标签不能移除。`,'移除标签',()=>api.delete(`/tags/${tag.id}`));return;}
  if(confirm(`删除标签“${tag.name}”？`))try { await api.delete(`/tags/${tag.id}`); await load(); } catch (exception) { error.value = apiMessage(exception); }
}
function askDelete(title:string,message:string,action:string,run:()=>Promise<unknown>,after?:()=>Promise<unknown>){if(!deleteBusy.value){deleteError.value='';deletePrompt.value={title,message,action,run,after};}}
async function applyDelete(){const prompt=deletePrompt.value;if(!prompt||deleteBusy.value)return;deleteBusy.value=true;deleteError.value='';try{await prompt.run();deletePrompt.value=null;await (prompt.after??load)().catch(failure=>{error.value=apiMessage(failure);});}catch(failure){deleteError.value=apiMessage(failure);}finally{deleteBusy.value=false;}}
function taskPayload(version?: number) { return { ...taskDraft, tagId: taskDraft.tagId || null, startTime:taskDraft.startTime||null,endTime:taskDraft.endTime||null, acceptance: cleanChecklist(taskDraft.acceptance), version }; }
async function saveTask() {
  if (savingTask.value) return;
  savingTask.value = true;
  error.value = '';
  try {
    if(desk.value&&!validPlanDate(taskDraft.date,plan.value?.startDate,plan.value?.endDate))throw new Error('任务日期必须在计划范围内。');
    if(desk.value&&(!validPlanTime(taskDraft.startTime)||!validPlanTime(taskDraft.endTime)))throw new Error('时间请使用 24 小时格式，例如 09:17。');
    const editing = editingTask.value;
    const response = editing
      ? await api.put<Task>(`/tasks/${editing.id}`, taskPayload(editing.version))
      : await api.post<Task>(`/plans/${planId}/tasks`, taskPayload());
    await load();
    const saved = response.data;
    const current = tasks.value.find(task => task.id === saved?.id);
    if (saved?.id && (!current || saved.version > current.version)) {
      tasks.value = current ? tasks.value.map(task => task.id === saved.id ? saved : task) : [...tasks.value, saved];
    }
    resetTask(); taskEditorOpen.value = false;
  } catch (exception) { if (exception instanceof OfflineQueuedError) { await load();resetTask();taskEditorOpen.value=false; } else error.value = apiMessage(exception); }
  finally { savingTask.value = false; }
}
function editTask(task: Task) {
  if (savingTask.value) return;
  if (task.localOnly || task.localState) { error.value = '此任务已有本地操作，请先同步或处理冲突，再继续编辑。'; return; }
  editingTask.value = task;
  taskEditorOpen.value = true;
  error.value='';
  Object.assign(taskDraft, { tagId: task.tagId ?? '', date: task.date, startTime: desk.value?displayPlanTime(task.startTime):task.startTime?.slice(0, 5)??'', endTime: desk.value?displayPlanTime(task.endTime):task.endTime?.slice(0, 5)??'', plannedMinutes: task.plannedMinutes, category: task.category, title: task.title, description: task.description, acceptance: [...task.acceptance], resourceUrl: task.resourceUrl, required: task.required, sortOrder: task.sortOrder });
}
async function removeTask(task: Task) {
  if(task.localOnly||task.localState)return;
  if(desk.value){askDelete('将任务移入回收站',`将「${task.title}」移入回收站？之后可在「记录」中恢复。`,'移入回收站',()=>api.delete(`/tasks/${task.id}`));return;}
  if (!confirm(`删除任务“${task.title}”？`)) return;
  try { await api.delete(`/tasks/${task.id}`); if (editingTask.value?.id === task.id) resetTask(); await load(); } catch (exception) { error.value = apiMessage(exception); }
}
async function removePlan() {
  if (!plan.value) return;
  if(desk.value){askDelete('将计划移入回收站',`将「${plan.value.name}」移入回收站？任务、标签和里程碑会随计划保留，可在「记录」中恢复。`,'移入回收站',()=>api.delete(`/plans/${planId}`),()=>router.push('/plans'));return;}
  if(!confirm(`将计划“${plan.value.name}”移入回收站？任务、标签和里程碑会随计划保留，可在“记录”中恢复。`))return;
  try { await api.delete(`/plans/${planId}`); await router.push('/plans'); } catch (exception) { error.value = apiMessage(exception); }
}
onMounted(() => {
  void load();
  if(desk.value)void api.get<TaskTemplate[]>('/templates').then(response=>{templateCategories.value=response.data.map(item=>item.category);}).catch(()=>undefined);
});
</script>

<template>
  <div class="page plan-detail-page" :class="{'pc-plan':desk,'pc-plan--star':starSurfaces}">
    <template v-if="desk">
      <header class="page-head"><div><h1>{{ plan?.name ?? (loading ? '读取计划中…' : '计划暂不可用') }}</h1><p v-if="plan" class="plan-date-range"><time :datetime="plan.startDate">{{ plan.startDate }}</time><span>至</span><time :datetime="plan.endDate">{{ plan.endDate }}</time><span>· {{ tasks.length }} 项任务</span></p><p v-if="plan" class="helper-text">{{ restDaySummary(plan.restDays) }}</p><LocalBadge :state="plan?.localState"/></div></header>
      <nav v-if="plan" class="pc-plan-toolbar" aria-label="计划操作"><router-link v-if="!plan.localState" class="btn" :to="{ path: '/ai', query: { mode: 'PLAN', target: planId } }">使用 AI 调整此周期计划</router-link><button class="btn" type="button" :disabled="!!plan.localState || loading || savingPlan" @click="editPlan">编辑计划设置</button><router-link class="btn" :to="`/plans/${planId}/studio`">阶段与模板</router-link><button class="btn danger" type="button" :disabled="!!plan.localState" @click="removePlan">移入回收站</button></nav>
    </template>
    <template v-else>
      <router-link v-if="plan && !plan.localState" class="btn" :to="{ path: '/ai', query: { mode: 'PLAN', target: planId } }">使用 AI 调整此周期计划</router-link>
      <section class="page-head"><div><p class="eyebrow">PLAN / DETAIL</p><h1>{{ plan?.name ?? (loading ? '读取计划中…' : '计划暂不可用') }}</h1><p v-if="plan" class="helper-text">{{ restDaySummary(plan.restDays) }}</p><LocalBadge :state="plan?.localState"/></div><div v-if="plan"><p>{{ plan.startDate }}—{{ plan.endDate }} · {{ tasks.length }} 项任务</p><div class="button-row"><button class="btn" type="button" :disabled="!!plan.localState || loading || savingPlan" @click="editPlan">编辑计划设置</button><router-link class="btn" :to="`/plans/${planId}/studio`">阶段与模板</router-link><button class="btn danger" type="button" @click="removePlan">移入回收站</button></div></div></section>
    </template>
    <p v-if="loading" class="helper-text" role="status">{{ plan?'正在刷新计划详情…':'正在读取计划详情…' }}</p>
    <div v-if="loadError" class="pc-read-notice"><p class="error-text" role="alert">{{ plan?'刷新失败，仍显示上次读取的详情。':'无法读取计划详情。' }}{{ loadError }}</p><button type="button" class="btn" @click="load">重试读取</button></div>
    <p v-if="error" class="error-text">{{ error }}</p>
    <template v-if="plan">
    <form v-if="editingPlan" class="editor-card" :class="{'pc-plan-fields':desk}" aria-label="编辑计划设置" @submit.prevent="savePlan">
      <h2>编辑计划设置</h2>
      <label>计划名称<input v-model="planDraft.name" required maxlength="120" /></label><PlanGrowText v-if="desk" v-model="planDraft.description" label="说明" :maxlength="1000" :disabled="savingPlan"/><label v-else>说明<textarea v-model="planDraft.description" maxlength="1000" rows="2" /></label>
      <div v-if="desk" class="form-grid"><ScheduleDatePicker v-model="planDraft.startDate" label="开始日期" :max="planDraft.endDate" :disabled="savingPlan" required/><ScheduleDatePicker v-model="planDraft.endDate" label="结束日期" :min="planDraft.startDate" :disabled="savingPlan" required/></div>
      <div v-else class="form-grid"><label>开始日期<input v-model="planDraft.startDate" type="date" required /></label><label>结束日期<input v-model="planDraft.endDate" type="date" required /></label></div>
      <RestDaysPicker v-model="planDraft.restDays" :disabled="savingPlan || plan?.restDays === undefined" :wide="desk" />
      <p class="helper-text">修改休息日只调整日程标记，不移动或删除已有任务；离线保存需到同步中心提交。</p>
      <p v-if="planFormError" class="error-text" role="alert">{{ planFormError }}</p>
      <div class="button-row"><button class="btn primary" :disabled="savingPlan || plan?.restDays === undefined">{{ savingPlan ? '保存中…' : '保存计划设置' }}</button><button class="btn" type="button" :disabled="savingPlan" @click="editingPlan = false">取消</button></div>
    </form>
    <section v-if="desk" class="pc-plan-tag-section" aria-labelledby="plan-tags-heading">
      <header class="section-title"><div><h2 id="plan-tags-heading">计划标签</h2><p class="helper-text">标签用于归类任务；总计标签不能移除。</p></div><button class="btn pc-plan-action" type="button" :disabled="tagBusy" @click="openTag()">添加标签</button></header>
      <div class="pc-plan-tag-rows"><article v-for="tag in tags" :key="tag.id" class="pc-plan-tag-row"><div><PlanTagPill :name="tag.name+(tag.overall?' · 总计':'')" :color="tag.color"/><LocalBadge :state="tag.localState"/></div><div class="pc-plan-actions"><button type="button" class="btn" :aria-label="`编辑标签 ${tag.name}`" :disabled="tagBusy || !!tag.localState" @click="openTag(tag)">编辑</button><button v-if="!tag.overall" type="button" class="btn danger" :aria-label="`删除标签 ${tag.name}`" :disabled="!!tag.localState" @click="removeTag(tag)">删除</button></div></article></div>
    </section>
    <section v-else class="tag-strip" aria-label="计划标签">
      <span v-for="tag in tags" :key="tag.id" class="tag-tool"><span class="tag" :style="{ color: tag.color, borderColor: tag.color }">{{ tag.name }}{{ tag.overall ? ' · 总计' : '' }}</span><LocalBadge :state="tag.localState"/><button class="text-btn" type="button" :disabled="tagBusy || !!tag.localState" @click="editTag(tag)">编辑</button><button v-if="!tag.overall" class="text-btn danger-text" type="button" :disabled="!!tag.localState" @click="removeTag(tag)">删除</button></span>
      <form class="inline-form tag-editor" @submit.prevent="saveTag"><input v-model="tagDraft.name" :placeholder="editingTag ? '修改标签名称' : '新标签名称'" required /><ColorPicker v-model="tagDraft.color" label="标签颜色" /><button class="btn" :disabled="tagBusy">{{ editingTag ? '保存标签' : '添加标签' }}</button><button v-if="editingTag" class="btn" type="button" @click="resetTag">取消</button></form>
    </section>
    <div class="plan-task-layout">
      <section class="section">
        <header class="section-title"><div><h2>计划任务</h2><p class="helper-text">{{ tasks.length }} 项任务</p></div><button class="btn primary" type="button" :disabled="savingTask" @click="openNewTask">添加任务</button></header>
        <div class="task-list-controls"><label>搜索任务<input v-model="taskQuery" type="search" placeholder="标题或任务内容"/></label><ScheduleSelect v-if="desk" v-model="taskFilter" label="任务状态" :options="stateOptions"/><label v-else>任务状态<select v-model="taskFilter"><option value="ALL">全部任务</option><option value="ACTIVE">未完成</option><option value="COMPLETED">已完成</option></select></label></div>
        <article v-for="task in visibleTasks" :key="task.id" class="task-row compact" :class="{ 'task-row--editing': editingTask?.id === task.id }">
          <div class="date-mini"><strong>{{ task.date.slice(5) }}</strong><span>{{ task.startTime?.slice(0, 5) }}</span></div>
          <div class="task-copy"><PlanTagPill v-if="desk" :name="task.tagName??'未分类'" :color="task.tagColor"/><span v-else class="tag" :style="{ color: task.tagColor ?? '#002FA7', borderColor: task.tagColor ?? '#002FA7' }">{{ task.tagName ?? '未分类' }}</span><h3>{{ task.title }}</h3><p>{{ task.description || '暂无任务说明' }}</p></div>
          <div class="task-state" :data-progress="starSurfaces?task.progress.status:undefined"><strong>{{ desk?routeStatus(task.progress.status):task.progress.status }}</strong><span>{{ task.plannedMinutes }} 分钟</span><LocalBadge :state="task.localState"/></div>
          <div class="button-row"><button class="btn" :disabled="savingTask || !!task.localState" @click="editTask(task)">编辑</button><button class="btn danger" :disabled="task.localOnly || !!task.localState" @click="removeTask(task)">删除</button></div>
        </article>
        <p v-if="!tasks.length && !loading && !loadError" class="empty">点击“添加任务”，安排第一项任务。</p>
        <p v-else-if="!filteredTasks.length" class="empty">没有匹配的任务，试试其他关键词或状态。</p>
        <div v-if="filteredTasks.length" class="pagination-bar" aria-label="任务分页"><span><template v-if="taskPages>1">{{ taskPage + 1 }} / {{ taskPages }} 页 · </template>{{ filteredTasks.length }} 项</span><div v-if="taskPages>1" class="button-row"><button type="button" class="btn" :disabled="taskPage === 0" @click="taskPage--">上一页</button><button type="button" class="btn" :disabled="taskPage + 1 >= taskPages" @click="taskPage++">下一页</button></div></div>
      </section>
    </div>
    <AppSheet :fit-web-viewport="usesWebWorkspaceLayout() || usesAndroidPilotLayout(route.path)" :open="taskEditorOpen" :title="editingTask ? '编辑任务' : '添加任务'" title-id="task-editor-title" :busy="savingTask" @close="closeTaskEditor">
      <form class="sheet-form" :class="{'pc-plan-fields':desk}" @submit.prevent="saveTask">
        <p v-if="editingTask" class="helper-text">任务状态与已记录用时会被保留。</p>
        <p v-if="error" class="error-text" role="alert">{{ error }}</p>
        <PlanContentFields v-if="desk" :model-value="taskDraft" :categories="categories">
          <div class="form-grid"><ScheduleDatePicker v-model="taskDraft.date" label="日期" :min="plan?.startDate" :max="plan?.endDate" required/><ScheduleSelect v-model="taskDraft.tagId" label="标签" :options="tagOptions"/></div>
          <div class="form-grid"><PlanTimeInput v-model="taskDraft.startTime" label="开始时间"/><PlanTimeInput v-model="taskDraft.endTime" label="结束时间"/></div>
          <label>排序<input v-model.number="taskDraft.sortOrder" type="number" min="0" required/></label>
        </PlanContentFields>
        <template v-else>
        <label>任务标题<input v-model="taskDraft.title" required /></label><label>任务内容<textarea v-model="taskDraft.description" rows="3" /></label>
        <div class="form-grid"><label>日期<input v-model="taskDraft.date" type="date" :min="plan?.startDate" :max="plan?.endDate" required /></label><label>标签<select v-model="taskDraft.tagId"><option value="">未分类</option><option v-for="tag in tags.filter(tag => !tag.localOnly)" :key="tag.id" :value="tag.id">{{ tag.name }}</option></select></label></div>
        <div class="form-grid"><PlanTimeInput v-model="taskDraft.startTime" label="开始时间"/><PlanTimeInput v-model="taskDraft.endTime" label="结束时间"/></div>
        <div class="form-grid"><label>分类<input v-model="taskDraft.category" maxlength="40" required /></label><label>排序<input v-model.number="taskDraft.sortOrder" type="number" min="0" required /></label></div>
        <label>计划分钟<input v-model.number="taskDraft.plannedMinutes" type="number" min="1" max="1440" required /></label><label>验收标准（每行一项）<textarea v-model="acceptanceText" rows="3" /></label><label>资料链接<input v-model="taskDraft.resourceUrl" type="url" /></label><label class="check"><input v-model="taskDraft.required" type="checkbox" />计入核心完成率</label>
        </template>
        <div class="button-row sheet-actions"><button class="btn" type="button" :disabled="savingTask" @click="closeTaskEditor">取消编辑</button><button class="btn primary" :disabled="savingTask">{{ savingTask ? '保存中…' : editingTask ? '保存修改' : '保存任务' }}</button></div>
      </form>
    </AppSheet>
    <AppSheet :fit-web-viewport="usesWebWorkspaceLayout() || usesAndroidPilotLayout(route.path)" v-if="desk" :open="tagOpen" :title="editingTag?'编辑标签':'添加标签'" title-id="plan-tag-editor" :busy="tagBusy" exact-backdrop @close="closeTag">
      <form v-if="tagOpen" class="sheet-form pc-plan-fields" novalidate @submit.prevent="saveTag">
        <label>标签名称<input ref="tagNameInput" v-model="tagDraft.name" maxlength="60" aria-required="true" :aria-invalid="tagNameError" :aria-describedby="tagNameError?'plan-tag-error':undefined" :disabled="tagBusy" @input="()=>{if(tagNameError){tagError='';tagNameError=false;}}"/></label>
        <p v-if="tagError" id="plan-tag-error" class="pc-plan-field-error" role="alert">{{ tagError }}</p>
        <div class="pc-tag-preview" aria-label="标签预览" role="group"><span>实时预览</span><PlanTagPill :name="(tagDraft.name.trim()||'标签名称')+(editingTag?.overall?' · 总计':'')" :color="tagDraft.color"/></div>
        <PlanTagColor v-model="tagDraft.color" :slots="palette" :disabled="tagBusy" @validity="tagColorValid=$event"/>
        <div class="pc-plan-actions sheet-actions"><button class="btn" type="button" :disabled="tagBusy" @click="closeTag">取消</button><button class="btn primary" :disabled="tagBusy || !tagColorValid">{{ tagBusy?'保存中…':'保存标签' }}</button></div>
      </form>
    </AppSheet>
    <PlanConfirm v-if="desk" :open="!!deletePrompt" :title="deletePrompt?.title??''" :message="deletePrompt?.message??''" :action="deletePrompt?.action??''" :busy="deleteBusy" :error="deleteError" @close="deletePrompt=null" @confirm="applyDelete"/>
    </template>
  </div>
</template>
<style scoped>
.tag-editor{display:grid;grid-template-columns:minmax(140px,1fr) minmax(260px,340px) auto auto;gap:14px;width:100%;align-items:start}.tag-editor>.btn{grid-column:auto}.tag-editor>input{width:100%;min-width:0}@media(max-width:900px){.tag-editor{grid-template-columns:minmax(0,1fr);width:100%}.tag-editor :deep(.color-picker){grid-column:1/-1;width:100%;max-width:360px}.tag-editor>.btn{grid-column:1/-1}}
</style>
