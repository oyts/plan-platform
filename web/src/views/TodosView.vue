<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { api, apiMessage, OfflineQueuedError } from '@/api/client';
import { localDate, shiftDate } from '@/todos';
import type { Todo } from '@/types';
import AppSheet from '@/components/AppSheet.vue';
import LocalBadge from '@/components/LocalBadge.vue';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import PlanGrowText from '@/components/PlanGrowText.vue';
import PlanConfirm from '@/components/PlanConfirm.vue';
import {useCompactWorkspacePilot,usesWebPilotLayout,usesWorkspaceLayout,usesWebWorkspaceLayout} from '@/workspaceLayout';
import { validScheduleDate } from '@/scheduleWindow';
import { usesStarboundFields } from '@/ui-foundation/starboundFields';
import { uiPreferences } from '@/uiPreferences';

const route=useRoute();
function dateLink() { return typeof route.query.date==='string' && validScheduleDate(route.query.date) ? route.query.date : ''; }
const date = ref(dateLink() || localDate()); const filter = ref('OPEN'); const query = ref('');
const rows = ref<Todo[]>([]); const loading = ref(false); const busy = ref(false); const error = ref('');
const quickTitle = ref(''); const page = ref(0); const pageSize = 10;
const compactWorkspace = useCompactWorkspacePilot(() => '/todos');
const desk = computed(() => usesWorkspaceLayout() || compactWorkspace.value);
const starField = computed(() => usesStarboundFields() || ((usesWebPilotLayout('/todos') || compactWorkspace.value) && uiPreferences.theme === 'stars'));
const selectedRange = ref<string>();
const range = computed({
  get:() => selectedRange.value ?? (dateLink() ? 'DAY' : (desk.value || typeof route.query.focus === 'string' ? 'INBOX' : 'DAY')),
  set:(value:string) => { selectedRange.value = value; },
});
const message = ref(''), readError = ref(''), readingCache = ref(false);
const pcStatus = ref<'open' | 'done'>('open'), pcList = ref<HTMLElement>();
const rangeOptions = [
  { value:'INBOX', label:'全部日期（含未安排）' },
  { value:'DAY', label:'指定日期' },
  { value:'RECENT', label:'截至此日的近 31 天' },
  { value:'TRASH', label:'回收站' },
];
const rangeLabel = computed(() => rangeOptions.find(option => option.value === range.value)?.label ?? '');
const groupPageSize = 6, groupPages = reactive<Record<'open' | 'done' | 'trash', number>>({ open:0, done:0, trash:0 });
const editorOpen = ref(false); const editing = ref<Todo | null>(null);
const trashTarget = ref<Todo | null>(null), trashConfirmError = ref('');
const draft = reactive({ title: '', note: '', dueDate: localDate(), done: false });
const saveDisabled = computed(() => busy.value || !draft.title.trim() || (desk.value && !!draft.dueDate && !validScheduleDate(draft.dueDate)));
let requestNumber = 0;
let pendingFocus = typeof route.query.focus==='string' ? route.query.focus : '';
const period = computed(() => ({
  from:range.value === 'DAY' ? date.value : shiftDate(date.value,-30), to:date.value,
}));
const params = computed(() => range.value === 'INBOX' || (desk.value && range.value === 'TRASH')
  ? {scope:'INBOX',deleted:range.value === 'TRASH'}
  : {...period.value,deleted:range.value === 'TRASH'});
