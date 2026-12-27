<script setup lang="ts">
import {aiUsageFailureLabel} from '@/aiUsageFailure';
import {computed,onMounted,ref,watch} from 'vue';
import {api,apiMessage} from '@/api/client';
import {usageState,tokenText,usageDates,type UsageReport} from '@/aiUsage';
import AggregateTrend from '@/components/AggregateTrend.vue';
import DateValueTrendTable from '@/components/DateValueTrendTable.vue';
import ScheduleDatePicker from '@/components/ScheduleDatePicker.vue';
import PlanTagPill from '@/components/PlanTagPill.vue';
import ScheduleSelect from '@/components/ScheduleSelect.vue';
import {shiftDate} from '@/todos';
import {validScheduleDate} from '@/scheduleWindow';
import {usesWorkspaceLayout} from '@/workspaceLayout';
const props=defineProps<{compact?:boolean}>();
const useCalendar=()=>props.compact===true||usesWorkspaceLayout();
const dates=usageDates(),from=ref(dates.from),to=ref(dates.to),report=ref<UsageReport|null>(null),busy=ref(false),error=ref('');
const earliest=shiftDate(dates.to,-89);
const endMax=computed(()=>[shiftDate(from.value,30),dates.to].sort()[0]);
type RecentFilter={member:string;state:string};
type Query={from:string;to:string;page:number;filter:RecentFilter;recentOnly:boolean};
const noFilter=():RecentFilter=>({member:'',state:''});
const draft=ref(noFilter()),applied=ref(noFilter()),lastRequest=ref<Query>(),recentError=ref('');
const states=[{value:'',label:'全部状态'},...['SUCCEEDED','FAILED','UNKNOWN','QUEUED','RUNNING','UNTRACKED'].map(value=>({value,label:usageState(value)}))];
const dayPage=ref(1),dailySize=7;
const dayPages=computed(()=>Math.max(1,Math.ceil((report.value?.days.length??0)/dailySize)));
const dayRows=computed(()=>[...(report.value?.days??[])].sort((a,b)=>b.date.localeCompare(a.date)).slice((dayPage.value-1)*dailySize,dayPage.value*dailySize));
const trendRows=computed(()=>report.value?.days.map(day=>({date:day.date,value:day.totals.requests}))??[]);
watch(()=>[report.value?.from,report.value?.to],([start,end],[oldStart,oldEnd])=>{if(start!==oldStart||end!==oldEnd)dayPage.value=1;});
watch(dayPages,count=>{dayPage.value=Math.min(dayPage.value,count);});
const stateColor=(state:string)=>state==='SUCCEEDED'?'#047857':state==='FAILED'?'#B42318':state==='UNKNOWN'?'#98610A':'#002FA7';
function setFrom(value:string){from.value=value;if(props.compact&&to.value>endMax.value)to.value=endMax.value;}
async function load(page=0,range={from:from.value,to:to.value},filter=applied.value,recentOnly=false){
 if(busy.value)return;
 if(useCalendar()&&(!validScheduleDate(range.from)||!validScheduleDate(range.to)||range.from<earliest||range.from>range.to||range.to>dates.to||shiftDate(range.from,30)<range.to)){error.value='请选择最近 90 天内、不超过 31 天的统计范围。';return;}
 lastRequest.value={...range,page,filter:{...filter},recentOnly};busy.value=true;error.value='';recentError.value='';
 try{
   const read=(index:number)=>api.get<UsageReport>('/admin/ai/usage',{params:{...range,page:index,size:10,member:props.compact&&filter.member||undefined,state:props.compact&&filter.state||undefined}});
   let {data:result}=await read(page);
   if(!result?.totals||!result.runtime?.circuit||!Array.isArray(result.days)||!Array.isArray(result.recent?.items))throw new Error('服务器尚未提供用量统计，请确认已升级后重试。');
   if(props.compact&&page>0&&!result.recent.items.length&&page*result.recent.size>=result.recent.total){
     lastRequest.value.page=0;
     ({data:result}=await read(0));
   }
   report.value=result;
 }catch(reason){if(props.compact&&recentOnly&&report.value)recentError.value=apiMessage(reason);else{error.value=apiMessage(reason);report.value=null;}}
 finally{busy.value=false;}
}
function move(page:number){const current=report.value;return props.compact&&current?load(page,{from:current.from,to:current.to},applied.value,true):load(page);}
function filterRecent(clear=false){
 if(busy.value)return;
 if(clear)draft.value=noFilter();
 applied.value={member:draft.value.member.trim(),state:draft.value.state};
 return move(0);
}
function retry(){const query=lastRequest.value;if(query)return load(query.page,{from:query.from,to:query.to},query.filter,query.recentOnly);}
onMounted(()=>load());
</script>
<template><section class="section ai-usage" :class="{'pc-usage':compact}" aria-labelledby="ai-usage-title"><header class="section-title"><div><h2 id="ai-usage-title">AI 用量与运行状态</h2><p>只统计请求元数据，不展示成员对话、草稿或私人计划。</p></div></header>
<form class="usage-filter" @submit.prevent="load()">
  <template v-if="useCalendar()"><ScheduleDatePicker :model-value="from" label="统计开始日期" :today="dates.to" :min="earliest" :max="to" :disabled="busy" required @update:model-value="setFrom"/><ScheduleDatePicker v-model="to" label="统计结束日期" :today="dates.to" :min="from" :max="endMax" :disabled="busy" required/></template>
  <template v-else><label>统计开始日期<input v-model="from" type="date" :max="to" :disabled="busy" required /></label><label>统计结束日期<input v-model="to" type="date" :min="from" :max="dates.to" :disabled="busy" required /></label></template>
  <button class="btn" :class="{primary:compact}" :disabled="busy">{{busy?'正在读取…':'刷新用量'}}</button><small v-if="compact">北京时间 · 单次最多 31 天</small>
