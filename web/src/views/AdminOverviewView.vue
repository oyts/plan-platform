<script setup lang="ts">
import {computed,onMounted,ref} from 'vue';import {api,apiMessage} from '@/api/client';import {adminNavigation} from '@/adminCenter';
import GrowthMetricsPanel from '@/components/GrowthMetricsPanel.vue';
import {isSimplePlanDesktop} from '@/pcPlanFields';
interface Overview{observedAt:string;members:number;enabledMembers:number;activeInvitations:number;queuedAi:number;runningAi:number;openFeedback:number}
const value=ref<Overview|null>(null),error=ref(''),busy=ref(false);
const desk=computed(isSimplePlanDesktop);
const entryGroups=[
  {title:'成员与反馈',links:[adminNavigation[1],adminNavigation[4]]},
  {title:'服务管理',links:[adminNavigation[2],adminNavigation[3]]},
];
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
<div v-if="desk" class="page pc-admin-home">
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
  <nav class="pc-admin-entry-panel" aria-labelledby="pc-admin-entry-title">
    <header class="pc-admin-section-head"><h2 id="pc-admin-entry-title">管理入口</h2></header>
    <div class="pc-admin-entry-groups">
      <section v-for="group in entryGroups" :key="group.title">
        <h3>{{group.title}}</h3>
        <div class="pc-admin-entry-grid">
          <router-link v-for="item in group.links" :key="item.path" :to="item.path">
            <strong>{{item.label}}</strong><span>{{item.description}}</span>
          </router-link>
        </div>
      </section>
    </div>
  </nav>
  <GrowthMetricsPanel/>
</div>
<div v-else class="page"><header class="page-head"><div><h1>管理总览</h1><p>这里只汇总账号与服务元数据，不读取成员的私人计划、对话或备份正文。</p></div><button class="btn" :disabled="busy" @click="load">刷新总览</button></header><p v-if="error" role="alert">{{error}}</p><p v-if="busy" role="status">正在读取管理摘要…</p>
<template v-if="value"><p class="helper-text">读取时间 {{new Date(value.observedAt).toLocaleString('zh-CN')}} · 当前快照，不代表历史趋势或活跃人数</p><dl class="admin-metrics"><div v-for="(label,key) in {members:'账号总数',enabledMembers:'启用账号',activeInvitations:'有效邀请',queuedAi:'AI等待请求',runningAi:'AI执行请求',openFeedback:'待处理反馈'}" :key="key"><dt>{{label}}</dt><dd>{{value[key]}}</dd></div></dl></template>
<GrowthMetricsPanel/><div class="admin-entries"><router-link v-for="item in adminNavigation.slice(1)" :key="item.path" :to="item.path"><h2>{{item.label}}</h2><p>{{item.description}}</p></router-link></div></div></template>
<style scoped>
.page.pc-admin-home{display:block;max-width:1320px;padding:16px clamp(12px,2vw,26px) 36px}
.pc-admin-heading,.pc-admin-summary,.pc-admin-entry-panel{background:var(--paper);border:1px solid var(--line);border-radius:8px;margin-block-end:10px}
.pc-admin-heading,.pc-admin-section-head{display:flex;align-items:center;justify-content:space-between;gap:5px 12px;flex-wrap:wrap;padding:8px 12px}
.pc-admin-heading h1{font-size:1.45rem;margin:0}
.pc-admin-heading p,.pc-admin-section-head p{font-size:.82rem;color:var(--muted);margin:3px 0 0}
.pc-admin-heading .btn{min-height:34px;padding:5px 9px}
.pc-admin-section-head h2{font-size:1rem;margin:0}
.pc-admin-section-head time,.pc-admin-metric-grid dd{font-variant-numeric:tabular-nums}
.pc-admin-metric-grid,.pc-admin-entry-groups{display:grid;border-block-start:1px solid var(--line)}
.pc-admin-metric-grid{grid-template-columns:repeat(4,minmax(0,1fr))}
.pc-admin-metric-grid>section,.pc-admin-entry-groups>section{min-width:0;padding:8px 12px}
.pc-admin-metric-grid>section+section,.pc-admin-entry-groups>section+section{border-inline-start:1px solid var(--line)}
.pc-admin-metric-grid h3,.pc-admin-entry-groups h3{margin:0 0 5px;font-size:.87rem}
.pc-admin-metric-grid dl{display:flex;gap:6px 14px;flex-wrap:wrap;margin:0}
.pc-admin-metric-grid dt{font-size:.75rem;color:var(--muted)}
.pc-admin-metric-grid dd{color:var(--blue);font-size:1.5rem;margin:1px 0 0;line-height:1.2;font-weight:700}
.pc-admin-summary-error{margin:0 12px 10px}
.pc-admin-entry-groups{grid-template-columns:repeat(2,minmax(0,1fr))}
.pc-admin-entry-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.pc-admin-entry-grid a{display:grid;gap:3px;min-width:0;padding:7px 8px;border:1px solid var(--line);border-radius:6px;text-decoration:none;color:var(--ink)}
.pc-admin-entry-grid a:hover,.pc-admin-entry-grid a:focus-visible{color:var(--blue);border-color:var(--blue);background:var(--blue-soft)}
.pc-admin-entry-grid strong{font-size:.86rem;overflow-wrap:anywhere}
.pc-admin-entry-grid span{color:var(--muted);font-size:.75rem;overflow-wrap:anywhere}
.pc-admin-home :deep(.metrics){margin-block-start:12px}
@media(max-width:680px){
  /* The homepage already exposes all four destinations; keep the navigation on subpages. */
  :global(.admin-body:has(>.admin-content>.pc-admin-home)>.admin-nav){display:none}
  .pc-admin-metric-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .pc-admin-metric-grid>section:nth-child(odd){border-inline-start:0}
  .pc-admin-metric-grid>section:nth-child(n+3){border-block-start:1px solid var(--line)}
  .pc-admin-entry-groups{grid-template-columns:minmax(0,1fr)}
  .pc-admin-entry-groups>section+section{border-inline-start:0;border-block-start:1px solid var(--line)}
}
</style>
<style scoped>.page-head p{margin:16px 0 0;color:var(--muted)}.admin-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin:28px 0;border-top:1px solid var(--line);border-left:1px solid var(--line);background:#fff}.admin-metrics>div{padding:24px;border-bottom:1px solid var(--line);border-right:1px solid var(--line)}dt{font-size:.85rem;color:var(--muted)}dd{margin:12px 0 0;color:#002fa7;font-size:2.4rem;font-weight:700;font-variant-numeric:tabular-nums}.admin-entries{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px}.admin-entries a{padding:24px;background:#fff;border:1px solid var(--line);text-decoration:none;color:var(--ink)}.admin-entries h2{font-size:1.2rem}.admin-entries p{font-size:.85rem;color:var(--muted);margin:0}@media(max-width:700px){.admin-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.admin-metrics>div{padding:16px}.admin-entries{grid-template-columns:1fr;gap:12px}.page-head{gap:16px;align-items:start}}</style>
