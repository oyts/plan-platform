<script setup lang="ts">
import {computed, reactive, ref, watch} from 'vue';
import {useRoute} from 'vue-router';
import AiRuntimePanel from '@/components/AiRuntimePanel.vue';
import AiQuotaPanel from '@/components/AiQuotaPanel.vue';
import AiUsagePanel from '@/components/AiUsagePanel.vue';
import {isSimplePlanDesktop} from '@/pcPlanFields';
const compact=computed(isSimplePlanDesktop);
const sections=[{key:'runtime',label:'运行策略'},{key:'quota',label:'成员额度'},{key:'usage',label:'用量查询'}] as const;
type Panel=typeof sections[number]['key'];
const route=useRoute(),current=ref<Panel>('runtime'),visited=reactive<Record<Panel,boolean>>({runtime:false,quota:false,usage:false});
function show(key:Panel){visited[key]=true;current.value=key;}
watch([compact,()=>route.query.section],([desktop,section])=>{
  if(desktop)show(sections.find(item=>item.key===section)?.key??'runtime');
},{immediate:true});
</script>
<template>
  <div class="page" :class="{'pc-admin-ai':compact}">
    <header :class="compact?'ai-workspace-heading':'page-head'"><div><h1>AI资源与用量</h1><p>{{compact?'调整运行参数和成员每日额度，查看请求用量。':'运行策略、每日次数和用量分开管理；不会读取成员的对话正文或改变模型密钥。'}}</p></div></header>
    <nav v-if="compact" class="ai-workspace-nav" aria-label="AI 管理功能"><button v-for="section in sections" :key="section.key" type="button" class="btn" :aria-pressed="current===section.key" @click="show(section.key)">{{section.label}}</button></nav>
    <AiRuntimePanel v-if="!compact||visited.runtime" v-show="!compact||current==='runtime'" :compact="compact"/>
    <AiQuotaPanel v-if="!compact||visited.quota" v-show="!compact||current==='quota'" :compact="compact"/>
    <AiUsagePanel v-if="!compact||visited.usage" v-show="!compact||current==='usage'" :compact="compact"/>
  </div>
</template>
<style scoped>
.pc-admin-ai{display:grid;align-content:start;gap:12px;min-width:0}.ai-workspace-heading{padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:var(--paper)}.ai-workspace-heading h1{margin:0;font-size:1.4rem}.ai-workspace-heading p{margin:4px 0 0;color:var(--muted);font-size:.8rem}.ai-workspace-nav{display:flex;flex-wrap:wrap;gap:8px}.ai-workspace-nav .btn[aria-pressed=true]{border-color:var(--blue);color:var(--blue);background:var(--blue-soft);font-weight:700}
</style>
