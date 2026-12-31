<script setup lang="ts">
import { computed, nextTick, reactive, ref } from 'vue';
import type { AiDraft, AiAdjustment, AiPlanOverview } from '@/aiPlanning';
import RestDaysPicker from './RestDaysPicker.vue';
import ScheduleDatePicker from './ScheduleDatePicker.vue';
import ScheduleSelect from './ScheduleSelect.vue';
import PlanGrowText from './PlanGrowText.vue';
const props = defineProps<{ draft: AiDraft; disabled: boolean; adjustment?: AiAdjustment | null; desktopSimple?:boolean; planOverview?:AiPlanOverview|null }>();
const emit = defineEmits<{ change: [] }>();
const pages = reactive<Record<string,number>>({});
type Item = AiDraft['items'][number];
type Group = {id:string;title:string;items:Item[];start?:string;stage?:string;focus?:string;outcome?:string;phase?:number};
const active = ref<{ group: Group; itemIds: string[] } | 'settings' | null>(null);
const returnEntry = ref<string>();
const navigation = ref<HTMLElement>(), detailHeading = ref<HTMLElement>(), overviewHeading = ref<HTMLElement>();
const overviewPage = ref(0);
const groupPageSize = 6;
function weekStart(value: string | null): string {
  if (!value) return '';
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.valueOf())) return '';
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay()+6)%7);
  return date.toISOString().slice(0,10);
}
const routeGroups = computed<Group[]>(() => [
  ...props.draft.stages.map(stage=>({id:`stage-${stage.localId}`,stage:stage.localId,title:stage.title||'未命名阶段',items:props.draft.items.filter(i=>i.stageId===stage.localId)})),
  {id:'unassigned',title:'未分组',items:props.draft.items.filter(i=>!i.stageId)},
].filter(group=>group.items.length || props.desktopSimple && (group.id!=='unassigned'||!props.draft.stages.length)));
const calendarGroups = computed<Group[]>(() => {
  if (props.draft.mode==='ROUTE') return routeGroups.value;
  const weeks=new Map<string,Item[]>();
  for (const item of props.draft.items) {
    const week=weekStart(item.dueDate);
    const bucket=weeks.get(week)??[];
    if(!weeks.has(week)) weeks.set(week,bucket);
    bucket.push(item);
  }
  if(!weeks.size) return [{id:'no-items',title:'规划事项',items:[],start:props.draft.startDate??undefined}];
  return [...weeks].sort(([left],[right]) => (right ? Number(!left) : -Number(!!left)) || left.localeCompare(right)).map(([week,items])=>{
    const dates=items.flatMap(item=>item.dueDate?[item.dueDate]:[]).sort();
    const start=dates[0], end=dates.at(-1);
    const title=week && start && end ? (start===end ? start : `${start} 至 ${end}`) : '待核对日期';
    return {id:`week-${week}`,title,items,start};
  });
});
const contentGroups = computed<Group[]>(() => {
  if (props.draft.mode!=='PLAN' || !props.planOverview?.phases.length) return [];
  const assigned = new Set<string>();
  const result:Group[] = [];
  for (const [index,phase] of props.planOverview.phases.entries()) {
    const ids = new Set(phase.itemIds);
    const items = props.draft.items.filter(item=>ids.has(item.localId));
    if (!items.length) continue;
    for (const item of items) assigned.add(item.localId);
    result.push({id:`learning-phase-${index}`,phase:index+1,title:phase.title,focus:phase.focus,outcome:phase.outcome,items,start:dateRange(items).start});
  }
  if (!result.length) return [];
  const added = props.draft.items.filter(item=>!assigned.has(item.localId));
  if (added.length) result.push({id:'other-learning-items',title:'补充事项',items:added,start:dateRange(added).start});
  return result;
});
const overviewGroups = computed(() => contentGroups.value.length ? contentGroups.value : calendarGroups.value);
const learningOverview = computed(() => props.draft.mode==='PLAN');
const overviewPageCount=computed(()=>Math.max(1,Math.ceil(overviewGroups.value.length/groupPageSize)));
const shownOverviewPage=computed(()=>Math.min(overviewPage.value,overviewPageCount.value-1));
const shownGroups=computed(()=>overviewGroups.value.slice(shownOverviewPage.value*groupPageSize,(shownOverviewPage.value+1)*groupPageSize));
const groups=computed<Group[]>(()=>{
  if(!props.desktopSimple) return props.draft.mode==='ROUTE'?routeGroups.value:[{id:'all',title:'规划事项',items:props.draft.items}];
  const detail=active.value;
  if(!detail || detail==='settings') return [];
  return [{...detail.group,items:props.draft.items.filter(item=>detail.itemIds.includes(item.localId))}];
});
function minuteSum(items:Item[]) { return items.reduce((sum,item)=>sum+(Number.isFinite(item.plannedMinutes)?Math.max(0,item.plannedMinutes):0),0); }
function dateRange(items:Item[]) {
  const dates=items.flatMap(item=>item.dueDate?[item.dueDate]:[]).sort();
  const start=dates[0], end=dates.at(-1);
  return {start,label:start&&end ? (start===end?start:`${start} 至 ${end}`) : ''};
}
function examples(items:Item[]) {
  const byDay = new Map<string,string>();
  const unique = new Set<string>();
  for (const item of items) {
    const title=item.title.trim();
    if (!title || unique.has(title)) continue;
    unique.add(title);
    if(item.dueDate && !byDay.has(item.dueDate)) byDay.set(item.dueDate,title);
  }
  return [...new Set([...byDay.values(),...unique])].slice(0,3);
}
function groupHeading(group:Group) {
  return contentGroups.value.length ? group.title : examples(group.items)[0] ?? group.title;
}
function groupExamples(group:Group) {
  const preview=examples(group.items);
  return contentGroups.value.length?preview:preview.slice(1);
}
const totalMinutes = computed(()=>minuteSum(props.draft.items));
const scheduledDays = computed(()=>new Set(props.draft.items.flatMap(item=>item.dueDate?[item.dueDate]:[])).size);
const settingsVisible=computed(()=>!props.desktopSimple||active.value==='settings');
function enter(detail:Group|'settings',event:MouseEvent) {
  returnEntry.value=(event.currentTarget as HTMLButtonElement).dataset.draftEntry;
  active.value=detail==='settings'?detail:{group:detail,itemIds:detail.items.map(item=>item.localId)};
  void nextTick(()=>detailHeading.value?.focus());
}
function returnToOverview() {
  active.value=null;
  void nextTick(()=>{
    const entries=navigation.value?.querySelectorAll<HTMLButtonElement>('[data-draft-entry]')??[];
    const matching=[...entries].find(button=>button.dataset.draftEntry===returnEntry.value);
    (matching??overviewHeading.value)?.focus();
  });
}
const stages=computed(()=>[{value:'',label:'不分阶段'},...props.draft.stages.map(stage=>({value:stage.localId,label:stage.title||'未命名阶段'}))]);
const locked=(id:string)=>props.disabled||!!props.adjustment?.protectedItems.includes(id);
function groupPage(id:string,count:number){return Math.min(pages[id]??0,Math.max(0,Math.ceil(count/10)-1));}
function change() { emit('change'); }
function add() {
  const localId=crypto.randomUUID();
  const detail=active.value && active.value!=='settings' ? active.value : null;
  props.draft.items.push({ localId, title:'', note:'', dueDate:props.draft.mode==='ROUTE'?null:detail?.group.start??props.draft.startDate??new Date().toLocaleDateString('sv-SE'), plannedMinutes:props.draft.mode==='TODO'?0:30, stageId:detail?.group.stage??null, prerequisites:[] });
  if (detail) {
    detail.itemIds.push(localId);
    pages[detail.group.id]=Math.floor((groups.value[0].items.length-1)/10);
  } else {
    pages[props.draft.mode==='ROUTE'?'unassigned':'all']=Math.floor((props.draft.items.filter(i=>props.draft.mode!=='ROUTE'||!i.stageId).length-1)/10);
  }
  change();
}
function remove(id: string) { props.draft.items = props.draft.items.filter(i => i.localId !== id); for (const item of props.draft.items) item.prerequisites = item.prerequisites.filter(p => p !== id); change(); }
</script>
<template>
  <section v-if="desktopSimple" ref="navigation" class="ai-draft-navigation">
    <template v-if="!active">
      <header><h3 ref="overviewHeading" tabindex="-1">规划概览</h3><button class="btn" type="button" data-draft-entry="settings" @click="enter('settings',$event)">查看规划信息</button></header>
      <p class="ai-draft-name">{{ draft.title || '未命名规划' }}</p>
      <section v-if="learningOverview && contentGroups.length" class="ai-learning-approach">
        <h4>为什么这样安排</h4>
        <p>{{ planOverview?.approach }}</p>
      </section>
      <h4 v-if="learningOverview">{{ contentGroups.length ? '阶段与预期成果' : '学习内容一览' }}</h4>
      <p v-if="learningOverview && !contentGroups.length" class="helper-text">从现有事项提取每组重点。可以进入明细查看完整安排。</p>
      <ul v-if="learningOverview" class="ai-learning-phases">
        <li v-for="group in shownGroups" :key="group.id" class="ai-learning-phase">
          <header>
            <div><span v-if="group.phase" class="ai-phase-position">阶段 {{ group.phase }}</span><h5>{{ groupHeading(group) }}</h5></div>
            <button class="btn" type="button" :data-draft-entry="group.id" :aria-label="`查看明细 · ${group.title}`" @click="enter(group,$event)">查看明细</button>
          </header>
          <dl v-if="group.focus || group.outcome" class="ai-phase-description">
            <div v-if="group.focus"><dt>这阶段做什么</dt><dd>{{ group.focus }}</dd></div>
            <div v-if="group.outcome"><dt>完成后能检验什么</dt><dd>{{ group.outcome }}</dd></div>
          </dl>
          <div v-if="groupExamples(group).length" class="ai-phase-examples">
            <span>{{ group.phase ? '代表事项' : '同组事项' }}</span>
            <ul><li v-for="title in groupExamples(group)" :key="title">{{ title }}</li></ul>
          </div>
          <p class="helper-text">{{ [dateRange(group.items).label, `${group.items.length} 项`, `${minuteSum(group.items)} 分钟`].filter(Boolean).join(' · ') }}</p>
        </li>
      </ul>
      <ul v-else-if="shownGroups.length" class="ai-draft-overview-groups">
        <li v-for="group in shownGroups" :key="group.id">
          <div><strong>{{group.title}}</strong><span class="helper-text">{{group.items.length}} 项<span v-if="draft.mode!=='TODO'"> · {{minuteSum(group.items)}} 分钟</span></span></div>
          <button class="btn" type="button" :data-draft-entry="group.id" :aria-label="`查看明细 · ${group.title}`" @click="enter(group,$event)">查看明细</button>
        </li>
      </ul>
      <div v-if="overviewPageCount>1" class="button-row">
        <button class="btn" type="button" :disabled="shownOverviewPage===0" @click="overviewPage=shownOverviewPage-1">上一页分组</button>
        <span>{{ shownOverviewPage+1 }} / {{ overviewPageCount }}</span>
        <button class="btn" type="button" :disabled="shownOverviewPage+1===overviewPageCount" @click="overviewPage=shownOverviewPage+1">下一页分组</button>
      </div>
      <h4 v-if="learningOverview">排期与投入</h4>
      <dl class="ai-draft-metrics">
        <div v-if="draft.mode==='PLAN'"><dt>计划周期</dt><dd>{{ draft.startDate }} 至 {{ draft.endDate }}</dd></div>
        <div v-if="draft.mode!=='ROUTE'"><dt>已安排日期</dt><dd>{{ scheduledDays }} 天</dd></div>
        <div v-else><dt>阶段</dt><dd>{{ draft.stages.length }} 个</dd></div>
        <div><dt>事项</dt><dd>{{ draft.items.length }} 项</dd></div>
        <div v-if="draft.mode!=='TODO'"><dt>预计投入</dt><dd>{{ totalMinutes }} 分钟</dd></div>
      </dl>
    </template>
    <template v-else>
      <header><h3 ref="detailHeading" tabindex="-1">{{ active==='settings'?'规划信息':active.group.title }}</h3><button class="btn" type="button" @click="returnToOverview">返回规划概览</button></header>
      <dl v-if="active!=='settings' && active.group.focus" class="ai-phase-description">
        <div><dt>这阶段做什么</dt><dd>{{ active.group.focus }}</dd></div>
        <div><dt>完成后能检验什么</dt><dd>{{ active.group.outcome }}</dd></div>
      </dl>
    </template>
  </section>
  <fieldset v-if="!desktopSimple || active" class="ai-draft-fields" :disabled="disabled" @input="change" @change="change">
    <template v-if="settingsVisible">
    <label>规划名称<input v-model="draft.title" maxlength="120" :disabled="!!adjustment && draft.mode === 'TODO'" required /></label>
    <template v-if="draft.mode === 'PLAN'">
      <div v-if="desktopSimple" class="ai-dates"><ScheduleDatePicker :model-value="draft.startDate??''" label="开始日期" :max="draft.endDate??undefined" :disabled="disabled||!!adjustment" required @update:model-value="value=>{draft.startDate=value;change()}"/><ScheduleDatePicker :model-value="draft.endDate??''" label="结束日期" :min="adjustment?.original.endDate ?? draft.startDate ?? undefined" :disabled="disabled" required @update:model-value="value=>{draft.endDate=value;change()}"/></div>
      <div v-else class="ai-dates"><label>开始日期<input v-model="draft.startDate" type="date" :disabled="!!adjustment" required /></label><label>结束日期<input v-model="draft.endDate" type="date" :min="adjustment?.original.endDate ?? undefined" required /></label></div>
      <p v-if="adjustment" class="helper-text">保留原起点，结束日期可以延长，不缩短历史范围。</p>
      <RestDaysPicker v-model="draft.restDays" :wide="desktopSimple" :disabled="disabled" @update:model-value="change" />
    </template>
    <component :is="desktopSimple?'section':'details'" v-if="draft.mode === 'ROUTE' && draft.stages.length" class="ai-route-stages"><h3 v-if="desktopSimple">路线阶段（{{ draft.stages.length }}）</h3><summary v-else>路线阶段（{{ draft.stages.length }}）</summary><label v-for="stage in draft.stages" :key="stage.localId">阶段名称<input v-model="stage.title" maxlength="120" required /></label></component>
    <p v-if="draft.mode==='ROUTE' && !desktopSimple" class="helper-text" aria-label="草稿路线参考投入">全路线参考投入 {{totalMinutes}} 分钟；阶段合计使用全部步骤，不受分页影响。不是截止日期或完成保证。</p>
    </template>
    <component :is="desktopSimple?'section':'details'" v-for="group in groups" :key="group.id" class="ai-draft-group" :open="desktopSimple?undefined:true">
      <component :is="desktopSimple?'h3':'summary'">{{group.title}} · {{group.items.length}} 项<span v-if="draft.mode==='ROUTE'"> · 参考 {{group.items.reduce((sum,i)=>sum+(Number(i.plannedMinutes)||0),0)}} 分钟</span></component>
      <article v-for="item in group.items.slice(groupPage(group.id,group.items.length)*10,groupPage(group.id,group.items.length)*10+10)" :key="item.localId" class="ai-draft-item">
        <header><strong>步骤 {{draft.items.findIndex(i=>i.localId===item.localId)+1}}</strong><span v-if="adjustment?.original.items.some(i => i.localId === item.localId)" class="helper-text">{{ adjustment.protectedItems.includes(item.localId) ? '执行历史保护' : '原事项保留' }}</span><button v-else :class="desktopSimple?'btn danger':'text-btn danger-text'" type="button" @click="remove(item.localId)">移除</button></header>
        <fieldset class="ai-draft-fields" :disabled="locked(item.localId)">
          <label>任务标题<input v-model="item.title" maxlength="180" required /></label>
          <PlanGrowText v-if="desktopSimple" v-model="item.note" label="任务说明" :maxlength="2000"/>
          <label v-else>任务说明<textarea v-model="item.note" maxlength="2000" rows="2" /></label>
          <div class="ai-dates">
            <ScheduleDatePicker v-if="desktopSimple && draft.mode!=='ROUTE'" :model-value="item.dueDate??''" label="执行日期" :disabled="locked(item.localId)" required @update:model-value="value=>{item.dueDate=value;change()}"/>
            <label v-else-if="draft.mode !== 'ROUTE'">执行日期<input v-model="item.dueDate" type="date" required /></label>
            <label v-if="draft.mode !== 'TODO'">预计分钟<input v-model.number="item.plannedMinutes" type="number" min="1" max="1440" required /></label>
          </div>
          <template v-if="draft.mode==='ROUTE'">
            <ScheduleSelect v-if="desktopSimple" :model-value="item.stageId??''" label="所属阶段" :options="stages" :disabled="locked(item.localId)" @update:model-value="value=>{item.stageId=value||null;change()}"/>
            <label v-else>所属阶段<select v-model="item.stageId"><option :value="null">不分阶段</option><option v-for="stage in draft.stages" :key="stage.localId" :value="stage.localId">{{ stage.title }}</option></select></label>
            <details><summary>前置步骤（{{ item.prerequisites.length }}）</summary>
              <div v-if="desktopSimple" class="ai-prerequisites" role="group" aria-label="完成所选步骤后解锁">
                <label v-for="candidate in draft.items.filter(i=>i.localId!==item.localId)" :key="candidate.localId" class="ai-consent"><input v-model="item.prerequisites" type="checkbox" :value="candidate.localId"/><span>{{ candidate.title||'未命名步骤' }}</span></label>
              </div>
              <label v-else>完成所选步骤后解锁<select v-model="item.prerequisites" multiple size="3"><option v-for="candidate in draft.items.filter(i => i.localId !== item.localId)" :key="candidate.localId" :value="candidate.localId">{{ candidate.title || '未命名步骤' }}</option></select></label>
            </details>
          </template>
        </fieldset>
      </article>
      <div v-if="group.items.length>10" class="button-row"><button class="btn" type="button" :disabled="groupPage(group.id,group.items.length)===0" @click="pages[group.id]=groupPage(group.id,group.items.length)-1">上一组</button><span>{{groupPage(group.id,group.items.length)+1}} / {{Math.max(1,Math.ceil(group.items.length/10))}}</span><button class="btn" type="button" :disabled="(groupPage(group.id,group.items.length)+1)*10>=group.items.length" @click="pages[group.id]=groupPage(group.id,group.items.length)+1">下一组</button></div>
    </component>
    <button v-if="!desktopSimple || active!=='settings'" class="btn" type="button" :disabled="draft.items.length >= 100" @click="add">添加步骤</button>
  </fieldset>
