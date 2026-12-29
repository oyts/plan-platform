<script lang="ts">
// The shell remounts this page when the selected route in the URL changes.
let createdRouteFocus:{id:string;owner:string;scope:string}|undefined;
</script>
<script setup lang="ts">
import ColorPicker from '@/components/ColorPicker.vue';
import { routeEffort } from '@/routeStages';
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, apiMessage, OfflineQueuedError, serverScope } from '@/api/client';
import { requiresConnection } from '@/connectionState';
import AppSheet from '@/components/AppSheet.vue';
import LocalBadge from '@/components/LocalBadge.vue';
import { routeGroups } from '@/routeStages';
import { routeStatus } from '@/routeProgress';
import { cleanChecklist } from '@/pcPlanFields';
import { usesAndroidPilotLayout, usesWebPilotLayout, usesWorkspaceLayout, usesWebWorkspaceLayout } from '@/workspaceLayout';
import { provideStarboundFields } from '@/ui-foundation/starboundFields';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import PlanGrowText from '@/components/PlanGrowText.vue';
import PlanChecklist from '@/components/PlanChecklist.vue';
import PlanTagColor from '@/components/PlanTagColor.vue';
import PlanConfirm from '@/components/PlanConfirm.vue';
import {defaultTagPalette,readTagPalette,saveTagPalette} from '@/tagPalette';
import { useAuthStore } from '@/stores/auth';
import type { Mainline, MainlineItem, MainlineStage } from '@/types';
const route = useRoute(); const router = useRouter(); const auth=useAuthStore();
const lines = ref<Mainline[]>([]); const selectedId = ref(typeof route.query.line === 'string' ? route.query.line : '');
const error = ref(''); const notice = ref(''); const saving = ref(false);
const creatingLine = ref(false);
const createOpen=ref(false), createError=ref(''), createTrigger=ref<HTMLButtonElement>();
const recycleTarget=ref<{kind:'line'|'step';id:string;name:string}|null>(null), recycling=ref(false), recycleError=ref('');
const selected = computed(() => lines.value.find(line => line.id === selectedId.value) ?? lines.value[0]);
const desk=computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout(route.path)), loading=ref(true), readError=ref('');
const starSurfaces=provideStarboundFields(() => usesAndroidPilotLayout(route.path) || usesWebPilotLayout(route.path));
function choiceStatus(line: Mainline) {
  if (line.paused) return { tone: 'paused', label: '已暂停' };
  if (!line.total) return { tone: 'pending', label: '无步骤' };
  if (line.completed >= line.total) return { tone: 'done', label: '已完成' };
  if (line.items.some(item => item.unlocked && item.status === 'RUNNING' && item.startedAt)) return { tone: 'running', label: '计时中' };
  if (line.completed || line.items.some(item => item.accumulatedSeconds > 0 || ['RUNNING', 'PAUSED', 'PARTIAL'].includes(item.status))) return { tone: 'started', label: '已推进' };
  return { tone: 'pending', label: '未开始' };
}
const choiceStates = computed(() => new Map(lines.value.map(line => [line.id, choiceStatus(line)])));
const linePage=ref(1), linePageSize=6;
const linePages=computed(()=>Math.max(1,Math.ceil(lines.value.length/linePageSize)));
const currentLinePage=computed(()=>Math.min(linePage.value,linePages.value));
const shownLines=computed(()=>desk.value?lines.value.slice((currentLinePage.value-1)*linePageSize,currentLinePage.value*linePageSize):lines.value);
watch([()=>selected.value?.id,desk],([id])=>{
  const index=lines.value.findIndex(line=>line.id===id);
  if(index>=0)linePage.value=Math.floor(index/linePageSize)+1;
},{flush:'sync'});
const effort = computed(() => selected.value ? routeEffort(selected.value.items) : { total: 0, remaining: 0 });
const lineDraft = reactive({ name: '', description: '', color: '#002FA7', executionMode: 'FLEXIBLE' });
const lineEdit = reactive({ name: '', description: '', color: '#002FA7', executionMode: 'FLEXIBLE', version: 0 });
const modeChoices=[{value:'FLEXIBLE',label:'自由推进'},{value:'SEQUENTIAL',label:'顺序推进'}];
const palette=ref(defaultTagPalette()), newColorValid=ref(true), editColorValid=ref(true);
watch([desk,()=>auth.user?.id],([simple,owner])=>{
  palette.value=simple&&owner?readTagPalette(localStorage,serverScope(),owner):defaultTagPalette();
},{immediate:true});
function rememberColor(color:string,owner:string|undefined,scope:string){
  if(!desk.value||!owner||auth.user?.id!==owner||serverScope()!==scope)return;
  try{palette.value=saveTagPalette(localStorage,scope,owner,color);}catch{/* Optional device preference. */}
}
const sheet = ref<'step' | 'line' | 'stages' | null>(null);
const editingItem = ref<MainlineItem | null>(null);
const itemDraft = reactive({ title: '', description: '', acceptanceText: '', plannedMinutes: 60, stageId: '', dependencyMode: 'INHERIT', prerequisiteIds: [] as string[] });
const acceptanceItems=ref<string[]>([]);
const dependencyChoices=[{value:'INHERIT',label:'跟随路线推进方式'},{value:'NONE',label:'无前置条件，可独立推进'},{value:'EXPLICIT',label:'指定前置步骤'}];
const stageChoices=computed(()=>[{value:'',label:'未分组'},...(selected.value?.stages??[]).map(s=>({value:s.id,label:s.name}))]);
const editingStage = ref<MainlineStage | null>(null);
const stageDraft = reactive({ name: '', description: '', sortOrder: 0 });
const stageDeleteTarget = ref<MainlineStage|null>(null), stageDeleteError = ref('');
const search = ref(''); const unfinishedOnly = ref(false);
const pages = reactive<Record<string, number>>({}); const collapsed = reactive<Record<string, boolean>>({});
const groups = computed(() => selected.value ? routeGroups(selected.value, search.value, unfinishedOnly.value) : []);
function stageState(group: { total: number; completed: number; started: boolean }) {
  if (!group.total) return { tone: 'pending', label: '无步骤' };
  if (group.completed === group.total) return { tone: 'done', label: '已完成' };
  if (group.completed || group.started) return { tone: 'running', label: '进行中' };
  return { tone: 'pending', label: '待开始' };
}
const stageStates = computed(() => new Map(groups.value.map(group => [group.id, stageState(group)])));
const defaultStage=computed(()=>{
  const list=selected.value?routeGroups(selected.value):[];
  return (list.find(g=>g.items.some(i=>i.status==='RUNNING'))??list.find(g=>g.completed<g.total)??list[0])?.id;
});
function folded(id:string){
  return collapsed[id]??(desk.value&&!search.value.trim()&&!unfinishedOnly.value&&id!==defaultStage.value);
}
const candidates = computed(() => selected.value?.items.filter(i => i.id !== editingItem.value?.id) ?? []);
function showError(e: unknown) { error.value = apiMessage(e).replace(/主线/g, '目标路线'); }
async function selectLine(id: string) { selectedId.value = id; await router.replace({ path: '/mainlines', query: { line: id } }); }
async function load() {
  lines.value = (await api.get<Mainline[]>('/mainlines')).data;
  if (selected.value && selectedId.value !== selected.value.id) await selectLine(selected.value.id);
}
async function readRoutes(){
  loading.value=true;readError.value='';
  try{await load();}
  catch(e){readError.value=apiMessage(e).replace(/主线/g,'目标路线');if(!desk.value)showError(e);}
  finally{loading.value=false;}
  const created=createdRouteFocus;
  if(desk.value&&!readError.value&&created&&created.id===selected.value?.id&&created.owner===auth.user?.id&&created.scope===serverScope()){
    createdRouteFocus=undefined;notice.value='目标路线已创建。';
    await nextTick();createTrigger.value?.focus({preventScroll:true});
  }
}
async function createLine() {
  if(desk.value){await createDesktopLine();return;}
  if (creatingLine.value || (desk.value&&!newColorValid.value)) return; creatingLine.value = true;
  const owner=auth.user?.id,scope=serverScope();
  try { error.value = ''; const { data } = await api.post<Mainline>('/mainlines', lineDraft); rememberColor(lineDraft.color,owner,scope); lineDraft.name = ''; lineDraft.description = ''; selectedId.value = data.id; await load(); await selectLine(data.id); } catch (e) { showError(e); } finally { creatingLine.value = false; }
}
function openCreate(){
  if(creatingLine.value||requiresConnection())return;
  Object.assign(lineDraft,{name:'',description:'',color:'#002FA7',executionMode:'FLEXIBLE'});
  createError.value='';newColorValid.value=true;createOpen.value=true;
}
async function closeCreate(){
  if(creatingLine.value)return;
  createOpen.value=false;createError.value='';
  await nextTick();createTrigger.value?.focus({preventScroll:true});
}
async function createDesktopLine(){
  if(!createOpen.value||creatingLine.value||requiresConnection()||!newColorValid.value||!lineDraft.name.trim())return;
  creatingLine.value=true;createError.value='';error.value='';notice.value='';
  const owner=auth.user?.id,scope=serverScope();
  try{
    const {data}=await api.post<Mainline>('/mainlines',{...lineDraft});
    rememberColor(lineDraft.color,owner,scope);
    if(!lines.value.some(line=>line.id===data.id))lines.value=[...lines.value,data];
    if(owner&&owner===auth.user?.id&&scope===serverScope())createdRouteFocus={id:data.id,owner,scope};
    creatingLine.value=false;await closeCreate();
    await selectLine(data.id);
  }catch(e){createError.value=apiMessage(e).replace(/主线/g,'目标路线');}
  finally{creatingLine.value=false;}
}
function openStep(item: MainlineItem | null = null) {
  if (item?.localState || selected.value?.localState) return;
  editingItem.value = item; error.value = '';
  acceptanceItems.value=item?[...item.acceptance]:['完成本步骤'];
  Object.assign(itemDraft, { title: item?.title ?? '', description: item?.description ?? '', acceptanceText: item?.acceptance.join('\n') ?? '完成本步骤', plannedMinutes: item?.plannedMinutes ?? 60, stageId: item?.stageId ?? '', dependencyMode: item?.dependencyMode ?? 'INHERIT', prerequisiteIds: [...(item?.prerequisiteIds ?? [])] });
  sheet.value = 'step';
}
async function saveStep() {
  if (!selected.value || saving.value) return;
  const item = editingItem.value;
  const routingChanged = !item || itemDraft.stageId !== (item.stageId ?? '') || itemDraft.dependencyMode !== (item.dependencyMode ?? 'INHERIT') || JSON.stringify([...itemDraft.prerequisiteIds].sort()) !== JSON.stringify([...(item.prerequisiteIds ?? [])].sort());
  const payload = { title: itemDraft.title, description: itemDraft.description, acceptance: desk.value?cleanChecklist(acceptanceItems.value):itemDraft.acceptanceText.split('\n').map(s => s.trim()).filter(Boolean), plannedMinutes: itemDraft.plannedMinutes,
    sortOrder: item?.sortOrder ?? selected.value.nextSortOrder ?? Math.max(-1, ...selected.value.items.map(i => i.sortOrder)) + 1, version: item?.version,
    ...(!requiresConnection() && routingChanged ? { routing: { stageId: itemDraft.stageId || null, dependencyMode: itemDraft.dependencyMode, prerequisiteIds: itemDraft.dependencyMode === 'EXPLICIT' ? itemDraft.prerequisiteIds : [] } } : {}) };
  saving.value = true; error.value = '';
  try {
    if (item) await api.put('/mainlines/items/' + item.id, payload);
    else await api.post('/mainlines/' + selected.value.id + '/items', payload);
    await load(); sheet.value = null; notice.value = '步骤已保存。';
  } catch (e) {
    if (e instanceof OfflineQueuedError) { sheet.value = null; notice.value = '修改已保存在本机，联网后可同步。'; await load().catch(showError); }
    else showError(e);
  } finally { saving.value = false; }
}
function openLine() {
  if (!selected.value) return;
  Object.assign(lineEdit, { name: selected.value.name, description: selected.value.description, color: selected.value.color, executionMode: selected.value.executionMode ?? 'SEQUENTIAL', version: selected.value.version });
  error.value = ''; sheet.value = 'line';
}
async function saveLine() {
  if (!selected.value || saving.value || (desk.value&&!editColorValid.value)) return; saving.value = true; error.value = '';
  const owner=auth.user?.id,scope=serverScope();
  try { await api.put('/mainlines/' + selected.value.id, lineEdit); rememberColor(lineEdit.color,owner,scope); await load(); sheet.value = null; }
  catch (e) { showError(e); } finally { saving.value = false; }
}
function openStages() { resetStage(); error.value = ''; sheet.value = 'stages'; }
function resetStage() { editingStage.value = null; Object.assign(stageDraft, { name: '', description: '', sortOrder: Math.max(-1, ...(selected.value?.stages ?? []).map(s => s.sortOrder)) + 1 }); }
function editStage(stage: MainlineStage) { editingStage.value = stage; Object.assign(stageDraft, stage); }
async function saveStage() {
  if (!selected.value || saving.value) return; saving.value = true; error.value = '';
  try {
    if (editingStage.value) await api.put('/mainlines/stages/' + editingStage.value.id, { ...stageDraft, version: editingStage.value.version });
    else await api.post('/mainlines/' + selected.value.id + '/stages', stageDraft);
    await load(); resetStage();
  } catch (e) { showError(e); } finally { saving.value = false; }
}
async function removeStage(stage: MainlineStage) {
  if (saving.value || requiresConnection()) return;
  if (desk.value) { stageDeleteError.value=''; stageDeleteTarget.value=stage; return; }
  if (!confirm('删除阶段“' + stage.name + '”？步骤会保留并移至未分组。')) return;
  await deleteStage(stage);
}
async function deleteStage(stage:MainlineStage, modal=false) {
  if(saving.value||requiresConnection())return;
  saving.value = true; error.value = '';
  if(modal)stageDeleteError.value='';
  try { await api.delete('/mainlines/stages/' + stage.id, { params: { version: stage.version } }); if(modal)stageDeleteTarget.value=null; await load(); resetStage(); }
  catch (e) { if(modal)stageDeleteError.value=apiMessage(e); else showError(e); } finally { saving.value = false; }
}
async function action(item: MainlineItem, type: 'start' | 'pause' | 'complete') {
  try { error.value = ''; if (type === 'complete') await api.post('/mainlines/items/' + item.id + '/complete', { note: '', version: item.version }); else await api.post('/mainlines/items/' + item.id + '/' + type, null, { params: { version: item.version } }); await load(); } catch (e) { showError(e); }
}
async function removeLine() {
  if (!selected.value || !confirm('将目标路线“' + selected.value.name + '”移入回收站？')) return;
  try { await api.delete('/mainlines/' + selected.value.id); selectedId.value = ''; await load(); if (!selected.value) await router.replace('/mainlines'); } catch (e) { showError(e); }
}
async function removeItem(item: MainlineItem) {
  if (!confirm('将步骤“' + item.title + '”移入回收站？')) return;
  try { await api.delete('/mainlines/items/' + item.id); await load(); } catch (e) { showError(e); }
}
function askRecycle(item?:MainlineItem){
  if(!selected.value||requiresConnection()||item?.localState||recycling.value)return;
  recycleError.value='';
  recycleTarget.value=item?{kind:'step',id:item.id,name:item.title}:{kind:'line',id:selected.value.id,name:selected.value.name};
}
async function recycle(){
  const target=recycleTarget.value;
  if(!target||recycling.value||requiresConnection())return;
  recycling.value=true;recycleError.value='';error.value='';
  try{
    await api.delete(target.kind==='step'?'/mainlines/items/'+target.id:'/mainlines/'+target.id);
    if(target.kind==='line')selectedId.value='';
    recycleTarget.value=null;
    await load().catch(showError);
    if(target.kind==='line'&&!selected.value)await router.replace('/mainlines');
  }catch(e){recycleError.value=apiMessage(e).replace(/主线/g,'目标路线');}
  finally{recycling.value=false;}
}
const stagePageSize = computed(() => desk.value ? 5 : 10);
function stagePages(count: number) { return Math.max(1, Math.ceil(count / stagePageSize.value)); }
function pageNumber(id: string, count: number) { return Math.min(pages[id] ?? 1, stagePages(count)); }
function visibleItems(id: string, items: MainlineItem[]) {
  const start = (pageNumber(id, items.length) - 1) * stagePageSize.value;
  return items.slice(start, start + stagePageSize.value);
}
function blockers(item: MainlineItem) { return (item.blockers ?? []).map(id => selected.value?.items.find(i => i.id === id)?.title ?? '已移除的前置步骤').join('、') || '前面的未完成步骤'; }
watch([search, unfinishedOnly, selectedId], () => { Object.keys(pages).forEach(k => delete pages[k]);if(desk.value)Object.keys(collapsed).forEach(k=>delete collapsed[k]); });
watch(() => route.query.line, id => { selectedId.value = typeof id === 'string' ? id : ''; });
onMounted(readRoutes);
</script>
<template><div class="page" :class="{'pc-route-manage':desk,'pc-route-manage--star':desk&&starSurfaces}">
  <router-link v-if="!desk" class="btn" to="/organize">结构复制、暂停与分页历史</router-link>
  <p v-if="!desk&&selected?.paused" class="helper-text" role="status">此路线已暂停。阶段、依赖和历史仍保留，恢复路线后可继续开始或完成步骤。</p>
  <section class="page-head"><div><p v-if="!desk" class="eyebrow">ROUTE / STEPS</p><h1>目标路线</h1><p v-if="!desk">不设结束日期，按自己的节奏逐步推进。</p></div><router-link v-if="desk" class="btn" to="/organize">编排与历史</router-link></section>
  <p v-if="error && !sheet" class="error-text" role="alert">{{ error }}</p><p v-if="notice" class="helper-text" role="status">{{ notice }}</p>
  <p v-if="desk&&loading" class="pc-route-read" role="status">正在读取目标路线…</p>
  <div v-else-if="desk&&readError" class="pc-route-read"><p class="error-text" role="alert">{{readError}}</p><button class="btn" type="button" @click="readRoutes">重新读取路线</button></div>
  <div v-else class="mainline-layout"><aside class="line-list" aria-label="路线列表">
    <template v-if="desk">
      <header class="pc-line-head">
        <div class="pc-line-heading"><h2>我的路线</h2><span>{{lines.length}} 条</span></div>
        <div class="pc-line-tools">
          <nav v-if="linePages>1" class="route-pagination pc-line-pages" aria-label="路线列表分页">
            <button class="btn" type="button" :disabled="currentLinePage===1" @click="linePage=currentLinePage-1">上一页</button>
            <span role="status">{{currentLinePage}} / {{linePages}}</span>
            <button class="btn" type="button" :disabled="currentLinePage===linePages" @click="linePage=currentLinePage+1">下一页</button>
          </nav>
          <router-link class="btn" to="/ai?mode=ROUTE">使用 AI 构建目标路线</router-link>
          <button ref="createTrigger" class="btn primary" type="button" :disabled="requiresConnection()" aria-haspopup="dialog" @click="openCreate">新建目标路线</button>
        </div>
      </header>
      <div v-if="shownLines.length" class="pc-line-choices">
        <button v-for="line in shownLines" :key="line.id" class="pc-line-choice" type="button" :aria-current="selected?.id===line.id?'true':undefined" @click="selectLine(line.id)">
          <i :style="{background:line.color}" aria-hidden="true"/><strong>{{line.name}}</strong><span class="pc-line-choice-meta"><span class="pc-line-state" :data-tone="choiceStates.get(line.id)?.tone">{{choiceStates.get(line.id)?.label}}</span><span><span class="pc-line-done">完成 </span>{{line.completed}} / {{line.total}}</span></span>
        </button>
      </div>
      <p v-if="requiresConnection()" class="pc-line-note helper-text">离线时可查看已缓存路线，新建路线需联网。</p>
    </template>
    <template v-else>
      <button v-for="line in lines" :key="line.id" :class="{ active: selected?.id === line.id }" @click="selectLine(line.id)"><i :style="{ background: line.color }"/><strong>{{ line.name }}</strong><span>{{ line.completed }}/{{ line.total }}</span></button>
      <router-link class="btn" to="/ai?mode=ROUTE">使用 AI 构建目标路线</router-link>
      <details class="route-create" :open="!lines.length"><summary>新建目标路线</summary>
        <form @submit.prevent="createLine"><label>路线名称<input v-model="lineDraft.name" maxlength="120" placeholder="新路线名称" required/></label><label>路线说明<textarea v-model="lineDraft.description" maxlength="1000" placeholder="希望达成什么目标"/></label><div class="route-field"><label for="new-route-mode">推进方式</label><select id="new-route-mode" v-model="lineDraft.executionMode"><option value="FLEXIBLE">自由推进</option><option value="SEQUENTIAL">顺序推进</option></select></div><ColorPicker v-model="lineDraft.color" label="路线颜色"/><button class="btn primary" :disabled="requiresConnection() || creatingLine">{{ creatingLine ? '创建中…' : '新建路线' }}</button><p class="helper-text">新建路线、阶段及依赖调整需联网；已缓存步骤可离线编辑内容。</p></form>
      </details>
    </template>
  </aside><section v-if="selected" class="section route-content">
    <router-link v-if="!desk&&!selected.localState" class="btn" :to="{ path: '/ai', query: { mode: 'ROUTE', target: selected.id } }">使用 AI 调整此目标路线</router-link>
    <header v-if="desk" class="pc-route-title">
      <div class="pc-title-line"><h2>{{ selected.name }}</h2><button class="btn primary" :disabled="requiresConnection()||!!selected.localState" @click="openStep()">添加步骤</button></div>
      <div class="pc-route-count"><strong>完成 {{selected.completed}} / {{selected.total}} 步</strong><progress v-if="selected.total" :value="selected.completed" :max="selected.total" aria-label="路线步骤完成进度"/><span>{{selected.executionMode==='FLEXIBLE'?'自由推进':'顺序推进'}}</span><LocalBadge :state="selected.localState"/></div>
      <p v-if="selected.paused" class="helper-text" role="status">路线已暂停。恢复后可继续推进，现有进度保留。</p>
      <details v-if="selected.description" :key="selected.id" class="pc-route-notes"><summary>路线说明</summary><p>{{selected.description}}</p></details>
      <div class="button-row pc-route-secondary">
        <button class="btn" :disabled="requiresConnection()||!!selected.localState" @click="openLine">路线设置</button>
        <button class="btn" :disabled="requiresConnection()" @click="openStages">管理阶段</button>
        <router-link v-if="!selected.localState" class="btn" :to="{path:'/ai',query:{mode:'ROUTE',target:selected.id}}">使用 AI 调整此目标路线</router-link>
        <button class="btn danger pc-route-recycle" type="button" :disabled="requiresConnection()" @click="askRecycle()"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M6 4V2h4v2M4 4l.6 10h6.8L12 4M7 6.5v4.5m2-4.5V11"/></svg>移入回收站</button>
      </div>
    </header>
    <header v-else class="section-title"><div><p class="helper-text">{{ selected.completed }} / {{ selected.total }} 步骤 · {{ selected.executionMode === 'FLEXIBLE' ? '自由推进' : '顺序推进' }}</p><h2>{{ selected.name }}</h2><p>{{ selected.description }}</p><LocalBadge :state="selected.localState"/></div><div class="button-row"><button class="btn" :disabled="requiresConnection() || !!selected.localState" @click="openLine">路线设置</button><button class="btn" :disabled="requiresConnection()" @click="openStages">管理阶段</button><button class="btn primary" :disabled="requiresConnection() || !!selected.localState" @click="openStep()">添加步骤</button><button class="text-btn danger-text" :disabled="requiresConnection()" @click="removeLine">移入回收站</button></div></header>
    <div class="route-filters"><label>搜索步骤<input v-model="search" type="search" placeholder="标题或说明"/></label><label class="check-row"><input v-model="unfinishedOnly" type="checkbox"/>只看未完成</label><template v-if="!desk"><button class="text-btn" @click="groups.forEach(g => collapsed[g.id] = true)">折叠全部</button><button class="text-btn" @click="groups.forEach(g => collapsed[g.id] = false)">展开全部</button></template></div>
    <p class="helper-text" aria-label="整条路线参考投入">整条路线参考投入 {{ effort.total }} 分钟 · 未完成步骤参考 {{ effort.remaining }} 分钟<span v-if="!desk">。按完整路线计算，不随搜索或分页改变；不是截止日期或实际剩余工时。</span></p>
    <section v-for="group in groups" :key="group.id" class="route-stage" :aria-label="group.name">
      <header class="route-stage-header">
        <div class="pc-stage-line"><button class="route-stage-toggle" :aria-expanded="!folded(group.id)" @click="collapsed[group.id] = !folded(group.id)"><strong>{{ group.name }} <span v-if="desk" class="pc-line-state pc-stage-state" :data-tone="stageStates.get(group.id)?.tone">{{ stageStates.get(group.id)?.label }}</span></strong><span>{{ group.completed }} / {{ group.total }} 完成 · {{ folded(group.id) ? '展开' : '收起' }}</span></button>
        <nav v-if="desk&&!folded(group.id)&&stagePages(group.items.length)>1" class="route-pagination" :aria-label="group.name+'步骤分页'"><button class="btn" :disabled="pageNumber(group.id,group.items.length)===1" @click="pages[group.id]=pageNumber(group.id,group.items.length)-1">上一页</button><span role="status">{{pageNumber(group.id,group.items.length)}} / {{stagePages(group.items.length)}}</span><button class="btn" :disabled="pageNumber(group.id,group.items.length)>=stagePages(group.items.length)" @click="pages[group.id]=pageNumber(group.id,group.items.length)+1">下一页</button></nav></div>
        <p v-if="!desk||!folded(group.id)" class="helper-text">阶段参考 {{ group.effort.total }} 分钟 · 未完成步骤 {{ group.effort.remaining }} 分钟</p>
        <details v-if="desk&&group.description&&!folded(group.id)" class="pc-route-notes"><summary>阶段说明</summary><p>{{group.description}}</p></details>
        <p v-else-if="!desk&&group.description" class="helper-text">{{ group.description }}</p>
      </header>
      <div v-if="!folded(group.id)">
        <article v-for="item in visibleItems(group.id, group.items)" :key="item.id" class="mainline-step" :class="{ locked: !item.unlocked }">
          <strong class="step-number">{{ String(item.sortOrder + 1).padStart(2, '0') }}</strong>
          <div class="route-step-body"><h3 v-if="desk">{{item.title}}</h3><span class="helper-text" :class="{'pc-step-state':desk}" :data-step-status="desk?item.status:undefined">{{ routeStatus(item.status) }} · {{ item.plannedMinutes }} 分钟参考</span><LocalBadge :state="item.localState"/><h3 v-if="!desk">{{ item.title }}</h3><details v-if="desk&&item.description" class="pc-route-notes"><summary>步骤说明</summary><p>{{item.description}}</p></details><p v-else-if="!desk">{{ item.description }}</p><p v-if="!item.unlocked && item.status !== 'COMPLETED'" class="helper-text">{{desk?'前置未完成：':'等待：'}}{{ blockers(item) }}</p></div>
          <div class="button-row"><button v-if="!desk" class="btn" :disabled="!!item.localState" @click="openStep(item)">编辑步骤</button><button v-if="item.status !== 'RUNNING' && item.status !== 'COMPLETED'" class="btn" :disabled="!item.unlocked || !!item.localState || requiresConnection()" @click="action(item, 'start')">开始</button><button v-if="item.status === 'RUNNING'" class="btn" :disabled="requiresConnection() || !!item.localState" @click="action(item, 'pause')">暂停</button><button v-if="item.status !== 'COMPLETED'" class="btn primary" :disabled="!item.unlocked || !!item.localState || requiresConnection()" @click="action(item, 'complete')">完成</button><div v-if="desk" class="pc-step-tools">
            <button class="btn" :disabled="!!item.localState" @click="openStep(item)">编辑步骤</button>
            <div class="pc-step-recycle"><button class="btn danger" type="button" :disabled="requiresConnection()||!!item.localState" @click="askRecycle(item)"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M6 4V2h4v2M4 4l.6 10h6.8L12 4M7 6.5v4.5m2-4.5V11"/></svg>移入回收站</button></div>
          </div><button v-else class="text-btn danger-text" :disabled="requiresConnection() || !!item.localState" @click="removeItem(item)">移入回收站</button></div>
        </article>
        <p v-if="!group.items.length" class="helper-text">没有符合筛选条件的步骤。</p>
        <nav v-if="!desk&&stagePages(group.items.length) > 1" class="route-pagination" :aria-label="group.name + '步骤分页'"><button class="btn" :disabled="pageNumber(group.id, group.items.length) === 1" @click="pages[group.id] = pageNumber(group.id, group.items.length) - 1">上一页</button><span>{{ pageNumber(group.id, group.items.length) }} / {{ stagePages(group.items.length) }} · 共 {{ group.items.length }} 步骤</span><button class="btn" :disabled="pageNumber(group.id, group.items.length) >= stagePages(group.items.length)" @click="pages[group.id] = pageNumber(group.id, group.items.length) + 1">下一页</button></nav>
      </div>
    </section>
    <p v-if="!desk" class="helper-text">阶段只负责整理步骤，不设截止日期。参考分钟用于估算练习投入，不代表每日配额。</p>
  </section><section v-else class="empty section">先创建一条目标路线。</section></div>
  <AppSheet v-if="desk" :open="createOpen" title="新建目标路线" title-id="pc-new-route-title" :busy="creatingLine" :fit-web-viewport="usesWebWorkspaceLayout() || usesAndroidPilotLayout(route.path)" initial-focus="#pc-new-route-name" exact-backdrop @close="closeCreate">
    <form class="route-editor pc-route-form" @submit.prevent="createLine">
      <p v-if="createError" class="error-text" role="alert">{{createError}}</p>
      <label>路线名称<input id="pc-new-route-name" v-model="lineDraft.name" maxlength="120" placeholder="新路线名称" required :disabled="creatingLine"/></label>
      <PlanGrowText v-model="lineDraft.description" label="路线说明" :maxlength="1000" :disabled="creatingLine" placeholder="希望达成什么目标"/>
      <ScheduleSelect v-model="lineDraft.executionMode" label="推进方式" :options="modeChoices" :disabled="creatingLine"/>
      <PlanTagColor v-model="lineDraft.color" :slots="palette" label="路线颜色" :disabled="creatingLine" @validity="newColorValid=$event"/>
      <p v-if="requiresConnection()" class="helper-text">新建路线需联网，恢复连接后可以保存。</p>
      <div class="button-row pc-route-form-actions"><button class="btn" type="button" :disabled="creatingLine" @click="closeCreate">取消</button><button class="btn primary" :disabled="creatingLine||requiresConnection()||!newColorValid||!lineDraft.name.trim()">{{creatingLine?'创建中…':'创建路线'}}</button></div>
    </form>
  </AppSheet>
  <PlanConfirm v-if="desk" :open="!!recycleTarget" :title="recycleTarget?.kind==='step'?'将步骤移入回收站？':'将路线移入回收站？'" :message="`「${recycleTarget?.name??''}」可在回收站中查看和恢复。`" action="移入回收站" :busy="recycling" :error="recycleError" @close="recycleTarget=null" @confirm="recycle"/>
  <AppSheet :open="sheet !== null" :title="sheet === 'step' ? (editingItem ? '编辑步骤' : '添加步骤') : sheet === 'line' ? '路线设置' : '管理阶段'" title-id="route-editor-title" :busy="saving" :fit-web-viewport="usesWebWorkspaceLayout() || usesAndroidPilotLayout(route.path)" @close="sheet = null">
    <p v-if="error" class="error-text" role="alert">{{ error }}</p>
    <form v-if="sheet === 'step'" class="route-editor" @submit.prevent="saveStep">
      <label>步骤标题<input v-model="itemDraft.title" maxlength="180" required/></label><template v-if="desk"><PlanGrowText v-model="itemDraft.description" label="步骤说明" :maxlength="2000" :disabled="saving"/><PlanChecklist v-model="acceptanceItems" :disabled="saving"/></template><template v-else><label>步骤说明<textarea v-model="itemDraft.description" maxlength="2000" rows="4"/></label><label>验收项（每行一项）<textarea v-model="itemDraft.acceptanceText" rows="3"/></label></template><label>参考分钟<input v-model.number="itemDraft.plannedMinutes" type="number" min="1" required/></label>
      <fieldset :disabled="requiresConnection()"><legend>步骤组织与前置条件</legend><ScheduleSelect v-if="desk" v-model="itemDraft.stageId" label="所属阶段" :options="stageChoices" :disabled="saving||requiresConnection()"/><div v-else class="route-field"><label for="step-stage">所属阶段</label><select id="step-stage" v-model="itemDraft.stageId"><option value="">未分组</option><option v-for="stage in selected?.stages ?? []" :key="stage.id" :value="stage.id">{{ stage.name }}</option></select></div><ScheduleSelect v-if="desk" v-model="itemDraft.dependencyMode" label="前置条件" :options="dependencyChoices" :disabled="saving||requiresConnection()"/><div v-else class="route-field"><label for="step-dependency">前置条件</label><select id="step-dependency" v-model="itemDraft.dependencyMode"><option value="INHERIT">跟随路线推进方式</option><option value="NONE">无前置条件，可独立推进</option><option value="EXPLICIT">指定前置步骤</option></select></div><div v-if="itemDraft.dependencyMode === 'EXPLICIT'" class="route-prerequisites"><label v-for="candidate in candidates" :key="candidate.id" class="check-row"><input v-model="itemDraft.prerequisiteIds" type="checkbox" :value="candidate.id"/>{{ candidate.title }}</label><p v-if="!candidates.length" class="helper-text">先添加其他步骤，再设置前置条件。</p></div><p class="helper-text">指定前置步骤时，只需完成选中的步骤；阶段本身不会锁定进度。</p></fieldset>
      <p v-if="requiresConnection()" class="helper-text">离线时可修改内容，阶段与前置条件保持不变。</p><button class="btn primary" :disabled="saving">{{ saving ? '保存中…' : '保存步骤' }}</button>
    </form>
    <form v-if="sheet === 'line'" class="route-editor" :class="{'pc-route-form':desk}" @submit.prevent="saveLine"><label>路线名称<input v-model="lineEdit.name" required maxlength="120"/></label><PlanGrowText v-if="desk" v-model="lineEdit.description" label="路线说明" :maxlength="1000" :disabled="saving"/><label v-else>路线说明<textarea v-model="lineEdit.description" maxlength="1000" rows="4"/></label><PlanTagColor v-if="desk" v-model="lineEdit.color" :slots="palette" label="路线颜色" :disabled="saving" @validity="editColorValid=$event"/><ColorPicker v-else v-model="lineEdit.color" label="路线颜色"/><ScheduleSelect v-if="desk" v-model="lineEdit.executionMode" label="推进方式" :options="modeChoices" :disabled="saving"/><div v-else class="route-field"><label for="edit-route-mode">推进方式</label><select id="edit-route-mode" v-model="lineEdit.executionMode"><option value="FLEXIBLE">自由推进</option><option value="SEQUENTIAL">顺序推进</option></select></div><p class="helper-text">顺序推进按步骤位置解锁；单个步骤仍可设置独立的前置条件。旧路线不会被自动改为自由推进。</p><button class="btn primary" :disabled="saving || requiresConnection() || (desk&&!editColorValid)">保存路线设置</button></form>
    <div v-if="sheet === 'stages'" class="route-editor"><div v-for="stage in selected?.stages ?? []" :key="stage.id" class="route-stage-row"><div><strong>{{ stage.name }}</strong><p>{{ stage.description }}</p></div><div class="button-row"><button class="btn" :disabled="saving" @click="editStage(stage)">编辑阶段</button><button class="text-btn danger-text" :disabled="saving || requiresConnection()" @click="removeStage(stage)">删除阶段</button></div></div><form class="route-editor" @submit.prevent="saveStage"><h3>{{ editingStage ? '编辑阶段' : '添加阶段' }}</h3><label>阶段名称<input v-model="stageDraft.name" required maxlength="120"/></label><PlanGrowText v-if="desk" v-model="stageDraft.description" label="阶段说明" :maxlength="1000" :disabled="saving"/><label v-else>阶段说明<textarea v-model="stageDraft.description" maxlength="1000" rows="3"/></label><label>阶段位置<input v-model.number="stageDraft.sortOrder" type="number" min="0" required/></label><div class="button-row"><button class="btn primary" :disabled="saving || requiresConnection()">{{ editingStage ? '保存阶段' : '添加阶段' }}</button><button v-if="editingStage" class="btn" type="button" @click="resetStage">取消编辑</button></div></form><PlanConfirm v-if="desk" :open="!!stageDeleteTarget" title="删除阶段？" :message="`删除「${stageDeleteTarget?.name??''}」后，步骤会保留并移至未分组。`" action="删除阶段" :busy="saving" :error="stageDeleteError" @close="stageDeleteTarget=null" @confirm="stageDeleteTarget&&deleteStage(stageDeleteTarget,true)"/></div>
  </AppSheet>
