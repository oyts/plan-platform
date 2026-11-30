<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { api, apiMessage } from '@/api/client';
import type { Plan } from '@/types';
import { downloadFile, downloadErrorMessage } from '@/download';
import PersonalDataPanel from '@/components/PersonalDataPanel.vue';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import {isSimplePlanDesktop,validPlanDate} from '@/pcPlanFields';
import {requiresConnection} from '@/connectionState';

function iso(days = 0) { const value = new Date(); value.setDate(value.getDate() + days); return value.toLocaleDateString('sv-SE'); }
const plans = ref<Plan[]>([]); const planId = ref(''); const from = ref(iso(-29)); const to = ref(iso()); const error = ref(''); const busy = ref('');
const desk=computed(isSimplePlanDesktop),tab=ref<'exports'|'backup'>('exports'),loading=ref(false),planError=ref(''),notice=ref('');
function clearFeedback(){error.value='';notice.value='';}
const validRange=computed(()=>validPlanDate(from.value)&&validPlanDate(to.value,from.value));
const planOptions=computed(()=>[{value:'',label:'请选择计划'},...plans.value.map(plan=>({value:plan.id,label:plan.name}))]);
const planExports=[{key:'tasks',label:'下载任务 CSV'},{key:'stats',label:'下载统计 CSV'},{key:'reflectionsCsv',label:'下载计划复盘 CSV'},{key:'reflectionsMd',label:'下载计划复盘 Markdown'}] as const;
async function load() {if(loading.value)return;loading.value=true;planError.value='';
  try{plans.value=(await api.get<Plan[]>('/plans')).data;planId.value||=plans.value[0]?.id??'';}
  catch(e){planError.value=apiMessage(e);if(!desk.value)error.value=planError.value;}finally{loading.value=false;}}
async function download(kind: 'tasks' | 'stats' | 'reflectionsCsv' | 'reflectionsMd') {
  if (!planId.value||busy.value||desk.value&&(!validRange.value||requiresConnection())) return; busy.value = kind; error.value = '';notice.value='';
  try {
    const endpoint = kind === 'tasks' ? `/plans/${planId.value}/tasks/export` : kind === 'stats' ? `/plans/${planId.value}/stats/export` : `/plans/${planId.value}/reflections/export`;
    const params = kind.startsWith('reflections') ? { from: from.value, to: to.value, format: kind === 'reflectionsMd' ? 'MARKDOWN' : 'CSV' } : { from: from.value, to: to.value };
    const response = await api.get(endpoint, { params, responseType: 'blob' });
    const saved=await downloadFile(response.data as Blob, kind === 'reflectionsMd' ? `plan-review-${params.from}-${params.to}.md` : `plan-${kind}-${params.from}-${params.to}.csv`);
    if(desk.value)notice.value=saved?'导出文件已交给系统保存。':'已取消保存，未写入文件。';
  } catch (exception) { error.value = await downloadErrorMessage(exception) ?? apiMessage(exception); } finally { busy.value = ''; }
}
onMounted(load);
</script>