</form>
<div v-if="error&&compact" class="usage-notice"><p class="error-text" role="alert">{{error}}</p><button v-if="!report&&lastRequest" class="btn" type="button" @click="retry">重试读取用量</button></div>
<p v-else-if="error" class="error-text usage-notice" role="alert">{{error}}</p>
<p v-if="compact&&busy&&!report" class="usage-notice" role="status">正在读取用量…</p>
<template v-if="report"><div class="usage-body" :aria-busy="compact&&busy"><p>统计范围：{{report.from}} 至 {{report.to}} · 北京时间<span v-if="!compact"> · 最多31天</span></p><dl class="usage-totals"><div><dt>接收请求</dt><dd>{{report.totals.requests}}</dd></div><div><dt>成功回复</dt><dd>{{report.totals.succeeded}}</dd></div><div><dt>失败退回</dt><dd>{{report.totals.failed}}</dd></div><div><dt>结果待核实</dt><dd>{{report.totals.unknown}}</dd></div><div><dt>已知输入 token</dt><dd>{{tokenText(report.totals.inputTokens)}}</dd></div><div><dt>已知输出 token</dt><dd>{{tokenText(report.totals.outputTokens)}}</dd></div></dl>
<p class="usage-runtime" role="status">当前服务{{report.runtime.enabled?'已启用':'未启用'}} · 排队 {{report.runtime.queued}} · 生成中 {{report.runtime.running}} · 并发上限 {{report.runtime.maxConcurrent}} · 等待容量 {{report.runtime.queueCapacity}}<template v-if="report.runtime.circuit.circuitOpen"> · 熔断保护中，约 {{report.runtime.circuit.retryAfterSeconds}} 秒后允许新调用</template></p>
<div :class="compact?'usage-breakdown':'usage-breakdown-default'">
<div :class="compact?'usage-daily-board':'usage-breakdown-default'">
<AggregateTrend title="每日AI请求" :from="report.from" :to="report.to" :rows="trendRows" :chart-only="compact" :meaning="compact?undefined:'按北京时间额度日期统计父请求；UNKNOWN不算成功，未知用量不记零。'"/>
<component v-if="compact||report.days.length" :is="compact?'section':'details'" :class="{'usage-day-summary':compact}"><h3 v-if="compact">每日汇总</h3><summary v-else>每日汇总</summary>
  <template v-if="compact">
    <nav v-if="dayPages>1" class="usage-paging" aria-label="每日汇总分页"><button type="button" class="btn" :disabled="dayPage===1" @click="dayPage--">上一页</button><span role="status">{{dayPage}} / {{dayPages}} 页</span><button type="button" class="btn" :disabled="dayPage===dayPages" @click="dayPage++">下一页</button></nav>
    <table v-if="dayRows.length" aria-label="每日请求汇总"><thead><tr><th scope="col">北京时间日期</th><th scope="col">请求</th><th scope="col">成功</th><th scope="col">失败</th><th scope="col">待核实</th></tr></thead><tbody><tr v-for="day in dayRows" :key="day.date"><th scope="row">{{day.date}}</th><td class="usage-day-total">{{day.totals.requests}}</td><td :class="day.totals.succeeded?'usage-good':'usage-zero'">{{day.totals.succeeded}}</td><td :class="day.totals.failed?'usage-bad':'usage-zero'">{{day.totals.failed}}</td><td :class="day.totals.unknown?'usage-warn':'usage-zero'">{{day.totals.unknown}}</td></tr></tbody></table>
    <p v-else class="usage-no-days">所选范围暂无汇总记录。</p>
  </template>
  <ol v-else class="usage-days"><li v-for="day in report.days" :key="day.date"><strong>{{day.date}}</strong><span>{{day.totals.requests}} 次请求 · 成功 {{day.totals.succeeded}} · 失败 {{day.totals.failed}} · 待核实 {{day.totals.unknown}}</span></li></ol>