const filtered = computed(() => rows.value.filter(row =>
  (filter.value === 'ALL' || (filter.value === 'DONE' ? row.done : !row.done)) &&
  `${row.title} ${row.note}`.toLowerCase().includes(query.value.trim().toLowerCase())));
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)));
const visible = computed(() => filtered.value.slice(page.value * pageSize, (page.value + 1) * pageSize));
const pcGroups = computed(() => {
  const needle = query.value.trim().toLowerCase();
  const matches = rows.value.filter(row => `${row.title} ${row.note}`.toLowerCase().includes(needle));
  function group(id: keyof typeof groupPages, title: string, data: Todo[]) {
    const pages = Math.max(1, Math.ceil(data.length / groupPageSize));
    const page = Math.min(groupPages[id], pages - 1);
    return { id, title, count:data.length, pages, page, visible:data.slice(page * groupPageSize, (page + 1) * groupPageSize) };
  }
  return range.value === 'TRASH' ? [group('trash','待办回收站',matches)] : [
    group('open','待完成',matches.filter(row => !row.done)),
    group('done','已完成',matches.filter(row => row.done)),
  ];
});
const pcGroup = computed(() => pcGroups.value.find(group => group.id === pcStatus.value) ?? pcGroups.value[0]!);
watch(pcGroups, groups => { for (const group of groups) groupPages[group.id] = group.page; });
watch([query, date, range], () => { Object.assign(groupPages,{open:0,done:0,trash:0}); message.value=''; });
watch([filter, query], () => { page.value = 0; });
watch(pages, count => { page.value = Math.min(page.value, count - 1); });
async function load() {
  const request = ++requestNumber; loading.value = true; error.value = ''; readError.value = ''; readingCache.value = false;
  try {
    const response = await api.get<Todo[]>('/todos', { params: params.value });
    if (request === requestNumber) {
      if (!Array.isArray(response.data)) throw new Error('未能读取待办，请重试。');
      rows.value = response.data;
      readingCache.value = Boolean(response.headers['x-plan-local-cache']);
      const focus=rows.value.find(item=>item.id===pendingFocus);
      if(focus && !editorOpen.value){
        pendingFocus='';
        if(desk.value && range.value!=='TRASH') pcStatus.value=focus.done?'done':'open';
        openEditor(focus);
      }
    }
  }
  catch (e) { if (request === requestNumber) { readError.value = apiMessage(e); if (!desk.value) error.value = readError.value; } }
  finally { if (request === requestNumber) loading.value = false; }
}
watch(params, () => { page.value = 0; rows.value = []; void load(); }, { immediate: true });
watch(() => [route.query.date,route.query.focus], () => {
  if (route.path !== '/todos') return;
  const before = params.value;
  pendingFocus = typeof route.query.focus === 'string' ? route.query.focus : '';
  date.value = dateLink() || localDate();
  selectedRange.value = undefined;
  if (pendingFocus && params.value === before) void load();
});
async function mutate(action: () => Promise<unknown>, feedback = ''): Promise<boolean> {
  if (busy.value) return false;
  busy.value = true; error.value = ''; message.value = '';
  try { await action(); await load(); message.value = feedback; return true; }
  catch (e) {
    if (e instanceof OfflineQueuedError) { await load(); message.value = '改动已保存在本机，联网后可在同步中心提交。'; return true; }
    error.value = apiMessage(e); return false;
  } finally { busy.value = false; }
}
async function quickAdd() {
  if (!quickTitle.value.trim() || range.value === 'TRASH') return;
  const feedback = desk.value && range.value !== 'INBOX' ? '已记录待办。切换到全部日期可查看。' :
    desk.value && pcStatus.value === 'done' ? '已记录待办。切换到待完成可查看。' : '已记录待办。';
  if (await mutate(() => api.post('/todos', { title: quickTitle.value.trim(), note: '', dueDate: desk.value ? null : date.value }), feedback)) quickTitle.value = '';
}
function openEditor(row?: Todo) {
  if (row?.localState || row?.localOnly) return;
  if (desk.value) error.value = '';
  editing.value = row ?? null;
  Object.assign(draft, row ? { title: row.title, note: row.note, dueDate: row.dueDate ?? '', done: row.done } : { title: '', note: '', dueDate: desk.value ? '' : date.value, done: false });
  editorOpen.value = true;
}
async function save() {
  const row = editing.value;
  if (desk.value && (!draft.title.trim() || (draft.dueDate && !validScheduleDate(draft.dueDate)))) return;
  const payload = { ...draft, dueDate:draft.dueDate || null };
  const response = row ? '已保存待办。' : payload.dueDate ? `已添加待办，安排在 ${payload.dueDate}。` : '已添加待办，未安排日期。';
  if (await mutate(() => row ? api.put(`/todos/${row.id}`, { ...payload, deleted: false, version: row.version }) : api.post('/todos', payload), response)) editorOpen.value = false;
}
async function update(row: Todo, change: Partial<Todo>) {
  if (row.localOnly || row.localState) return false;
  const feedback = change.deleted !== undefined ? (change.deleted ? '已移入待办回收站。' : '已恢复待办。') : (change.done ? '已完成待办。' : '已重新打开待办。');
  return mutate(() => api.put(`/todos/${row.id}`, { title: row.title, note: row.note, dueDate: row.dueDate, done: row.done, deleted: row.deleted, version: row.version, ...change }), feedback);
}
async function toggle(row: Todo, event: Event) {
  const checkbox = event.target as HTMLInputElement;
  const done = checkbox.checked;
  // Revert the native checkbox if neither the server nor the offline queue accepted it.
  const accepted = await update(row, { done });
  if (!accepted) checkbox.checked = row.done;
  if (desk.value && (document.activeElement === document.body || document.activeElement === checkbox)) {
    await nextTick();
    if (accepted || !checkbox.isConnected) pcList.value?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll:true });
    else if (document.activeElement === document.body) checkbox.focus({ preventScroll:true });
  }
}
async function remove(row: Todo) { if (confirm(`将“${row.title}”移入待办回收站？`)) await update(row, { deleted: true }); }
function askTrash(row:Todo) { if(!busy.value){trashConfirmError.value='';trashTarget.value=row;} }
async function confirmTrash() {
  const row=trashTarget.value;
  if(!row||busy.value)return;
  trashConfirmError.value='';
  if(await update(row,{deleted:true})) {
    trashTarget.value=null;
    await nextTick();
    if(document.activeElement===document.body)pcList.value?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({preventScroll:true});
  } else trashConfirmError.value=error.value||'无法移入回收站，请刷新后再试。';
}
</script>
<template><div class="page todos-page" :class="{'pc-todos':desk,'pc-todos--star':desk&&starField,'compact-todos-page':compactWorkspace}">
  <template v-if="desk">
    <header class="pc-todo-head">
      <div><h1>今日待办</h1><p v-if="!compactWorkspace">随手记一件事，日期和备注都可以以后再补。</p></div>
      <button v-if="compactWorkspace && range !== 'TRASH'" class="btn todo-add" type="button" :disabled="busy" @click="openEditor()">添加待办</button>
      <component :is="compactWorkspace ? 'details' : 'nav'" :class="{'todo-tools':compactWorkspace}" aria-label="待办工具">
        <summary v-if="compactWorkspace" class="todo-menu-trigger" aria-label="更多待办工具">更多</summary>
        <div v-if="compactWorkspace" class="todo-menu-items">
          <router-link class="btn" to="/organize">查询更早的待办历史</router-link>
          <router-link class="btn" to="/ai?mode=TODO">使用 AI 构建今日待办</router-link>
        </div>
        <template v-else>
        <router-link class="btn" to="/organize">查询更早的待办历史</router-link>
        <router-link class="btn" to="/ai?mode=TODO">使用 AI 构建今日待办</router-link>
        </template>
      </component>
    </header>
    <section class="pc-todo-workspace" aria-label="记录和筛选待办">
      <form v-if="range !== 'TRASH'" class="pc-todo-quick" :class="{ 'pc-todo-quick--star':starField }" :data-mobile-quick-record="compactWorkspace ? '' : undefined" @submit.prevent="quickAdd">
        <label :class="{ 'starbound-field':starField }"><span :class="{'todo-hidden-label':compactWorkspace}">快速记录</span><input v-model="quickTitle" maxlength="180" :placeholder="compactWorkspace ? '快速记录待办' : '输入待办标题'" :disabled="busy" required/></label>
        <button class="btn primary" :disabled="busy || !quickTitle.trim()">记一件事</button>
        <button v-if="!compactWorkspace" class="btn" type="button" :disabled="busy" @click="openEditor()">添加待办</button>
      </form>
      <component :is="compactWorkspace ? 'details' : 'div'" :class="{'todo-filters':compactWorkspace}">
        <summary v-if="compactWorkspace"><strong>筛选</strong><span>{{ rangeLabel }}<template v-if="query.trim()"> · 有搜索条件</template></span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></summary>
        <div class="pc-todo-controls" :class="{'pc-todo-controls--no-date':range==='INBOX' || range==='TRASH'}">
        <ScheduleSelect v-model="range" label="日期范围" :options="rangeOptions" :disabled="busy" :touch="compactWorkspace" :workspace-theme="usesWebPilotLayout('/todos')"/>
        <ScheduleDatePicker v-if="range === 'DAY' || range === 'RECENT'" v-model="date" label="查看日期" :disabled="busy" :touch="compactWorkspace" :workspace-theme="usesWebPilotLayout('/todos')" required/>
        <label :class="{ 'starbound-field':starField }">搜索<input v-model="query" type="search" placeholder="标题或备注"/></label>
        </div>
        <p v-if="range === 'RECENT'" class="pc-todo-scope">{{period.from}} 至 {{period.to}}</p>
      </component>
    </section>
    <div ref="pcList" class="pc-todo-lists">
      <p v-if="error && !editorOpen" class="error-text" role="alert">{{ error }}</p>
      <p class="pc-todo-update" role="status">{{ message }}</p>
      <p v-if="loading && !rows.length" class="pc-todo-state" role="status">正在读取待办…</p>
      <section v-else-if="readError" class="pc-todo-state" aria-label="读取待办失败">
        <p class="error-text" role="alert">{{readError}}</p>
        <button class="btn" type="button" :disabled="busy" @click="load">重新读取待办</button>
      </section>
      <template v-else>
        <p v-if="readingCache" class="pc-todo-scope" role="status">正在查看本机缓存。</p>
        <section class="pc-todo-group" :aria-label="pcGroup.title">
          <header class="pc-todo-group-head">
            <h2 v-if="range === 'TRASH'">待办回收站 <span>{{pcGroup.count}} 项</span></h2>
            <div v-else class="pc-todo-status-switch" role="group" aria-label="待办分组">
              <button v-for="status in pcGroups" :key="status.id" class="btn" type="button" :aria-pressed="pcGroup.id === status.id" aria-controls="pc-todo-result" @click="pcStatus=status.id === 'done' ? 'done' : 'open'">
                {{status.title}} <span>{{status.count}} 项</span>
              </button>
            </div>
            <nav v-if="!compactWorkspace && pcGroup.pages > 1" :aria-label="`${pcGroup.title}分页`">
              <button class="btn" type="button" :disabled="pcGroup.page === 0 || loading" @click="groupPages[pcGroup.id]=pcGroup.page-1">上一页</button>
              <span role="status">{{pcGroup.page+1}} / {{pcGroup.pages}} 页</span>
              <button class="btn" type="button" :disabled="pcGroup.page+1 >= pcGroup.pages || loading" @click="groupPages[pcGroup.id]=pcGroup.page+1">下一页</button>
            </nav>
          </header>
          <div id="pc-todo-result">
            <article v-for="row in pcGroup.visible" :key="row.id" class="pc-todo-item" :class="{'pc-todo-item--done':row.done,'pc-todo-item--deleted':row.deleted}">
              <input v-if="!row.deleted" type="checkbox" :checked="row.done" :aria-label="`${row.done ? '重新打开' : '完成'} ${row.title}`" :disabled="busy || row.localOnly || !!row.localState" @change="toggle(row,$event)"/>
              <div class="pc-todo-copy">
                <button v-if="compactWorkspace && !row.deleted && !busy && !row.localOnly && !row.localState" type="button" class="todo-row-editor" :aria-label="`编辑 ${row.title}`" @click="openEditor(row)">
                  <strong>{{row.title}}</strong><small>{{row.dueDate ?? '未安排日期'}}</small>
                </button>
                <template v-else><h3>{{row.title}}</h3><small>{{row.dueDate ?? '未安排日期'}}</small></template><LocalBadge :state="row.localState"/>
                <details v-if="row.note && (!compactWorkspace || row.deleted || row.localOnly || row.localState)"><summary>备注</summary><p>{{row.note}}</p></details>
              </div>
              <component v-if="!compactWorkspace || row.deleted || (!row.localOnly && !row.localState)" :is="compactWorkspace && !row.deleted ? 'details' : 'div'" class="pc-todo-actions" :class="{'todo-item-menu':compactWorkspace && !row.deleted}" :name="compactWorkspace && !row.deleted ? 'todo-item-options' : undefined">
                <summary v-if="compactWorkspace && !row.deleted" class="todo-menu-trigger" :aria-label="`操作 ${row.title}`">
                  <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="4" cy="10" r="1.5"/><circle cx="10" cy="10" r="1.5"/><circle cx="16" cy="10" r="1.5"/></svg>
                </summary>
                <template v-if="!row.deleted">
                  <button v-if="!compactWorkspace" class="btn" type="button" :disabled="busy || row.localOnly || !!row.localState" @click="openEditor(row)">编辑</button>
                  <router-link v-if="row.dueDate && !row.done && !row.localOnly && !row.localState" class="btn" :to="{path:'/ai',query:{mode:'TODO',target:row.id}}">AI 调整</router-link>
                  <button class="btn danger" type="button" :disabled="busy || row.localOnly || !!row.localState" @click="askTrash(row)">移入回收站</button>
                </template>
                <button v-else class="btn" type="button" :disabled="busy || !!row.localState" @click="update(row,{deleted:false})">恢复待办</button>
              </component>
            </article>
            <p v-if="!pcGroup.count" class="pc-todo-empty">{{query.trim() ? '没有匹配的待办。' : pcGroup.id === 'trash' ? '回收站为空。' : pcGroup.id === 'done' ? '还没有已完成的待办。' : '没有待完成的待办。'}}</p>
          </div>
          <nav v-if="compactWorkspace && pcGroup.pages > 1" class="todo-page-footer" :aria-label="`${pcGroup.title}分页`">
            <button class="btn" type="button" :disabled="pcGroup.page === 0 || loading" @click="groupPages[pcGroup.id]=pcGroup.page-1">上一页</button>
            <span role="status">{{pcGroup.page+1}} / {{pcGroup.pages}} 页</span>
            <button class="btn" type="button" :disabled="pcGroup.page+1 >= pcGroup.pages || loading" @click="groupPages[pcGroup.id]=pcGroup.page+1">下一页</button>
          </nav>
        </section>
      </template>
    </div>
  </template>
  <template v-else>
  <router-link class="btn" to="/organize">查询更早的待办历史</router-link>
  <router-link class="btn" to="/ai?mode=TODO">使用 AI 构建今日待办</router-link>
  <header class="page-head"><div><h1>今日待办</h1><p>临时想到的事，记下来就可以开始。不需要创建计划或路线。</p></div><button class="btn primary" :disabled="busy || range === 'TRASH'" @click="openEditor()">添加待办</button></header>
  <section class="section">
    <div class="todo-controls"><label>查看日期<input v-model="date" type="date" required/></label><label>日期范围<select v-model="range" aria-label="日期范围"><option v-if="range === 'INBOX'" value="INBOX">全部日期</option><option value="DAY">当天</option><option value="RECENT">截至此日的近 31 天</option><option value="TRASH">近 31 天回收站</option></select></label><label>状态<select v-model="filter" aria-label="状态"><option value="OPEN">未完成</option><option value="DONE">已完成</option><option value="ALL">全部</option></select></label><label>搜索<input v-model="query" type="search" placeholder="标题或备注"/></label></div>
    <form v-if="range !== 'TRASH'" class="todo-quick" @submit.prevent="quickAdd"><label class="todo-quick-title">快速记录<input v-model="quickTitle" maxlength="180" placeholder="今天需要做什么？" required/></label><button class="btn primary" :disabled="busy || !quickTitle.trim()">记一件事</button></form>
    <p v-if="error" class="error-text" role="alert">{{ error }}</p><p v-if="loading" class="loading">正在读取待办…</p>
    <p class="helper-text">{{ rows.filter(row => row.done).length }} / {{ rows.length }} 项完成 · 每页 10 项。离线操作保存在当前设备，联网后到同步中心提交。</p>
    <article v-for="row in visible" :key="row.id" class="todo-row" :class="{ 'todo-row--done': row.done }">
      <input v-if="!row.deleted" type="checkbox" :checked="row.done" :aria-label="`完成 ${row.title}`" :disabled="busy || row.localOnly || !!row.localState" @change="toggle(row, $event)"/>
      <div class="todo-copy"><h2>{{ row.title }}</h2><p v-if="row.note">{{ row.note }}</p><small>{{ row.dueDate ?? '未安排日期' }} · {{ row.done ? '已完成' : '未完成' }}</small><LocalBadge :state="row.localState"/></div>
      <div class="button-row"><template v-if="!row.deleted"><button class="btn" :disabled="busy || row.localOnly || !!row.localState" @click="openEditor(row)">编辑</button><router-link v-if="row.dueDate && !row.done && !row.localOnly && !row.localState" class="btn" :to="{ path: '/ai', query: { mode: 'TODO', target: row.id } }">AI 调整</router-link><button class="btn danger" :disabled="busy || row.localOnly || !!row.localState" @click="remove(row)">删除</button></template><button v-else class="btn" :disabled="busy || !!row.localState" @click="update(row, { deleted: false })">恢复待办</button></div>
    </article>
    <p v-if="!loading && !filtered.length && !error" class="empty">{{ range === 'TRASH' ? '此日期范围没有已删除的待办。' : '没有匹配的待办。可以随手记一件事，或切换状态与日期查看。' }}</p>
    <div v-if="filtered.length" class="pagination-bar" aria-label="待办分页"><span><template v-if="pages>1">{{ page + 1 }} / {{ pages }} 页 · </template>{{ filtered.length }} 项</span><div v-if="pages>1" class="button-row"><button class="btn" :disabled="page === 0" @click="page--">上一页</button><button class="btn" :disabled="page + 1 >= pages" @click="page++">下一页</button></div></div>
  </section>
  </template>
  <AppSheet :class="{'compact-todo-sheet':compactWorkspace}" :fit-web-viewport="usesWebWorkspaceLayout() || compactWorkspace" :open="editorOpen" :title="editing ? '编辑待办' : '添加待办'" title-id="todo-editor-title" :busy="busy" :initial-focus="compactWorkspace ? '#todo-editor-title' : desk ? '[data-todo-title]' : undefined" @close="editorOpen = false">
    <form id="todo-editor-form" class="sheet-form" :class="{'pc-todo-editor':desk,'pc-todo-editor--star':starField}" @submit.prevent="save">
      <p v-if="error" class="error-text" role="alert">{{ error }}</p>
      <label>待办标题<input v-model="draft.title" data-todo-title :disabled="desk && busy" required maxlength="180"/></label>
      <div v-if="desk" class="pc-todo-date-editor">
        <ScheduleDatePicker v-model="draft.dueDate" label="安排日期（选填）" :disabled="busy" :touch="compactWorkspace" :workspace-theme="usesWebPilotLayout('/todos')"/>
        <button v-if="draft.dueDate" type="button" class="btn" :disabled="busy" @click="draft.dueDate=''">清除日期</button>
        <p v-if="editing && !draft.dueDate && !editing.done" class="helper-text">待办无需日期；如要使用 AI 调整，请先安排日期。</p>
      </div>
      <label v-else>安排日期<input v-model="draft.dueDate" type="date" :required="!editing || editing.dueDate !== null"/></label>
      <PlanGrowText v-if="desk" v-model="draft.note" label="备注" :maxlength="2000" :disabled="busy" :touch="compactWorkspace" :workspace-theme="usesWebPilotLayout('/todos')"/>
      <label v-else>备注<textarea v-model="draft.note" maxlength="2000" rows="4"/></label>
      <label v-if="editing" class="check"><input v-model="draft.done" type="checkbox" :disabled="desk && busy"/>已完成</label>
      <div v-if="!compactWorkspace" class="button-row sheet-actions">
        <button type="button" class="btn" :disabled="busy" @click="editorOpen = false">取消</button>
        <button class="btn primary" :disabled="saveDisabled">{{ busy ? '保存中…' : '保存待办' }}</button>
      </div>
    </form>
    <template v-if="compactWorkspace" #footer>
      <div class="button-row compact-todo-editor-actions">
        <button type="button" class="btn" :disabled="busy" @click="editorOpen = false">取消</button>
        <button type="submit" form="todo-editor-form" class="btn primary" :disabled="saveDisabled">{{ busy ? '保存中…' : '保存待办' }}</button>
      </div>
    </template>
  </AppSheet>
  <PlanConfirm v-if="desk" :open="!!trashTarget" title="移入待办回收站？" :message="`「${trashTarget?.title??''}」可从待办回收站恢复。`" action="移入回收站" :busy="busy" :error="trashConfirmError" @close="trashTarget=null" @confirm="confirmTrash"/>
