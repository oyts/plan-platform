<script setup lang="ts">
import {computed, reactive, ref, watch} from 'vue';
import {useRoute} from 'vue-router';
import AiRuntimePanel from '@/components/AiRuntimePanel.vue';
import AiQuotaPanel from '@/components/AiQuotaPanel.vue';
import AiUsagePanel from '@/components/AiUsagePanel.vue';
import { usesAdminWorkspaceLayout } from '@/workspaceLayout';
import { useStarboundFields } from '@/ui-foundation/starboundFields';
const compact=computed(usesAdminWorkspaceLayout);
const starSurfaces=useStarboundFields();
const sections=[{key:'runtime',label:'运行策略'},{key:'quota',label:'成员额度'},{key:'usage',label:'用量查询'}] as const;
type Panel=typeof sections[number]['key'];
const route=useRoute(),current=ref<Panel>('runtime'),visited=reactive<Record<Panel,boolean>>({runtime:false,quota:false,usage:false});
function show(key:Panel){visited[key]=true;current.value=key;}
watch([compact,()=>route.query.section],([desktop,section])=>{
  if(desktop)show(sections.find(item=>item.key===section)?.key??'runtime');
},{immediate:true});
</script>
<template>
  <div class="page" :class="{'pc-admin-ai':compact,'pc-admin-ai--star':starSurfaces}">
    <header :class="compact?'ai-workspace-heading':'page-head'"><div><h1>AI资源与用量</h1><p>{{compact?'调整运行参数和成员每日额度，查看请求用量。':'运行策略、每日次数和用量分开管理；不会读取成员的对话正文或改变模型密钥。'}}</p></div></header>
    <nav v-if="compact" class="ai-workspace-nav" aria-label="AI 管理功能"><button v-for="section in sections" :key="section.key" type="button" class="btn" :aria-pressed="current===section.key" @click="show(section.key)">{{section.label}}</button></nav>
    <AiRuntimePanel v-if="!compact||visited.runtime" v-show="!compact||current==='runtime'" :compact="compact"/>
    <AiQuotaPanel v-if="!compact||visited.quota" v-show="!compact||current==='quota'" :compact="compact"/>
    <AiUsagePanel v-if="!compact||visited.usage" v-show="!compact||current==='usage'" :compact="compact"/>
  </div>
</template>
<style scoped>
.pc-admin-ai{display:grid;align-content:start;gap:12px;min-width:0}.ai-workspace-heading{padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:var(--paper)}.ai-workspace-heading h1{margin:0;font-size:1.4rem}.ai-workspace-heading p{margin:4px 0 0;color:var(--muted);font-size:.8rem}.ai-workspace-nav{display:flex;flex-wrap:wrap;gap:8px}.ai-workspace-nav .btn[aria-pressed=true]{border-color:var(--blue);color:var(--blue);background:var(--blue-soft);font-weight:700}
.pc-admin-ai--star{
 --admin-ai-star-band:#f5edf8;--admin-ai-star-border:#d6c6e4;--admin-ai-star-ink:#513280;--admin-ai-star-accent:#533487;
}
.pc-admin-ai--star .ai-workspace-heading{
 border:1px solid var(--admin-ai-star-border);border-inline-start:3px solid #bc465b;
 background:linear-gradient(115deg,#faf0f4,var(--admin-ai-star-band));
}
.pc-admin-ai--star h1,
.pc-admin-ai--star :deep(:is(.pc-runtime,.pc-quota,.pc-usage) :is(h2,h3)){color:var(--admin-ai-star-ink)}
.pc-admin-ai--star :deep(:is(.pc-runtime,.pc-quota,.pc-usage,.runtime-preview,.runtime-field-group,.quota-cards>article,.usage-day-summary,.usage-entries>article,.date-value-trend)){border-color:var(--admin-ai-star-border)}
.pc-admin-ai--star :deep(:is(.runtime-preview,.pc-quota-tools,.usage-filter,.usage-recent-filter)){
 background:var(--admin-ai-star-band);border:1px solid var(--admin-ai-star-border);border-radius:8px;
}
.pc-admin-ai--star :deep(:is(.pc-quota-tools,.usage-filter,.usage-recent-filter)){padding:8px 10px}
.pc-admin-ai--star :deep(:is(.usage-daily-board,.usage-totals>div:first-child)){background:var(--admin-ai-star-band);border-color:var(--admin-ai-star-border)}
.pc-admin-ai--star :deep(.usage-totals dd){color:var(--admin-ai-star-ink)}
.pc-admin-ai--star :deep(.usage-daily-board .trend svg rect){fill:var(--admin-ai-star-accent)}
.pc-admin-ai--star :deep(:is(.quota-table,.usage-day-summary,.date-value-trend) th){background:var(--admin-ai-star-band)}
.pc-admin-ai--star :deep(:is(.usage-entries>article,.usage-day-summary tbody>tr):nth-child(even)){background:#faf5fc}
.pc-admin-ai--star :deep(:is(.quota-audit,.pc-runtime-history,.runtime-limits,.usage-method,.date-value-trend,.usage-entries details)>summary){color:var(--admin-ai-star-ink)}
.pc-admin-ai--star :deep(:is(.quota-audit,.pc-runtime-history,.runtime-limits,.usage-method,.date-value-trend,.usage-entries details):is([open],:hover)>summary){background:var(--admin-ai-star-band)}
.pc-admin-ai--star :deep(.pc-quota .sheet-header){background:var(--admin-ai-star-band);border-color:var(--admin-ai-star-border)}
.pc-admin-ai--star :deep(.btn:not(.primary,.danger,:disabled,[aria-pressed=true])){background:var(--paper);color:var(--admin-ai-star-ink);border-color:var(--admin-ai-star-border)}
.pc-admin-ai--star :deep(.btn:not(.primary,.danger,:disabled,[aria-pressed=true]):hover){background:var(--admin-ai-star-band);border-color:var(--admin-ai-star-ink)}
.pc-admin-ai--star .ai-workspace-nav .btn[aria-pressed=true],
.pc-admin-ai--star :deep(.btn.primary:not(.danger,:disabled)){background:var(--admin-ai-star-accent);border-color:var(--admin-ai-star-accent);color:#fff}
.pc-admin-ai--star .ai-workspace-nav .btn[aria-pressed=true]:hover,
.pc-admin-ai--star :deep(.btn.primary:not(.danger,:disabled):hover){background:#43276f;border-color:#43276f}
.pc-admin-ai--star :deep(:is(button,a,input,summary):focus-visible){outline:2px solid #2557bd;outline-offset:2px}
.pc-admin-ai--star :deep(.date-value-trend>summary:focus-visible){outline-offset:-3px}
</style>
