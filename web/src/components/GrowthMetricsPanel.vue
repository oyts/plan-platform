<script setup lang="ts">
import {onMounted,ref} from 'vue';import {api,apiMessage} from '@/api/client';import AggregateTrend from './AggregateTrend.vue';import {metricRange,type GrowthReport,type WebsiteReport} from '@/metrics';
import ScheduleDatePicker from './ScheduleDatePicker.vue';
import {validScheduleDate} from '@/scheduleWindow';
import {usesWorkspaceLayout} from '@/workspaceLayout';
const props=defineProps<{compact?:boolean}>();
const useCalendar=()=>props.compact===true||usesWorkspaceLayout();
const range=ref(metricRange()),growth=ref<GrowthReport|null>(null),website=ref<WebsiteReport|null>(null),busy=ref(false),error=ref('');
const allowed=ref(metricRange(90));
const presets=[{days:0,label:'昨日'},{days:7,label:'近7日'},{days:30,label:'近30日'}];
function presetRange(days:number,now=new Date()){
  if(days>0)return metricRange(days,now);
  const yesterday=metricRange(2,now).from;
  return {from:yesterday,to:yesterday};
}
function isPreset(days:number){
  const dates=presetRange(days);
  return dates.from===range.value.from&&dates.to===range.value.to;
}
async function load(){
  if(busy.value)return;
  error.value='';
  const dates={...range.value};
  if(useCalendar()){
    allowed.value=metricRange(90);
    if(!validScheduleDate(dates.from)||!validScheduleDate(dates.to)||dates.from<allowed.value.from||dates.to>allowed.value.to||dates.from>dates.to){
      error.value='请选择北京时间最近 90 天内的有效日期。';growth.value=null;website.value=null;return;
    }
  }
  busy.value=true;
  try{
    const [a,b]=await Promise.all([api.get<GrowthReport>('/admin/metrics/growth',{params:dates}),api.get<WebsiteReport>('/admin/metrics/website',{params:dates})]);
    growth.value=a.data;website.value=b.data;
  }catch(e){error.value=apiMessage(e);growth.value=null;website.value=null;}
  finally{busy.value=false;}
}
function preset(days:number){if(busy.value)return;range.value=presetRange(days);void load();}
onMounted(load);
</script>
<template>
  <section class="metrics section" :class="{'metrics-compact':compact}" aria-label="注册增长与官网访问">
    <h2>注册增长与官网访问</h2>
    <div class="metric-controls">
      <nav class="button-row" aria-label="统计快捷范围">
        <button v-for="item in presets" :key="item.days" type="button" class="btn" :aria-pressed="compact?isPreset(item.days):undefined" :disabled="busy" @click="preset(item.days)">{{item.label}}</button>
      </nav>
      <form @submit.prevent="load">
        <template v-if="useCalendar()">
          <ScheduleDatePicker v-model="range.from" label="指标开始日期" :today="allowed.to" :min="allowed.from" :max="range.to" :disabled="busy" required/>
          <ScheduleDatePicker v-model="range.to" label="指标结束日期" :today="allowed.to" :min="range.from" :max="allowed.to" :disabled="busy" required/>
        </template>
        <template v-else>
          <label>指标开始日期<input v-model="range.from" type="date" :max="range.to" required/></label>
          <label>指标结束日期<input v-model="range.to" type="date" :min="range.from" :max="metricRange().to" required/></label>
        </template>
        <button class="btn" :class="{primary:compact}" :disabled="busy">读取统计</button>
      </form>
    </div>
    <p v-if="error" role="alert">{{compact?'未能读取统计：':''}}{{error}}</p>
    <p v-if="busy" role="status">{{compact?'正在读取统计…':'正在读取有界聚合…'}}</p>
    <template v-if="growth">
      <p class="helper-text">北京时间 {{growth.from}} 至 {{growth.to}} · 更新 {{new Date(growth.observedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}}</p>
      <dl><div><dt>累计注册账号</dt><dd>{{growth.totalRegistered}}</dd></div><div><dt>其中停用账号</dt><dd>{{growth.disabled}}</dd></div><div><dt>范围内新增</dt><dd>{{growth.registeredInRange}}</dd></div></dl>
      <AggregateTrend title="每日新增注册" :from="growth.from" :to="growth.to" :rows="growth.days.map(d=>({date:d.date,value:d.registered}))" :meaning="growth.meaning" :table-page-size="compact?7:undefined" :aligned-table="compact"/>
    </template>
    <template v-if="website">
      <p v-if="compact">{{website.enabled?'官网自愿分析已启用':'官网自愿分析未启用'}}</p>
      <p v-else>{{website.enabled?'官网自愿分析已启用':'官网自愿分析未启用，历史不补造'}} · 只记录主动参与者的介绍页有效浏览；不会把健康检查或API轮询当PV。</p>
      <dl><div><dt>参与分析浏览量PV</dt><dd>{{website.pv}}</dd></div><div><dt>日去重访客合计</dt><dd>{{website.dailyVisitorSum}}</dd></div><div><dt>无法估算访客的浏览</dt><dd>{{website.withoutVisitorEstimate}}</dd></div></dl>
      <AggregateTrend title="官网有效浏览PV" :from="website.from" :to="website.to" :rows="website.days.map(d=>({date:d.date,value:d.pv}))" :meaning="compact?undefined:'只展示实际采集日期；拒绝分析、拦截、机器人与清缓存会影响统计，不等于网站全部请求。'" :table-page-size="compact?7:undefined" :aligned-table="compact"/>
      <AggregateTrend title="匿名访客估算（日去重）" :from="website.from" :to="website.to" :rows="website.days.map(d=>({date:d.date,value:d.dailyVisitors}))" :meaning="compact?undefined:website.visitorMeaning" :table-page-size="compact?7:undefined" :aligned-table="compact"/>
    </template>
  </section>
</template>
<style scoped>
.metrics.metrics-compact{margin-block:8px 0;padding:12px;min-width:0}
.metrics-compact h2{font-size:1.12rem;margin:0 0 7px}
.metrics-compact .metric-controls,.metrics-compact .metric-controls :is(nav,form){display:flex;align-items:end;flex-wrap:wrap;gap:6px}
.metrics-compact .metric-controls{justify-content:space-between;column-gap:14px}
.metrics-compact .metric-controls form{margin:0;width:auto}
.metrics-compact .metric-controls .btn,.metrics-compact .metric-controls :deep(.calendar-trigger){height:36px;min-height:36px;padding:5px 8px}
.metrics-compact .metric-controls :deep(.schedule-date-control){width:8.4rem;max-width:100%;min-width:0}
.metrics-compact .metric-controls :deep(.calendar-trigger){gap:5px}
.metrics-compact .metric-controls button[aria-pressed=true]{border-color:var(--blue);color:var(--blue);background:var(--blue-soft)}
.metrics-compact .helper-text{margin:7px 0 4px}
.metrics-compact dl{margin:5px 0}
.metrics-compact dl>div{padding:8px}
.metrics-compact dl dd{font-size:1.35rem;margin:3px 0 0}
@media(max-width:680px){
 .metrics-compact .metric-controls form{flex:1 1 100%}
 .metrics-compact .metric-controls :deep(.schedule-date-control){width:min(8.4rem,100%)}
}
</style>
<style scoped>.metrics{padding:24px;margin:28px 0;background:#fff}.metrics h2{font-size:1.4rem}.metrics form{display:flex;gap:16px;align-items:end;flex-wrap:wrap;margin:20px 0}.metrics label{display:grid;gap:8px;font-size:.8rem}.metrics input{min-width:0}.metrics dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:1px solid var(--line)}.metrics dl>div{padding:16px;border-right:1px solid var(--line);min-width:0}.metrics dt{font-size:.8rem}.metrics dd{margin:12px 0 0;font-size:2rem;color:#002FA7;overflow-wrap:anywhere}.metrics p{font-size:.85rem;line-height:1.8}@media(max-width:700px){.metrics{padding:16px}.metrics form{display:grid;grid-template-columns:minmax(0,1fr);width:100%}.metrics dl{grid-template-columns:minmax(0,1fr)}.metrics dl>div{border-bottom:1px solid var(--line)}.metrics label{min-width:0}}</style>