</template>
<style scoped>
.ai-draft-fields{border:0;padding:0;margin:0;min-width:0;display:grid;gap:18px}.ai-draft-fields label{display:grid;gap:8px;font-size:.8rem;font-weight:700}.ai-dates{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.ai-draft-item{border-top:1px solid var(--line);padding-top:18px;display:grid;gap:14px}.ai-draft-item header{display:flex;justify-content:space-between;align-items:center}.ai-draft-item header button{min-height:44px}.ai-draft-fields summary{cursor:pointer;min-height:44px;line-height:44px;font-size:.8rem}.ai-draft-fields details>label{margin-top:12px}.ai-draft-fields .button-row{align-items:center;gap:8px;flex-wrap:wrap}.ai-draft-fields .button-row span{font-size:.75rem}.ai-draft-fields .btn{min-height:44px}@media(max-width:420px){.ai-dates{grid-template-columns:1fr}}
</style>
<style scoped>
.ai-draft-navigation { display:grid; gap:14px; min-width:0; }
.ai-draft-navigation header,.ai-draft-overview-groups li { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; }
.ai-draft-navigation h3,.ai-draft-name,.ai-draft-metrics,.ai-draft-overview-groups { margin:0; }
.ai-draft-name { font-weight:700; overflow-wrap:anywhere; }
.ai-draft-metrics { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr)); gap:10px; }
.ai-draft-metrics div,.ai-draft-overview-groups li { border:1px solid var(--line); border-radius:8px; padding:10px 12px; background:var(--paper); overflow-wrap:anywhere; }
.ai-draft-metrics dt { color:var(--muted); font-size:.8rem; }
.ai-draft-metrics dd { margin:6px 0 0; font-weight:700; }
.ai-draft-overview-groups { display:grid; gap:8px; padding:0; list-style:none; }
.ai-draft-overview-groups li>div { min-width:0; display:grid; gap:4px; }
.ai-draft-navigation h4,.ai-learning-phase h5,.ai-learning-phase p,.ai-learning-approach p { margin:0; }
.ai-learning-approach { display:grid; gap:8px; padding:14px 16px; border:1px solid var(--line); border-radius:10px; background:var(--paper); }
.ai-learning-approach p { line-height:1.65; }
.ai-learning-phases { display:grid; gap:12px; margin:0; padding:0; list-style:none; }
.ai-learning-phase { display:grid; gap:12px; min-width:0; padding:14px 16px; border:1px solid var(--line); border-radius:10px; background:var(--paper); }
.ai-learning-phase h5 { font-size:1rem; line-height:1.45; }
.ai-phase-position,.ai-phase-examples>span { color:var(--muted); font-size:.8rem; }
.ai-phase-description { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,235px),1fr)); gap:10px 16px; margin:0; }
.ai-phase-description dt { font-size:.8rem; font-weight:700; color:var(--muted); }
.ai-phase-description dd { margin:4px 0 0; line-height:1.6; overflow-wrap:anywhere; }
.ai-phase-examples ul { display:flex; flex-wrap:wrap; gap:6px; list-style:none; padding:0; margin:6px 0 0; }
.ai-phase-examples li { max-width:100%; padding:3px 8px; border:1px solid var(--line); border-radius:6px; font-size:.8rem; overflow-wrap:anywhere; }
</style>
