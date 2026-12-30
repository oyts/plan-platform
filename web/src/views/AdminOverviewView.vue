<script setup lang="ts">
import {computed,onMounted,ref} from 'vue';import {api,apiMessage} from '@/api/client';import {adminNavigation} from '@/adminCenter';
import GrowthMetricsPanel from '@/components/GrowthMetricsPanel.vue';
import { usesAdminWorkspaceLayout } from '@/workspaceLayout';
import { useStarboundFields } from '@/ui-foundation/starboundFields';
interface Overview{observedAt:string;members:number;enabledMembers:number;activeInvitations:number;queuedAi:number;runningAi:number;openFeedback:number}
const value=ref<Overview|null>(null),error=ref(''),busy=ref(false);
const desk=computed(usesAdminWorkspaceLayout);
const starSurfaces=useStarboundFields();
async function load(){
  if(busy.value)return;
  busy.value=true;error.value='';
  try{value.value=(await api.get<Overview>('/admin/overview')).data;}
  catch(e){error.value=apiMessage(e);value.value=null;}
  finally{busy.value=false;}
}
onMounted(load);
</script>
<template>
<div v-if="desk" class="page pc-admin-home" :class="{'pc-admin-home--star':starSurfaces}">
  <header class="pc-admin-heading">
    <div><h1>管理总览</h1><p>汇总账号和服务状态。成员的私人计划、对话与备份内容保持私密。</p></div>
    <button class="btn" type="button" :disabled="busy" @click="load">{{error ? '重新读取总览' : '刷新总览'}}</button>
  </header>
  <section class="pc-admin-summary" aria-labelledby="pc-admin-summary-title">
    <header class="pc-admin-section-head">
      <h2 id="pc-admin-summary-title">当前概况</h2>
      <p v-if="busy" role="status">{{value ? '正在刷新管理摘要…' : '正在读取管理摘要…'}}</p>
      <p v-else-if="value">读取时间 <time :datetime="value.observedAt">{{new Date(value.observedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}}</time>（北京时间）</p>
    </header>
    <p v-if="error" class="pc-admin-summary-error error-text" role="alert">未能读取管理摘要：{{error}}</p>
    <div v-if="value" class="pc-admin-metric-grid">
      <section aria-labelledby="pc-admin-accounts">
        <h3 id="pc-admin-accounts">账号</h3>
        <dl><div><dt>账号总数</dt><dd>{{value.members}}</dd></div><div><dt>启用账号</dt><dd>{{value.enabledMembers}}</dd></div></dl>
      </section>
      <section aria-labelledby="pc-admin-invites">
        <h3 id="pc-admin-invites">邀请</h3><dl><div><dt>有效邀请</dt><dd>{{value.activeInvitations}}</dd></div></dl>
      </section>
      <section aria-labelledby="pc-admin-ai">
        <h3 id="pc-admin-ai">AI 请求</h3>
        <dl><div><dt>等待中</dt><dd>{{value.queuedAi}}</dd></div><div><dt>执行中</dt><dd>{{value.runningAi}}</dd></div></dl>
      </section>
      <section aria-labelledby="pc-admin-feedback">
        <h3 id="pc-admin-feedback">反馈</h3><dl><div><dt>待处理反馈</dt><dd>{{value.openFeedback}}</dd></div></dl>
      </section>
    </div>
  </section>
  <section v-if="value && !busy" class="pc-admin-actions" aria-labelledby="pc-admin-actions-title">
    <h2 id="pc-admin-actions-title">当前事项</h2>
    <div v-if="value.openFeedback || value.queuedAi || value.runningAi" class="pc-admin-action-links">
      <router-link v-if="value.openFeedback" class="btn" to="/admin/feedback">处理反馈 <strong>{{value.openFeedback}} 条</strong></router-link>
      <router-link v-if="value.queuedAi || value.runningAi" class="btn" :to="{path:'/admin/ai',query:{section:'usage'}}">查看 AI 请求 <strong>{{value.queuedAi}} 等待 · {{value.runningAi}} 执行</strong></router-link>
    </div>
    <p v-else>当前没有待处理反馈或正在等待、执行的 AI 请求。</p>
  </section>
  <GrowthMetricsPanel compact/>
</div>
<div v-else class="page"><header class="page-head"><div><h1>管理总览</h1><p>这里只汇总账号与服务元数据，不读取成员的私人计划、对话或备份正文。</p></div><button class="btn" :disabled="busy" @click="load">刷新总览</button></header><p v-if="error" role="alert">{{error}}</p><p v-if="busy" role="status">正在读取管理摘要…</p>
<template v-if="value"><p class="helper-text">读取时间 {{new Date(value.observedAt).toLocaleString('zh-CN')}} · 当前快照，不代表历史趋势或活跃人数</p><dl class="admin-metrics"><div v-for="(label,key) in {members:'账号总数',enabledMembers:'启用账号',activeInvitations:'有效邀请',queuedAi:'AI等待请求',runningAi:'AI执行请求',openFeedback:'待处理反馈'}" :key="key"><dt>{{label}}</dt><dd>{{value[key]}}</dd></div></dl></template>
<GrowthMetricsPanel/><div class="admin-entries"><router-link v-for="item in adminNavigation.slice(1)" :key="item.path" :to="item.path"><h2>{{item.label}}</h2><p>{{item.description}}</p></router-link></div></div></template>
<style scoped>
.page.pc-admin-home{display:block;max-width:1320px;padding:16px clamp(12px,2vw,26px) 36px}
.pc-admin-heading,.pc-admin-summary,.pc-admin-actions{background:var(--paper);border:1px solid var(--line);border-radius:8px;margin-block-end:8px}
.pc-admin-heading,.pc-admin-section-head,.pc-admin-actions{display:flex;align-items:center;justify-content:space-between;gap:4px 10px;flex-wrap:wrap;padding:6px 10px}
.pc-admin-heading h1{font-size:1.45rem;margin:0}
.pc-admin-heading p,.pc-admin-section-head p{font-size:.82rem;color:var(--muted);margin:3px 0 0}
.pc-admin-heading .btn{min-height:34px;padding:5px 9px}
.pc-admin-section-head h2,.pc-admin-actions h2{font-size:.94rem;margin:0}
.pc-admin-section-head time,.pc-admin-metric-grid dd{font-variant-numeric:tabular-nums}
.pc-admin-metric-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-block-start:1px solid var(--line)}
.pc-admin-metric-grid>section{min-width:0;padding:6px 10px}
.pc-admin-metric-grid>section+section{border-inline-start:1px solid var(--line)}
.pc-admin-metric-grid h3{margin:0 0 3px;color:var(--muted);font-size:.82rem}
.pc-admin-metric-grid dl{display:flex;gap:6px 14px;flex-wrap:wrap;margin:0}
.pc-admin-metric-grid dt{font-size:.75rem;color:var(--muted)}
.pc-admin-metric-grid dd{color:var(--blue);font-size:1.55rem;margin:0;line-height:1.1;font-weight:750}
.pc-admin-summary-error{margin:0 12px 10px}
.pc-admin-actions p{margin:0;color:var(--muted);font-size:.82rem}
.pc-admin-action-links{display:flex;flex-wrap:wrap;align-items:center;gap:5px}
.pc-admin-action-links a{display:inline-flex;align-items:center;gap:5px;min-height:32px;padding:4px 8px;text-decoration:none}
.pc-admin-action-links strong{font-variant-numeric:tabular-nums}
.pc-admin-home--star{
 --admin-star-band:#f5edf8;--admin-star-border:#d6c6e4;--admin-star-ink:#513280;--admin-star-accent:#533487;
}
.pc-admin-home--star .pc-admin-heading{
 padding:10px 13px;border:1px solid var(--admin-star-border);border-inline-start:3px solid #bc465b;
 border-radius:10px;background:linear-gradient(115deg,#faf0f4,var(--admin-star-band));
}
.pc-admin-home--star :is(h1,h2,.pc-admin-metric-grid dd){color:var(--admin-star-ink)}
.pc-admin-home--star :is(.pc-admin-summary,.pc-admin-actions),
.pc-admin-home--star :deep(.metrics-compact){border:1px solid var(--admin-star-border);border-radius:10px}
.pc-admin-home--star :is(.pc-admin-metric-grid,.pc-admin-metric-grid>section){border-color:var(--admin-star-border)}
.pc-admin-home--star :deep(.metrics-compact .metric-controls){
 padding:8px 10px;border:1px solid var(--admin-star-border);border-radius:8px;background:var(--admin-star-band);
}
.pc-admin-home--star :deep(.metrics-compact :is(h2,h3,dd,summary)){color:var(--admin-star-ink)}
.pc-admin-home--star :deep(.metrics-compact :is(dl,dl>div,.trend,.date-value-trend,.date-value-trend th,.date-value-trend td,.date-value-trend>summary)){border-color:var(--admin-star-border)}
.pc-admin-home--star :deep(.metrics-compact :is(.date-value-trend th,.date-value-trend[open]>summary,.date-value-trend>summary:hover)){background:var(--admin-star-band)}
.pc-admin-home--star :deep(.metrics-compact .trend svg rect){fill:#654096}
.pc-admin-home--star :deep(.btn:not(.primary,.danger,:disabled,[aria-pressed=true])){background:var(--paper);color:var(--admin-star-ink);border-color:var(--admin-star-border)}
.pc-admin-home--star :deep(.btn:not(.primary,.danger,:disabled,[aria-pressed=true]):hover){background:var(--admin-star-band);border-color:var(--admin-star-ink)}
.pc-admin-home--star :deep(.metrics-compact .metric-controls :is(.btn[aria-pressed=true],.btn.primary:not(:disabled))){background:var(--admin-star-accent);border-color:var(--admin-star-accent);color:#fff}
.pc-admin-home--star :deep(.metrics-compact .metric-controls :is(.btn[aria-pressed=true],.btn.primary):hover:not(:disabled)){background:#43276f;border-color:#43276f}
.pc-admin-home--star :deep(:is(button,a,summary):focus-visible){outline:2px solid #2557bd;outline-offset:2px}
.pc-admin-home--star :deep(.date-value-trend>summary:focus-visible){outline-offset:-3px}
@media(max-width:680px){
  .pc-admin-metric-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .pc-admin-metric-grid>section:nth-child(odd){border-inline-start:0}
  .pc-admin-metric-grid>section:nth-child(n+3){border-block-start:1px solid var(--line)}
}
</style>
<style scoped>.page-head p{margin:16px 0 0;color:var(--muted)}.admin-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin:28px 0;border-top:1px solid var(--line);border-left:1px solid var(--line);background:#fff}.admin-metrics>div{padding:24px;border-bottom:1px solid var(--line);border-right:1px solid var(--line)}dt{font-size:.85rem;color:var(--muted)}dd{margin:12px 0 0;color:#002fa7;font-size:2.4rem;font-weight:700;font-variant-numeric:tabular-nums}.admin-entries{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px}.admin-entries a{padding:24px;background:#fff;border:1px solid var(--line);text-decoration:none;color:var(--ink)}.admin-entries h2{font-size:1.2rem}.admin-entries p{font-size:.85rem;color:var(--muted);margin:0}@media(max-width:700px){.admin-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.admin-metrics>div{padding:16px}.admin-entries{grid-template-columns:1fr;gap:12px}.page-head{gap:16px;align-items:start}}</style>
