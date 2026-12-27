<script setup lang="ts">
import ColorPicker from '@/components/ColorPicker.vue';
import AppSheet from '@/components/AppSheet.vue';
import { computed, onMounted, reactive, ref, watch } from 'vue'; import { useRouter } from 'vue-router'; import { api, apiMessage, OfflineQueuedError, serverScope } from '@/api/client'; import type { Plan } from '@/types';
import LocalBadge from '@/components/LocalBadge.vue';
import RestDaysPicker from '@/components/RestDaysPicker.vue';
import { restDaySummary } from '@/restDays';
import { useAuthStore } from '@/stores/auth';
import { validPlanDate } from '@/pcPlanFields';
import {usesAndroidPilotLayout,usesWebPilotLayout,usesWorkspaceLayout,usesWebWorkspaceLayout} from '@/workspaceLayout';
import {provideStarboundFields} from '@/ui-foundation/starboundFields';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import PlanGrowText from '@/components/PlanGrowText.vue';
import PlanTagColor from '@/components/PlanTagColor.vue';
import PlanTagPill from '@/components/PlanTagPill.vue';
import { defaultTagPalette, readTagPalette, saveTagPalette } from '@/tagPalette';
import '@/components/pcPlan.css';
const plans=ref<Plan[]>([]);const error=ref('');const busy=ref(false);const router=useRouter();const today=new Date().toLocaleDateString('sv-SE');
const draft=reactive({name:'',description:'',startDate:today,endDate:today,overallTagName:'总计',overallTagColor:'#002FA7',restDays:[] as number[]});
const auth = useAuthStore();
const showCreate = ref(false);
const loading = ref(true), loaded = ref(false), loadError = ref('');
const desk = computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout('/plans'));
const starSurfaces = provideStarboundFields(() => usesWebPilotLayout('/plans') || usesAndroidPilotLayout('/plans'));
const palette=ref(defaultTagPalette()),overallColorValid=ref(true);
watch([showCreate,desk],([open,simple])=>{
  if(!open||!simple)return;
  const owner=auth.user?.id;
  palette.value=owner?readTagPalette(localStorage,serverScope(),owner):defaultTagPalette();
});
const supportsRestDays = computed(() => auth.planRestDaysEnabled || plans.value.some(plan => plan.restDays !== undefined));
async function load(){
  loading.value=true;loadError.value='';
  try{plans.value=(await api.get<Plan[]>('/plans')).data;loaded.value=true;}
  catch(e){loadError.value=apiMessage(e);}
  finally{loading.value=false;}
}
async function create(){
  if(busy.value||(desk.value&&!overallColorValid.value))return;
  const simple=desk.value,owner=auth.user?.id,scope=serverScope(),color=draft.overallTagColor;
  busy.value=true;error.value='';
  try {
    if(simple&&(!validPlanDate(draft.startDate)||!validPlanDate(draft.endDate,draft.startDate)))throw new Error('请选择有效的计划日期，结束日期不能早于开始日期。');
    if(draft.restDays.length&&!supportsRestDays.value)throw new Error('当前服务器尚未支持休息日配置，请先升级服务器。');
    const {data}=await api.post<Plan>('/plans',draft);
    if(simple&&owner&&auth.user?.id===owner&&serverScope()===scope){
      try{palette.value=saveTagPalette(localStorage,scope,owner,color);}catch{/* Optional preference; the plan is already saved. */}
    }
    await router.push(`/plans/${data.id}`);
  }catch(e){
    if(e instanceof OfflineQueuedError){showCreate.value=false;draft.name='';draft.description='';await load();}
    else error.value=apiMessage(e);
  }finally{busy.value=false;}
}
onMounted(load);
</script>
<template>
  <div class="page plans-page" :class="{'pc-plan':desk,'pc-plan--star':starSurfaces}">
    <section class="page-head"><div><h1>周期计划</h1><p>把目标安排进日程，留出休息与调整的空间。</p></div><div class="page-actions"><router-link class="btn" to="/organize">复制与批量调整</router-link><button class="btn primary" type="button" @click="showCreate=true">新建计划</button></div></section>
    <p v-if="error" class="error-text">{{error}}</p>
      <section class="section">
        <header class="section-title"><h2>我的计划</h2><span v-if="loaded">{{plans.length}} 项</span></header>
        <p v-if="loading" class="helper-text" role="status">{{ loaded?'正在刷新计划…':'正在读取计划…' }}</p>
        <div v-if="loadError" class="pc-read-notice"><p class="error-text" role="alert">{{ loaded?'刷新失败，仍显示上次读取的计划。':'计划读取失败。' }}{{ loadError }}</p><button type="button" class="btn" @click="load">重试读取</button></div>
        <article v-for="plan in plans" :key="plan.id" class="plan-card" :role="plan.localOnly?undefined:'link'" :tabindex="plan.localOnly?-1:0" @keydown.enter.prevent="!plan.localOnly && router.push(`/plans/${plan.id}`)" @click="!plan.localOnly && router.push(`/plans/${plan.id}`)">
          <div><strong>{{plan.name}}</strong><p v-if="desk" class="plan-date-range"><time :datetime="plan.startDate">{{plan.startDate}}</time><span>至</span><time :datetime="plan.endDate">{{plan.endDate}}</time></p><p v-else>{{plan.startDate}}—{{plan.endDate}}</p><p class="helper-text">{{ restDaySummary(plan.restDays) }}</p><LocalBadge :state="plan.localState"/><p v-if="plan.localOnly" class="helper-text">本地新计划，同步成功后可进入并添加任务。</p></div>
          <div class="plan-progress"><span>{{plan.completedCount}}/{{plan.taskCount}}</span><i><b :style="{width:plan.taskCount?`${plan.completedCount/plan.taskCount*100}%`:'0%'}"/></i></div>
        </article>
        <p v-if="loaded && !loading && !loadError && !plans.length" class="empty">创建第一个计划后，它会显示在这里。</p>
      </section>
      <AppSheet :fit-web-viewport="usesWebWorkspaceLayout() || usesAndroidPilotLayout('/plans')" :open="showCreate" title="新建计划" title-id="create-plan-title" :busy="busy" @close="showCreate=false">
      <form class="plan-create-form" @submit.prevent="create">
        <p v-if="error" class="error-text" role="alert">{{error}}</p>
        <router-link class="btn" to="/ai?mode=PLAN">使用 AI 构建周期计划</router-link>
        <label>计划名称<input v-model="draft.name" required maxlength="120" /></label><PlanGrowText v-if="desk" v-model="draft.description" label="说明" :maxlength="1000"/><label v-else>说明<textarea v-model="draft.description" rows="3"/></label>
        <div v-if="desk" class="form-grid"><ScheduleDatePicker v-model="draft.startDate" label="开始日期" :max="draft.endDate || undefined" :disabled="busy" required/><ScheduleDatePicker v-model="draft.endDate" label="结束日期" :min="draft.startDate || undefined" :disabled="busy" required/></div>
        <div v-else class="form-grid"><label>开始日期<input v-model="draft.startDate" type="date" required /></label><label>结束日期<input v-model="draft.endDate" type="date" required /></label></div>
        <RestDaysPicker v-model="draft.restDays" :disabled="busy || !supportsRestDays" :wide="desk" />
        <p v-if="!supportsRestDays" class="helper-text">当前服务器未确认支持休息日配置。请升级并恢复连接后使用，不会静默丢弃选择。</p>
        <fieldset v-if="desk" class="pc-overall-tag" :disabled="busy">
          <legend>总标签设置</legend>
          <label>总标签名称<input v-model="draft.overallTagName" required /></label>
          <div class="pc-tag-preview" role="group" aria-label="总标签预览"><span>实时预览</span><PlanTagPill :name="draft.overallTagName.trim() || '总标签'" :color="draft.overallTagColor"/></div>
          <PlanTagColor v-model="draft.overallTagColor" :slots="palette" :disabled="busy" @validity="overallColorValid=$event"/>
        </fieldset>
        <div v-else class="form-grid"><label>总标签<input v-model="draft.overallTagName" required /></label><ColorPicker v-model="draft.overallTagColor" label="标签颜色" /></div>
        <button class="btn primary" :disabled="busy||(desk&&!overallColorValid)">{{busy?'正在保存…':'保存计划'}}</button>
      </form>
      </AppSheet>
  </div>
</template>