<template>
  <div class="page" :class="{'pc-data-center':desk}">
    <header class="page-head"><div><h1>个人数据中心</h1><p v-if="!desk">把三种模式的数据带走，或从私有备份恢复为新副本。当前账号的原有内容不会被覆盖。</p></div></header>
    <nav v-if="desk" class="data-center-nav" aria-label="数据中心功能">
      <button type="button" class="btn" :aria-pressed="tab==='exports'" :disabled="!!busy" @click="tab='exports'">导出</button>
      <button type="button" class="btn" :aria-pressed="tab==='backup'" :disabled="!!busy" @click="tab='backup'">备份与恢复</button>
    </nav>
    <PersonalDataPanel :compact="desk" :show-backup="tab==='backup'" @restored="load">
      <template #exports="{download:downloadAccount,busy:accountBusy,offline,clearFeedback:clearAccountFeedback}">
        <div v-show="tab==='exports'" class="data-center-exports">
          <p class="data-center-caption">导出仅包含当前账号已同步的数据。CSV 和 Markdown 可阅读，恢复数据请使用私有 JSON 备份。</p>
          <p v-if="error" class="error-text" role="alert">{{error}}</p><p v-if="notice" class="success-text" role="status">{{notice}}</p>
          <section class="data-center-card" aria-labelledby="export-plan-heading">
            <h2 id="export-plan-heading">周期计划</h2>
            <p>按所选计划及日期范围，导出任务、统计或每日复盘。</p>
            <p v-if="loading" role="status">正在读取计划…</p>
            <div v-else-if="planError" class="button-row"><p class="error-text" role="alert">{{planError}}</p><button class="btn" type="button" @click="load">重试读取计划</button></div>
            <p v-else-if="!plans.length">暂无可导出的周期计划。</p>
            <div class="data-center-scope">
              <ScheduleSelect v-model="planId" label="计划" :options="planOptions" :disabled="loading||!!busy||!plans.length"/>
              <ScheduleDatePicker v-model="from" label="开始日期" :max="to" :disabled="!!busy"/>
              <ScheduleDatePicker v-model="to" label="结束日期" :min="from" :disabled="!!busy"/>
            </div>
            <div class="button-row"><button v-for="item in planExports" :key="item.key" class="btn" type="button" :disabled="!planId||!validRange||loading||!!planError||!!busy||!!accountBusy||offline" @click="clearAccountFeedback();download(item.key)">{{busy===item.key?'正在生成…':item.label}}</button></div>
          </section>
          <div class="data-center-modes">
            <section class="data-center-card" aria-labelledby="export-routes-heading"><h2 id="export-routes-heading">目标路线</h2><p>导出账号的路线和步骤，含保留的归档与删除状态。</p><button class="btn" type="button" :disabled="!!busy||!!accountBusy||offline" @click="clearFeedback();downloadAccount('routes')">导出目标路线 CSV</button></section>
            <section class="data-center-card" aria-labelledby="export-todos-heading"><h2 id="export-todos-heading">今日待办</h2><p>导出账号的待办记录，包含历史日期及保留的删除状态。</p><button class="btn" type="button" :disabled="!!busy||!!accountBusy||offline" @click="clearFeedback();downloadAccount('todos')">导出今日待办 CSV</button></section>
          </div>
          <section class="data-center-card" aria-labelledby="export-reflection-heading"><h2 id="export-reflection-heading">跨工作区复盘</h2><p>导出账号已同步的跨工作区日复盘或周复盘。</p><div class="button-row"><button class="btn" type="button" :disabled="!!busy||!!accountBusy||offline" @click="clearFeedback();downloadAccount('daily')">导出日复盘 CSV</button><button class="btn" type="button" :disabled="!!busy||!!accountBusy||offline" @click="clearFeedback();downloadAccount('weekly')">导出周复盘 CSV</button></div></section>
        </div>
      </template>
    </PersonalDataPanel>
    <template v-if="!desk">
    <p v-if="error" class="error-text">{{ error }}</p>
    <section class="studio-section export-controls"><header class="section-title"><div><p class="eyebrow">SCOPE</p><h2>导出范围</h2></div></header><div class="form-grid"><label>计划<select v-model="planId"><option value="">请选择计划</option><option v-for="plan in plans" :key="plan.id" :value="plan.id">{{ plan.name }}</option></select></label><label>开始日期<input v-model="from" type="date" :max="to" /></label><label>结束日期<input v-model="to" type="date" :min="from" /></label></div></section>
    <section class="studio-section"><header class="section-title"><div><p class="eyebrow">AVAILABLE EXPORTS</p><h2>可用文件</h2></div></header><div class="export-grid"><article><p class="eyebrow">TASK LEDGER</p><h3>计划任务 CSV</h3><p>日期、时段、标签、状态、计划与实际用时，以及重复批次编号。</p><button class="btn primary" :disabled="!planId || !!busy" @click="download('tasks')">{{ busy === 'tasks' ? '正在生成…' : '下载 CSV' }}</button></article><article><p class="eyebrow">STATISTICS</p><h3>统计汇总 CSV</h3><p>范围总览及标签维度的任务数、完成数与用时。</p><button class="btn primary" :disabled="!planId || !!busy" @click="download('stats')">{{ busy === 'stats' ? '正在生成…' : '下载 CSV' }}</button></article><article><p class="eyebrow">REVIEW LEDGER</p><h3>复盘 CSV</h3><p>适合二次分析与表格整理的每日复盘记录。</p><button class="btn" :disabled="!planId || !!busy" @click="download('reflectionsCsv')">{{ busy === 'reflectionsCsv' ? '正在生成…' : '下载 CSV' }}</button></article><article><p class="eyebrow">REVIEW NOTES</p><h3>复盘 Markdown</h3><p>适合保存到仓库、笔记系统或学习档案的可读版本。</p><button class="btn" :disabled="!planId || !!busy" @click="download('reflectionsMd')">{{ busy === 'reflectionsMd' ? '正在生成…' : '下载 Markdown' }}</button></article></div></section>
    </template>
  </div>
</template>
<style scoped>
.pc-data-center .page-head{padding-block:12px}
.data-center-nav,.data-center-card .button-row{display:flex;flex-wrap:wrap;gap:8px}
.data-center-nav .btn[aria-pressed=true]{border-color:var(--blue);color:var(--blue);background:var(--blue-soft);font-weight:700}
.data-center-exports{display:grid;gap:10px}
.data-center-card{min-width:0;padding:12px 14px;border:1px solid var(--line);background:var(--paper);border-radius:8px}
.data-center-card h2,.data-center-card p,.data-center-caption{margin:0}
.data-center-card p,.data-center-caption{color:var(--muted)}
.data-center-card p{margin:4px 0 8px}
.data-center-scope{display:grid;grid-template-columns:minmax(0,1.4fr) repeat(2,minmax(0,1fr));align-items:end;gap:8px 12px;margin:10px 0}
.data-center-modes{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
@media(max-width:740px){.data-center-scope,.data-center-modes{grid-template-columns:minmax(0,1fr)}}
</style>