</component>
</div>
<div v-if="compact&&trendRows.length" class="usage-full-table"><DateValueTrendTable title="每日AI请求" :rows="trendRows" :from="report.from" :to="report.to" :page-size="dailySize"/></div>
<component :is="compact?'details':'div'" :class="compact?'usage-method':'usage-breakdown-default'"><summary v-if="compact">统计口径与上游尝试</summary>
<p v-if="compact" class="helper-text">按北京时间的额度日期统计请求。已知 Token 的请求 {{report.totals.tokenKnownRequests}} / {{report.totals.requests}}，未知用量不计入合计。请求元数据最多保留 90 天。</p>
<p v-else class="helper-text">token 已知的请求为 {{report.totals.tokenKnownRequests}} / {{report.totals.requests}}。未知不等于零成本；失败或断连也可能产生上游费用。这不是服务商账单，不设置新的金额上限，不自动退款或重试。统计元数据最多保留90天，新记录删除对话后仍保留到期。</p>
<p v-if="report.attempts&&(!compact||report.attempts.attempts>0)">尚保留的上游尝试 {{report.attempts.attempts}}，其中修复 {{report.attempts.repairs}}；用量完整 {{report.attempts.tokenKnownAttempts}}。已知尝试输入／输出 {{report.attempts.inputTokens}} / {{report.attempts.outputTokens}} Token，不与父请求用量再相加。<template v-if="!compact||report.attempts.waitKnownJobs>0">平均排队等待 {{report.attempts.averageQueueWaitMs===null?'未知':(report.attempts.averageQueueWaitMs/1000).toFixed(0)+'秒（秒级精度）'}}，有证据 {{report.attempts.waitKnownJobs}} 项；</template>尝试明细随对话到期删除，最多保留 30 天。</p>
<div v-if="compact&&report.reasons?.length" class="usage-reasons"><h4>失败阶段分类（含已修复尝试）</h4><p>按上游尝试计数，同一请求可包含多次尝试。</p><ul><li v-for="item in report.reasons" :key="item.reason">{{aiUsageFailureLabel(item.reason)}}：{{item.attempts}} 次尝试</li></ul></div>
</component>
<details v-if="!compact&&report.reasons?.length"><summary>失败阶段分类（含已修复尝试）</summary><p class="helper-text">按上游尝试计数，不是失败请求总数；删除或过期的对话不再包含在此细分中，最长保留30天。只显示原因码，不读取成员正文。</p><ul><li v-for="item in report.reasons" :key="item.reason">{{item.reason}}：{{item.attempts}} 次尝试</li></ul></details>
</div>
<header v-if="compact" class="usage-recent-head"><div><h3>最近请求</h3><small v-if="!recentError&&!busy">共 {{report.recent.total}} 项{{applied.member||applied.state?'符合条件':''}}</small></div><nav v-if="!recentError&&report.recent.total>report.recent.size" class="usage-paging" aria-label="AI 请求分页"><button class="btn" :disabled="busy||report.recent.page===0" @click="move(report.recent.page-1)">上一页</button><span>{{report.recent.page+1}} / {{Math.ceil(report.recent.total/report.recent.size)}} 页</span><button class="btn" :disabled="busy||(report.recent.page+1)*report.recent.size>=report.recent.total" @click="move(report.recent.page+1)">下一页</button></nav></header><h3 v-else>最近请求</h3>
<form v-if="compact" class="usage-recent-filter" @submit.prevent="filterRecent()">
  <label>成员姓名或邮箱<input v-model="draft.member" type="search" maxlength="190" :disabled="busy"/></label>
  <ScheduleSelect v-model="draft.state" label="请求状态" :options="states" :disabled="busy"/>
  <div class="usage-filter-actions"><button class="btn primary" :disabled="busy">查询请求</button><button type="button" class="btn" :disabled="busy||!draft.member&&!draft.state&&!applied.member&&!applied.state" @click="filterRecent(true)">清除筛选</button></div>