</div></template>
<style scoped>
.todos-page .section{padding:20px}.todo-controls{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}.todo-controls label,.todo-quick-title{display:grid;gap:8px;font-size:14px;color:#667085}.todo-quick{display:flex;align-items:end;gap:16px;border-bottom:1px solid #ddd;padding:24px 0}.todo-quick-title{flex:1}.todo-row{display:flex;align-items:center;gap:20px;border-bottom:1px solid #ddd;padding:24px 0}.todo-row>input{width:24px;height:24px;min-height:24px;flex-shrink:0;accent-color:#002fa7}.todo-copy{min-width:0;flex:1}.todo-copy h2{font-size:19px;overflow-wrap:anywhere;margin:0 0 8px}.todo-copy p{white-space:pre-wrap;overflow-wrap:anywhere}.todo-row--done h2{text-decoration:line-through;color:#666}.todo-copy small{color:#666}.todo-copy .local-badge{margin-left:12px}
@media(max-width:700px){.todo-controls{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.todo-controls>label{min-width:0}.todo-controls>label:first-child,.todo-controls>label:last-child{grid-column:1/-1}.todo-controls input,.todo-controls select{min-width:0;width:100%;max-width:100%}.todo-controls input[type=date]{min-height:48px;font-variant-numeric:tabular-nums}.todo-quick{gap:10px}.todo-row{display:grid;grid-template-columns:24px minmax(0,1fr);gap:14px}.todo-row>input{align-self:start;margin-top:3px}.todo-copy{grid-column:2}.todo-row>.button-row{grid-column:2;flex-wrap:wrap}.todo-copy h2{font-size:17px}}
</style>
<style scoped>
.pc-todo-head,.pc-todo-workspace,.pc-todo-group,.pc-todo-state{background:var(--paper);border:1px solid var(--line);border-radius:8px}
.pc-todo-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:7px 12px;padding:8px 12px;margin-bottom:8px}
.pc-todo-head h1{margin:0;font-size:1.26rem}
.pc-todo-head p{margin:3px 0;color:var(--muted);font-size:.86rem}
.pc-todo-head nav,.pc-todo-actions,.pc-todo-group-head nav{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.pc-todos .btn{display:inline-flex;align-items:center;justify-content:center;text-decoration:none;min-height:34px;padding:5px 9px;text-align:center}
.pc-todo-workspace{padding:9px 12px}
.pc-todo-quick,.pc-todo-controls{display:grid;gap:5px 8px;align-items:end}
.pc-todo-quick{grid-template-columns:minmax(0,1fr) auto auto;padding-bottom:7px;margin-bottom:7px;border-bottom:1px solid var(--line)}
.pc-todo-controls{grid-template-columns:minmax(8rem,.75fr) minmax(9rem,.85fr) minmax(0,1.4fr)}
.pc-todo-controls--no-date{grid-template-columns:minmax(9rem,.75fr) minmax(0,2.25fr)}
.pc-todo-workspace label{display:grid;gap:4px;min-width:0;font-size:.83rem}
.pc-todo-workspace input,.pc-todo-workspace :deep(.calendar-trigger),.pc-todo-workspace :deep(.select-trigger){min-width:0;width:100%;height:36px;min-height:36px;padding:5px 8px}
.pc-todo-workspace .btn{min-height:36px;white-space:nowrap}
.pc-todo-quick.pc-todo-quick--star>.btn{min-height:44px}
.pc-todo-scope{font-size:.78rem;color:var(--muted);margin:7px 0 0;font-variant-numeric:tabular-nums}
.pc-todo-lists{display:grid;gap:9px;margin-top:10px}
.pc-todo-update{margin:0;color:var(--blue);font-size:.85rem}
.pc-todo-update:empty{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.pc-todo-state,.pc-todo-empty{margin:0;padding:10px 13px}
.pc-todo-empty{color:var(--muted);font-size:.86rem}
.pc-todo-group-head{display:flex;justify-content:space-between;align-items:center;gap:5px 10px;flex-wrap:wrap;padding:7px 12px;border-bottom:1px solid var(--line)}
.pc-todo-group-head h2{font-size:1rem;margin:0}
.pc-todo-group-head span{font-size:.8rem;color:var(--muted);font-weight:500;font-variant-numeric:tabular-nums}
.pc-todo-status-switch{display:flex;gap:5px;max-width:100%}
.pc-todo-status-switch .btn{gap:5px;white-space:nowrap}
.pc-todo-status-switch [aria-pressed=true]{border-color:var(--blue);background:var(--blue-soft);color:var(--blue)}
.pc-todo-status-switch [aria-pressed=true] span{color:inherit}
.pc-todo-item{display:grid;grid-template-columns:1.4rem minmax(0,1fr) auto;align-items:start;gap:5px 9px;padding:8px 12px}
.pc-todo-item+.pc-todo-item{border-top:1px solid var(--line)}
.pc-todo-item--deleted{grid-template-columns:minmax(0,1fr) auto}
.pc-todo-item>input{width:19px;height:19px;min-height:19px;margin:4px 0 0;accent-color:var(--blue)}
.pc-todo-copy{min-width:0;overflow-wrap:anywhere}
.pc-todo-copy h3{margin:0;font-size:.96rem}
.pc-todo-item--done h3{color:var(--muted)}
.pc-todo-copy small{color:var(--muted);font-variant-numeric:tabular-nums;margin-inline-end:8px}
.pc-todo-copy details{font-size:.83rem;margin-top:4px}
.pc-todo-copy summary{color:var(--blue);cursor:pointer}
.pc-todo-copy details p{white-space:pre-wrap;margin:4px 0 0}
.pc-todo-actions .danger{margin-inline-start:5px;color:var(--danger)}
.pc-todo-editor{display:grid;gap:10px}
.pc-todo-date-editor{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 9px;align-items:end}
.pc-todo-date-editor p{grid-column:1/-1;margin:0}
.pc-todo-editor--star .pc-todo-date-editor>.btn{min-height:42px}
.pc-todo-editor .sheet-actions{justify-content:flex-end}
.compact-todos-page .btn,.compact-todos-page .pc-todo-workspace :deep(.calendar-trigger),.compact-todos-page .pc-todo-workspace :deep(.select-trigger),.compact-todos-page .pc-todo-workspace input{min-height:44px}
.compact-todo-editor-actions{justify-content:flex-end;padding:8px 16px max(10px,env(safe-area-inset-bottom))}
.compact-todos-page .pc-todo-item>input{width:24px;height:36px;min-height:36px;margin:0}
.compact-todos-page .pc-todo-copy summary{min-height:32px;width:fit-content;padding-block:6px}
@media(max-width:420px){
  .compact-todos-page :is(.pc-todo-controls,.pc-todo-controls--no-date){grid-template-columns:minmax(0,1fr)}
}
@media(max-width:680px){
  .pc-todo-controls{grid-template-columns:repeat(2,minmax(0,1fr))}
  .pc-todo-controls>label{grid-column:1/-1}
  .pc-todo-controls--no-date>label{grid-column:auto}
  .pc-todo-item{grid-template-columns:1.4rem minmax(0,1fr)}
  .pc-todo-item--deleted{grid-template-columns:minmax(0,1fr)}
  .pc-todo-item:not(.pc-todo-item--deleted) .pc-todo-actions{grid-column:2}
}
@media(max-width:420px){
  .pc-todo-quick{grid-template-columns:repeat(2,minmax(0,1fr))}
  .pc-todo-quick label{grid-column:1/-1}
}
@media(max-width:330px){
  .pc-todo-controls{grid-template-columns:minmax(0,1fr)}
}
.pc-todos--star{
  --todo-star-band:#f5edf8;
  --todo-star-border:#d6c6e4;
  --todo-star-ink:#513280;
  --todo-star-accent:#533487;
}
.pc-todos--star .pc-todo-head{
  padding:12px 14px;border-color:var(--todo-star-border);border-inline-start:3px solid #bc465b;
  border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--todo-star-band));
}
.pc-todos--star .pc-todo-head h1{color:var(--todo-star-ink)}
.pc-todos--star :is(.pc-todo-workspace,.pc-todo-group,.pc-todo-state){border-color:var(--todo-star-border);border-radius:10px}
.pc-todos--star .pc-todo-quick{
  margin:-9px -12px 8px;padding:9px 12px;border-color:var(--todo-star-border);
  border-start-start-radius:inherit;border-start-end-radius:inherit;background:var(--todo-star-band);
}
.pc-todos--star .pc-todo-group-head{
  border-color:var(--todo-star-border);border-start-start-radius:inherit;border-start-end-radius:inherit;background:var(--todo-star-band);
}
.pc-todos--star .pc-todo-group-head h2{color:var(--todo-star-ink)}
.pc-todos--star .pc-todo-status-switch{flex-wrap:wrap}
.pc-todos--star .btn:not(.primary,.danger):not(:disabled){color:var(--todo-star-ink);border-color:var(--todo-star-border)}
.pc-todos--star .btn:not(.primary,.danger):hover:not(:disabled){background:#eee3f7;border-color:var(--todo-star-ink)}
.pc-todos--star .pc-todo-status-switch .btn[aria-pressed=true]{
  border-color:var(--todo-star-accent);background:var(--todo-star-accent);color:#fff;
}
.pc-todos--star .pc-todo-status-switch .btn[aria-pressed=true]:hover{background:#43276f;border-color:#43276f}
.pc-todos--star .pc-todo-quick .btn.primary:not(:disabled){background:var(--todo-star-accent);border-color:var(--todo-star-accent);color:#fff}
.pc-todos--star .pc-todo-quick .btn.primary:hover:not(:disabled){background:#43276f;border-color:#43276f}
.pc-todos--star .pc-todo-item+.pc-todo-item{border-color:var(--todo-star-border)}
.pc-todos--star .pc-todo-item:focus-within{background:var(--todo-star-band)}
.pc-todos--star :is(a.btn,button.btn,summary,.pc-todo-item>input):focus-visible{outline:2px solid #2557bd;outline-offset:2px}
.compact-todos-page .pc-todo-head { display:grid; grid-template-columns:minmax(0,1fr) auto auto; gap:5px; padding:4px 8px; margin-bottom:6px; }
.compact-todos-page .pc-todo-head h1 { font-size:1.25rem; }
.compact-todos-page .todo-add { font-size:.8rem; padding-inline:6px; }
.todo-tools { position:relative; }
.todo-menu-trigger { display:grid; place-items:center; min-width:44px; min-height:44px; list-style:none; color:var(--blue); cursor:pointer; font-size:.8rem; font-weight:650; }
.todo-menu-trigger::-webkit-details-marker,.todo-filters summary::-webkit-details-marker { display:none; }
.todo-menu-trigger svg { width:20px; height:20px; fill:currentColor; }
.todo-menu-items { position:absolute; z-index:17; inset-block-start:100%; inset-inline-end:0; min-width:190px; display:grid; gap:4px; padding:6px; border:1px solid var(--line-strong); border-radius:8px; background:var(--paper); box-shadow:0 4px 18px #21103522; }
.todo-menu-items .btn { justify-content:flex-start; }
.compact-todos-page .pc-todo-workspace { padding:0 8px; }
.compact-todos-page .pc-todo-quick { grid-template-columns:minmax(0,1fr) auto; gap:6px; padding:6px 0; margin:0; border:0; background:transparent; }
.compact-todos-page .pc-todo-quick label { grid-column:auto; }
.todo-hidden-label { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
.todo-filters { border-top:1px solid var(--line); }
.todo-filters:first-child { border-top:0; }
.todo-filters summary { min-height:44px; display:flex; align-items:center; gap:8px; cursor:pointer; list-style:none; font-size:.8rem; color:var(--muted); }
.todo-filters summary strong { flex:none; color:var(--blue); }
.todo-filters summary span { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.todo-filters summary svg { width:16px; flex:none; margin-inline-start:auto; fill:none; stroke:var(--blue); stroke-width:1.5; }
.todo-filters[open] summary svg { transform:rotate(180deg); }
.todo-filters[open] { padding-bottom:8px; }
.compact-todos-page .pc-todo-lists { margin-top:6px; gap:4px; }
.compact-todos-page .pc-todo-group-head { padding:4px 8px; }
.compact-todos-page .pc-todo-item:not(.pc-todo-item--deleted) { grid-template-columns:28px minmax(0,1fr) minmax(44px,auto); gap:5px; align-items:center; padding:4px 8px; }
.compact-todos-page .pc-todo-item:not(.pc-todo-item--deleted) .pc-todo-actions { grid-column:3; }
.compact-todos-page .pc-todo-item>input { justify-self:center; }
.todo-row-editor { display:grid; justify-items:start; width:100%; min-height:44px; padding:3px 0; border:0; background:transparent; color:var(--ink); text-align:start; overflow-wrap:anywhere; cursor:pointer; }
.todo-row-editor strong { max-width:100%; font-size:.94rem; }
.pc-todo-item--done .todo-row-editor strong { color:var(--muted); }
.todo-item-menu { display:block; position:relative; text-align:end; }
.todo-item-menu[open] .btn { display:flex; margin:2px 0; }
.todo-page-footer { display:flex; align-items:center; justify-content:center; flex-wrap:wrap; gap:6px; padding:6px; border-top:1px solid var(--line); color:var(--muted); font-size:.8rem; }
</style>