</div></template>
<style scoped>
.route-content { min-width: 0; }
.mainline-step.locked { opacity: 1; }
.mainline-step.locked .step-number { color: var(--muted); }
.route-create summary { cursor: pointer; padding: 16px; font-weight: 700; color: var(--blue); border-top: 1px solid var(--line); }
.route-create form { border-top: 1px solid var(--line); }
.line-list input[type="color"] { width: 48px; flex: none; min-height: 44px; padding: 4px; }
.route-filters { display: flex; align-items: end; flex-wrap: wrap; gap: 16px; padding: 20px; border-bottom: 1px solid var(--line, var(--line)); }
.route-filters > label:first-child { flex: 1; min-width: 180px; }
.check-row { display: flex; align-items: center; gap: 10px; min-height: 44px; }
.check-row input { width: auto; }
.route-stage { border-bottom: 1px solid var(--line, var(--line)); }
.route-stage-header { padding: 20px 20px 12px; }
.route-stage-toggle { display: flex; width: 100%; justify-content: space-between; gap: 16px; background: transparent; border: 0; padding: 8px 0; text-align: left; cursor: pointer; color: inherit; }
.route-stage-toggle strong { font-size: 20px; }
.route-stage-toggle span { color: #686b76; }
.route-step-body { min-width: 0; overflow-wrap: anywhere; }
.route-pagination { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; padding: 16px 0; }
.route-editor { display: grid; gap: 20px; }
.route-field { display: grid; gap: 8px; }
.route-editor fieldset { display: grid; gap: 16px; margin: 0; padding: 20px; border: 1px solid var(--line); min-width: 0; }
.route-prerequisites { display: grid; gap: 12px; max-height: 260px; overflow-y: auto; }
.route-stage-row { padding-bottom: 16px; border-bottom: 1px solid var(--line); display: grid; gap: 12px; }
@media (max-width: 720px) { .route-stage-toggle { flex-direction: column; gap: 4px; } .route-filters > label:first-child { flex-basis: 100%; } .mainline-step > .button-row { grid-column: 1 / -1; } }
</style>
<style scoped>
.pc-route-manage .page-head{align-items:center;flex-wrap:wrap;gap:8px 12px;padding-block:10px}
.pc-route-manage h1{font-size:clamp(1.35rem,3vw,1.9rem)}
.pc-route-manage a.btn{display:inline-flex;align-items:center;justify-content:center;text-decoration:none;text-align:center}
.pc-route-manage :is(a,button,summary):focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.pc-route-read{margin:12px 0;padding:14px;background:var(--paper);border:1px solid var(--line);border-radius:8px}
.pc-route-manage.page{padding-top:16px}
.pc-route-manage .mainline-layout{grid-template-columns:minmax(0,1fr);align-items:start;gap:10px;margin-top:10px}
.pc-route-manage .line-list{min-width:0;border-color:var(--line);border-radius:8px;background:var(--paper)}
.pc-line-head,.pc-title-line,.pc-route-count,.pc-stage-line{display:flex;align-items:center;justify-content:space-between;gap:6px 12px;flex-wrap:wrap}
.pc-line-head{padding:10px 12px;border-bottom:1px solid var(--line)}
.pc-line-heading,.pc-line-tools{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px}
.pc-line-tools .btn{min-height:34px;padding-block:5px}
.pc-line-choices{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;padding:8px 12px}
.pc-line-choice{display:grid;grid-template-columns:4px minmax(0,1fr) auto;align-items:center;gap:6px;min-width:0;min-height:36px;padding:5px 7px;border:1px solid var(--line);border-radius:6px;background:var(--paper);color:var(--ink);cursor:pointer;text-align:left}
.pc-line-choice:hover{border-color:var(--blue)}
.pc-line-choice i{width:4px;height:14px;border-radius:2px}
.pc-line-choice strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.86rem}
.pc-line-choice>span{color:var(--muted);font-size:.75rem;white-space:nowrap;font-variant-numeric:tabular-nums}
.pc-line-choice-meta{display:flex;align-items:center;gap:5px}
.pc-line-state{border-radius:4px;padding:2px 4px;background:#eef0f4;color:#455266}
.pc-line-state[data-tone=done],.pc-step-state[data-step-status=COMPLETED]{background:#e5f3e9;color:#195a38}
.pc-line-state[data-tone=running]{background:var(--blue-soft);color:var(--blue)}
.pc-line-state[data-tone=started]{background:#eef1fa;color:#394e7e}
.pc-line-state[data-tone=paused],.pc-step-state[data-step-status=PAUSED]{background:#f0edf5;color:#564868}
.pc-line-note{margin:6px 12px}
.pc-line-head h2,.pc-title-line h2{margin:0;overflow-wrap:anywhere}
.pc-line-head h2{font-size:1rem}
.pc-line-head span,.pc-route-count,.pc-line-pages{color:var(--muted);font-size:.85rem;font-variant-numeric:tabular-nums}
.pc-route-manage .line-list>button{padding:8px 10px;grid-template-columns:5px minmax(0,1fr) auto;align-items:center;gap:7px;overflow-wrap:anywhere}
.pc-route-manage .line-list button[aria-current=true]{background:var(--blue-soft);color:var(--blue)}
.pc-route-manage .line-list>button i{min-height:14px;border-radius:2px}
.pc-route-manage .line-list>a.btn{margin:8px 10px}
.pc-route-manage .route-create summary{padding:9px 10px}
.pc-route-manage .line-list form{padding:10px}
.pc-route-manage .route-content{margin-top:0}
.pc-route-title{padding:12px;border-bottom:1px solid var(--line)}
.pc-route-count{justify-content:flex-start;margin:7px 0}
.pc-route-count strong{color:var(--blue)}
.pc-route-count progress{width:min(12rem,100%);height:10px;appearance:none;border:0;overflow:hidden;border-radius:5px;background:var(--blue-soft);accent-color:var(--blue)}
.pc-route-count progress::-webkit-progress-bar{background:var(--blue-soft)}
.pc-route-count progress::-webkit-progress-value{background:var(--blue);border-radius:5px}
.pc-route-count progress::-moz-progress-bar{background:var(--blue);border-radius:5px}
.pc-route-secondary{margin-top:8px;flex-wrap:wrap}
.pc-route-recycle{margin-inline-start:auto}
.pc-route-manage .btn.danger{display:inline-flex;align-items:center;justify-content:center;gap:5px;border-color:var(--danger);color:var(--danger);background:var(--paper)}
.pc-route-manage .btn.danger:hover:not(:disabled){background:#fff1f0}
.pc-route-manage .btn.danger svg{width:14px;fill:none;stroke:currentColor;stroke-width:1.25;stroke-linecap:round;stroke-linejoin:round}
.pc-route-manage .route-filters{padding:9px 12px;gap:7px 12px}
.pc-route-manage .route-filters>label:first-child{min-width:0}
.pc-route-manage .route-content>p{margin:8px 12px}
.pc-route-manage .route-stage-header{padding:8px 12px;background:var(--canvas);border-bottom:1px solid var(--line)}
.pc-stage-line{gap:5px 10px}
.pc-stage-line .route-stage-toggle{width:auto;flex:1 1 14rem;padding:4px 0;gap:6px 12px;flex-wrap:wrap}
.pc-stage-line .route-stage-toggle strong{font-size:1rem;overflow-wrap:anywhere}
.pc-stage-line .route-stage-toggle>span{font-size:.82rem;color:var(--muted)}
.pc-stage-state{display:inline-block;margin-inline-start:4px;font-weight:600;font-size:.75rem;white-space:nowrap}
.pc-route-manage .route-pagination{justify-content:flex-end;gap:5px;padding:0;font-size:.8rem}
.pc-route-manage .route-pagination .btn{padding:4px 7px;min-height:32px}
.pc-route-manage .route-pagination.pc-line-pages{justify-content:center;padding:0}
.pc-route-manage .route-stage-header p{margin:3px 0}
.pc-route-notes{margin:6px 0;font-size:.85rem}
.pc-route-notes summary{color:var(--blue);cursor:pointer}
.pc-route-notes p{white-space:pre-wrap;overflow-wrap:anywhere;margin:3px 0 0}
.pc-route-manage .mainline-step{grid-template-columns:2rem minmax(0,1fr) auto;gap:6px 10px;padding:8px 12px}
.pc-route-manage .step-number{font-size:1rem;font-variant-numeric:tabular-nums}
.pc-route-manage .mainline-step h3{margin:0 0 4px;font-size:1rem}
.pc-route-manage .mainline-step .button-row{flex-wrap:wrap;max-width:15rem;justify-content:flex-end}
.pc-route-manage .mainline-step .btn{min-height:34px;padding:4px 8px}
.pc-step-tools{flex:0 0 100%;display:flex;justify-content:flex-end;align-items:center;flex-wrap:wrap;gap:5px 10px;min-width:0}
.button-row:has(>.primary)>.pc-step-tools{padding-top:5px;border-top:1px solid var(--line)}
.pc-step-recycle{border-inline-start:1px solid var(--line);padding-inline-start:10px}
.pc-route-manage .route-editor{gap:12px}
.pc-route-form :is(p,.helper-text){margin:0}
.pc-route-form label{display:grid;gap:5px;font-size:.85rem;font-weight:650}
.pc-route-form-actions{justify-content:flex-end;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--line)}
.pc-step-state{display:inline-block;padding:3px 6px;border-radius:5px;background:var(--blue-soft);color:var(--blue);font-size:.8rem}
.pc-step-state[data-step-status=PARTIAL]{background:#fff1d8;color:#71470a}
.pc-step-state[data-step-status=PENDING]{background:#eef0f4;color:#455266}
@media(max-width:900px){.pc-route-manage .mainline-layout{grid-template-columns:minmax(0,1fr)}.pc-route-manage .mainline-step{grid-template-columns:2rem minmax(0,1fr)}.pc-route-manage .mainline-step>.button-row{grid-column:2;max-width:none;justify-content:flex-start}}
@media(max-width:900px){.pc-step-tools{justify-content:flex-start}}
@media(max-width:950px){.pc-line-choices{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:700px){.pc-line-choice{min-height:44px}}
@media(max-width:430px){.pc-line-choices{grid-template-columns:minmax(0,1fr)}}
.pc-route-manage--star{
  --route-star-band:#f5edf8;
  --route-star-border:#d6c6e4;
  --route-star-ink:#513280;
  --route-star-accent:#533487;
}
.pc-route-manage--star>.page-head{
  padding:14px 16px;border:1px solid var(--route-star-border);border-inline-start:3px solid #bc465b;
  border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--route-star-band));
}
.pc-route-manage--star :is(.line-list,.route-content){border:1px solid var(--route-star-border);border-radius:10px;background:var(--paper)}
.pc-route-manage--star :is(.pc-line-head,.pc-route-title){
  border-color:var(--route-star-border);border-start-start-radius:inherit;border-start-end-radius:inherit;background:var(--route-star-band);
}
.pc-route-manage--star :is(.page-head h1,.pc-line-heading h2,.pc-title-line h2,.pc-route-count strong){color:var(--route-star-ink)}
.pc-route-manage--star .pc-line-choice{border-color:var(--route-star-border)}
.pc-route-manage--star .pc-line-choice:hover:not([aria-current=true]){background:var(--route-star-band);border-color:var(--route-star-ink)}
.pc-route-manage--star .line-list .pc-line-choice[aria-current=true]{
  border-color:var(--route-star-accent);background:#eee3f7;color:var(--route-star-ink);box-shadow:inset 2px 0 var(--route-star-accent);
}
.pc-route-manage--star .pc-route-count progress{background:#e4d6ee}
.pc-route-manage--star .pc-route-count progress::-webkit-progress-bar{background:#e4d6ee}
.pc-route-manage--star .pc-route-count progress::-webkit-progress-value{background:linear-gradient(to bottom,var(--route-star-accent) 0 40%,transparent 40% 57%,#a14a6b 57%)}
.pc-route-manage--star .pc-route-count progress::-moz-progress-bar{background:linear-gradient(to bottom,var(--route-star-accent) 0 40%,transparent 40% 57%,#a14a6b 57%)}
.pc-route-manage--star .route-stage-header{background:var(--route-star-band);border-color:var(--route-star-border)}
.pc-route-manage--star .route-stage-header:has(.route-stage-toggle[aria-expanded=true]){
  background:#eee3f7;box-shadow:inset 2px 0 var(--route-star-accent);
}
.pc-route-manage--star .route-stage-toggle>strong{color:var(--route-star-ink)}
.pc-route-manage--star .route-stage-toggle:hover>strong{text-decoration:underline;text-underline-offset:.18em}
.pc-route-manage--star .btn:not(.primary,.danger):not(:disabled){color:var(--route-star-ink);border-color:var(--route-star-border)}
.pc-route-manage--star .btn:not(.primary,.danger):hover:not(:disabled){background:var(--route-star-band);border-color:var(--route-star-ink)}
.pc-route-manage--star .btn.primary:not(:disabled){background:var(--route-star-accent);border-color:var(--route-star-accent);color:#fff}
.pc-route-manage--star .btn.primary:hover:not(:disabled){background:#43276f;border-color:#43276f}
.pc-route-manage--star :is(a,button,summary):focus-visible{outline-color:#2557bd}
</style>