</form>
<div v-if="compact&&recentError" class="usage-recent-error"><p class="error-text" role="alert">读取最近请求失败：{{recentError}}</p><button class="btn" type="button" @click="retry">重试最近请求</button></div>
<p v-else-if="compact&&busy" role="status">正在读取最近请求…</p>
<p v-else-if="!report.recent.items.length" class="empty">{{compact&&(applied.member||applied.state)?'没有符合筛选条件的请求。':'所选范围没有请求记录。'}}</p><div v-else class="usage-entries"><article v-for="entry in report.recent.items" :key="entry.requestId"><header><div><strong>{{entry.member}}</strong><small>{{entry.email}}</small></div><PlanTagPill v-if="compact" :name="usageState(entry.state)" :color="stateColor(entry.state)"/><strong v-else>{{usageState(entry.state)}}</strong></header><dl><div><dt>请求时间</dt><dd>{{new Date(entry.createdAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}}</dd></div><div><dt>耗时</dt><dd>{{entry.durationMs===null?'未知':`${(entry.durationMs/1000).toFixed(1)} 秒`}}</dd></div><div><dt>输入 / 输出 token</dt><dd>{{tokenText(entry.inputTokens)}} / {{tokenText(entry.outputTokens)}}</dd></div></dl><component :is="compact?'details':'div'"><summary v-if="compact">请求详情</summary><p>请求编号：{{entry.requestId}}<template v-if="entry.errorCode"> · 错误分类：{{compact?aiUsageFailureLabel(entry.errorCode):entry.errorCode}}<span v-if="compact">（原始码：{{entry.errorCode}}）</span></template></p><p v-if="entry.state==='UNKNOWN'">结果待核实，额度仍占用；此处不会重复调用或修改结算。</p></component></article></div>
<nav v-if="!compact" class="usage-paging" aria-label="AI 请求分页"><span>共 {{report.recent.total}} 项<template v-if="report.recent.total>report.recent.size"> · 第 {{report.recent.page+1}} 页</template></span><button v-if="report.recent.total>report.recent.size" class="btn" :disabled="busy||report.recent.page===0" @click="move(report.recent.page-1)">上一页</button><button v-if="report.recent.total>report.recent.size" class="btn" :disabled="busy||(report.recent.page+1)*report.recent.size>=report.recent.total" @click="move(report.recent.page+1)">下一页</button></nav></div></template></section></template>
<style scoped>
.ai-usage.pc-usage{margin:0;border:1px solid var(--line);border-radius:10px}.pc-usage .section-title,.pc-usage .usage-body,.pc-usage .usage-filter,.pc-usage .usage-notice{padding:12px 14px}.pc-usage h2{font-size:1rem}.pc-usage .section-title p{margin-top:4px}.pc-usage .usage-filter{gap:8px}.pc-usage .usage-filter small,.usage-recent-head small{color:var(--muted);font-size:.78rem}.pc-usage .usage-filter small{align-self:end;padding:0 4px 8px}.pc-usage .usage-totals{margin:10px 0;grid-template-columns:repeat(6,minmax(0,1fr))}.pc-usage .usage-totals>div{padding:9px 10px}.pc-usage .usage-totals dd{font-size:1.28rem;margin-top:5px}.pc-usage .usage-runtime{padding:8px 10px}.usage-recent-head{margin-top:16px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}.usage-recent-head h3{margin:0;font-size:1rem}.usage-recent-head .usage-paging{gap:8px;justify-content:flex-start}.usage-recent-head .usage-paging span{width:auto;margin:0}.pc-usage .usage-paging .btn{min-height:36px;padding-inline:9px}.pc-usage .usage-entries article{padding:9px 0}.pc-usage .usage-entries small,.pc-usage .usage-entries dd{margin-top:3px}.pc-usage .usage-entries dl{margin:7px 0;gap:8px}.pc-usage .usage-entries summary{width:fit-content;cursor:pointer;font-size:.82rem;color:var(--blue)}.pc-usage .usage-entries header{flex-direction:row;flex-wrap:wrap;align-items:start;gap:6px}.pc-usage .usage-notice p{margin:0 0 8px}
@media(max-width:820px){.pc-usage .usage-totals{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:510px){.pc-usage .usage-totals{grid-template-columns:repeat(2,minmax(0,1fr))}.pc-usage .usage-filter small{padding:0}.pc-usage .usage-entries dl{grid-template-columns:repeat(2,minmax(0,1fr))}}
.usage-breakdown{border:1px solid var(--line);border-radius:7px;padding:8px 10px;font-size:.85rem}.usage-breakdown>summary{cursor:pointer;font-weight:650}.usage-breakdown>p{margin:8px 0}.usage-breakdown-default{display:contents}.usage-breakdown-default>p{font-size:.85rem;line-height:1.8}
.usage-day-summary{border:1px solid var(--line);border-radius:7px;margin:0 0 10px}.usage-day-summary>summary{padding:9px 10px;cursor:pointer;font-weight:650;color:var(--blue)}.usage-day-summary nav{justify-content:flex-start;padding:4px 10px 8px}.usage-day-summary nav span{width:auto;margin:0}.usage-day-summary table{width:100%;border-collapse:collapse;font-size:.8rem;font-variant-numeric:tabular-nums}.usage-day-summary :is(th,td){text-align:right;border:0;border-top:1px solid var(--line);padding:7px 10px}.usage-day-summary :is(th,td):first-child{text-align:left;white-space:nowrap}.usage-day-summary thead th{background:#f7f7f8}.usage-day-summary tbody th{font-weight:500}
.usage-recent-filter,.usage-filter-actions{display:flex;gap:8px;align-items:end;flex-wrap:wrap}.usage-recent-filter{margin:8px 0 12px}.usage-recent-filter label{display:grid;gap:5px;color:var(--muted);font-size:.8rem;font-weight:650;max-width:100%}.usage-recent-filter input{width:min(236px,100%)}.usage-recent-filter :deep(.schedule-select){min-width:min(100%,146px)}.usage-recent-filter :is(input,.btn),.usage-recent-filter :deep(.select-trigger){min-height:44px}.usage-recent-error{padding:10px 0}.usage-recent-error p{margin:0 0 8px}
@media(max-width:480px){.usage-day-summary :is(th,td){padding:6px 5px}.usage-day-summary table{font-size:.75rem}}
.pc-usage .usage-totals{border:1px solid var(--line);border-radius:8px;overflow:hidden}.pc-usage .usage-totals>div{border-bottom:0;padding:12px}.pc-usage .usage-totals>div:first-child{background:var(--blue-soft)}.pc-usage .usage-totals>div:last-child{border-right:0}.pc-usage .usage-totals dd{font-weight:700;font-size:1.43rem}.pc-usage .usage-totals>div:first-child dd{font-size:1.65rem}.pc-usage .usage-breakdown{padding:0}.pc-usage .usage-breakdown>summary{padding:12px}.usage-day-count{float:right;color:var(--muted);font-size:.78rem;font-weight:500;margin-left:8px}.usage-daily-board{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.08fr);align-items:start;gap:14px;padding:12px;border-top:1px solid var(--line);background:#f7f7f8}.usage-daily-board :deep(.trend){padding:12px;border:1px solid var(--line);border-radius:7px;background:var(--paper)}.usage-daily-board :deep(.trend svg){height:122px}.usage-daily-board :deep(.trend h3){margin-bottom:5px}.usage-daily-board :deep(.trend p){margin:4px 0}.usage-daily-board :deep(.trend-paged-table th),.usage-day-summary thead th{background:#f2f5fb}.usage-daily-board :deep(tbody tr:nth-child(even)){background:#f7f9fc}.usage-day-summary{margin:0;background:var(--paper);min-width:0}.usage-day-summary>summary{font-size:1rem;color:var(--ink);padding:11px 12px}.usage-day-total{color:var(--blue);font-weight:700}.usage-good{color:#047857;font-weight:650}.usage-bad{color:#b42318;font-weight:650}.usage-warn{color:#98610a;font-weight:650}.usage-zero{color:var(--muted)}.usage-method,.pc-usage .usage-breakdown>details:not(.usage-method){padding:8px 12px}.usage-method>summary{cursor:pointer;color:var(--muted)}.pc-usage .usage-recent-filter{background:#f7f7f8;border:1px solid var(--line);border-radius:7px;padding:8px 10px}.pc-usage .usage-entries article{padding:10px 8px}.pc-usage .usage-entries article:nth-child(even){background:#f7f9fc}
@media(max-width:920px){.usage-daily-board{grid-template-columns:minmax(0,1fr)}.pc-usage .usage-totals>div{border-bottom:1px solid var(--line)}}
@media(max-width:480px){.usage-daily-board{padding:7px;gap:8px}.usage-day-count{float:none;display:block;margin:4px 0 0}.pc-usage .usage-recent-filter{padding:7px}}
.pc-usage .usage-daily-board{grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch;gap:12px;padding:0;border:0;background:none}
.usage-daily-board :deep(.trend){padding:0;display:flex;flex-direction:column}
.usage-daily-board :deep(.trend h3),.pc-usage .usage-day-summary h3{margin:0;padding:10px 12px;border-bottom:1px solid var(--line);font-size:1rem;line-height:1.35}
.usage-daily-board :deep(.trend svg){width:calc(100% - 24px);height:auto;min-height:116px;flex:1;margin:10px 12px 0}
.usage-daily-board :deep(.trend .range),.usage-daily-board :deep(.trend p),.usage-no-days{padding:8px 12px}
.pc-usage .usage-breakdown{border:0}.pc-usage .usage-full-table{margin-top:12px;padding:0;background:none}
.pc-usage .usage-method{margin-top:8px;border:1px solid var(--line);border-radius:7px}.usage-reasons h4{margin:8px 0}
@media(max-width:920px){.pc-usage .usage-daily-board{grid-template-columns:minmax(0,1fr)}}
.usage-full-table{padding:0 12px 10px;background:#f7f7f8}.usage-full-table :deep(.date-value-trend){margin-top:0}
@media(max-width:480px){.usage-full-table{padding:0 7px 8px}}
</style>
<style scoped>.ai-usage{margin-top:24px;background:#fff;min-width:0}.ai-usage h2{margin:0}.section-title p{font-size:.85rem;color:var(--muted);margin-bottom:0}.usage-filter{display:flex;gap:16px;align-items:end;padding:20px;border-bottom:1px solid var(--line);flex-wrap:wrap}.usage-filter label{display:grid;gap:8px;font-size:.8rem}.usage-body{padding:20px;min-width:0}.usage-body>p{font-size:.85rem;line-height:1.8}.usage-totals{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-top:1px solid var(--line);border-left:1px solid var(--line)}.usage-totals>div{padding:16px;border-right:1px solid var(--line);border-bottom:1px solid var(--line)}.usage-totals dt{font-size:.8rem;color:var(--muted)}.usage-totals dd{font-size:1.7rem;color:#002fa7;margin:8px 0 0;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.usage-runtime{padding:16px;background:#f7f7f8}.usage-entries{border-top:1px solid var(--line)}.usage-entries article{padding:20px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}.usage-entries header{display:flex;gap:16px;justify-content:space-between}.usage-entries small{display:block;color:var(--muted);margin-top:6px}.usage-entries dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;font-size:.8rem}.usage-entries dd{margin:8px 0 0}.usage-entries p{font-size:.75rem;color:var(--muted)}.usage-paging{display:flex;gap:12px;align-items:center;justify-content:flex-end;flex-wrap:wrap}.usage-paging span{margin-right:auto;font-size:.8rem}.usage-days{list-style:none;padding:0}.usage-days li{display:flex;gap:16px;flex-wrap:wrap;padding:12px 0;border-bottom:1px solid var(--line);font-size:.8rem}.usage-notice{padding:16px}.ai-usage .btn{min-height:44px}@media(max-width:700px){.usage-body,.usage-filter{padding:16px}.usage-totals{grid-template-columns:repeat(2,minmax(0,1fr))}.usage-totals>div{padding:12px}.usage-totals dd{font-size:1.4rem}.usage-entries dl{grid-template-columns:1fr}.usage-filter label{flex:1;min-width:0}.usage-filter>.btn{width:100%}.usage-entries header{flex-direction:column}.usage-paging span{width:100%}}</style>
