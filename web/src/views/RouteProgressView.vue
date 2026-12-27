<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { api, apiMessage } from '@/api/client';
import { compactRouteDuration as compactDuration, routeDuration, routeSummary } from '@/routeProgress';
import type { Mainline } from '@/types';
import { usesAndroidPilotLayout, usesWebPilotLayout, usesWorkspaceLayout } from '@/workspaceLayout';
import { provideStarboundFields } from '@/ui-foundation/starboundFields';
const lines = ref<Mainline[]>([]); const error = ref(''); const summary = computed(() => routeSummary(lines.value));
const desk = computed(() => usesWorkspaceLayout() || usesAndroidPilotLayout('/route-progress'));
const starLayout = provideStarboundFields(() => usesAndroidPilotLayout('/route-progress') || usesWebPilotLayout('/route-progress'));
const completedRoutes = computed(() => lines.value.filter(line => line.total > 0 && line.completed === line.total).length);
const loading = ref(true), readingCache = ref(false), page = ref(1), pageSize = 5;
const pageCount = computed(() => Math.max(1, Math.ceil(lines.value.length / pageSize)));
const rows = computed(() => lines.value.slice((page.value - 1) * pageSize, page.value * pageSize)
  .map(line => ({ line, seconds: routeSummary([line]).seconds })));
function progressPercent(completed: number, total: number) {
  if (!total) return '';
  return `${completed >= total ? 100 : Math.min(99, Math.round(completed / total * 100))}%`;
}
let reading = false;
async function load() {
  if (reading) return;
  reading = true; loading.value = true; error.value = '';
  try {
    const response = await api.get<Mainline[]>('/mainlines');
    if (!Array.isArray(response.data)) throw new Error('未能读取路线进展，请重试。');
    lines.value = response.data;
    readingCache.value = Boolean(response.headers['x-plan-local-cache']);
    page.value = Math.min(page.value, pageCount.value);
  } catch (e) { error.value = apiMessage(e); }
  finally { reading = false; loading.value = false; }
}
onMounted(load);
</script>
<template><div class="page route-progress-page" :class="{'pc-route-progress':desk,'route-progress--star':starLayout}">
  <template v-if="desk">
    <header class="page-head">
      <div><h1>路线进展</h1><p>查看各条目标路线的完成进度和累计投入。</p></div>
    </header>
    <p v-if="loading" class="pc-progress-message" role="status">正在读取路线进展…</p>
    <section v-else-if="error" class="pc-progress-message" aria-label="路线进展读取失败">
      <p class="error-text" role="alert">{{ error }}</p>
      <button class="btn" type="button" @click="load">重新读取路线</button>
    </section>
    <template v-else>
      <p v-if="readingCache" class="helper-text" role="status">正在查看本机缓存，路线进展可能尚未更新。</p>
      <section v-if="!lines.length" class="pc-progress-message" aria-labelledby="route-progress-empty">
        <h2 id="route-progress-empty">{{ readingCache ? '缓存中没有目标路线' : '还没有目标路线' }}</h2>
        <router-link v-if="!readingCache" class="btn" to="/mainlines">管理目标路线</router-link>
      </section>
      <template v-else>
        <dl class="pc-progress-summary" aria-label="进展概览">
          <div class="pc-progress-route-total"><dt>目标路线</dt><dd>{{ summary.routes }}</dd><dd class="pc-progress-route-finished">已完成 {{ completedRoutes }} 条</dd></div>
          <div>
            <dt>完成步骤</dt>
            <dd class="pc-progress-steps">
              <span class="pc-progress-count"><span>{{ summary.completed }} / {{ summary.total }}</span><strong v-if="summary.total">{{ progressPercent(summary.completed, summary.total) }}</strong></span>
              <progress v-if="summary.total" :value="summary.completed" :max="summary.total" aria-label="总体完成进度"/>
              <small v-else>尚未添加步骤</small>
            </dd>
          </div>
          <div><dt>已记录投入</dt><dd>{{ compactDuration(summary.seconds) }}</dd></div>
        </dl>
        <section class="pc-progress-list" aria-labelledby="route-progress-list">
          <header class="pc-progress-list-head">
            <h2 id="route-progress-list">各路线进度</h2>
            <nav v-if="pageCount > 1" aria-label="各路线进度分页">
              <button class="btn" type="button" :disabled="page === 1" @click="page--">上一页</button>
              <span role="status">{{ page }} / {{ pageCount }} 页</span>
              <button class="btn" type="button" :disabled="page === pageCount" @click="page++">下一页</button>
            </nav>
          </header>
          <div class="pc-progress-column-head" aria-hidden="true"><span>路线名称</span><span>完成步骤</span><span>已记录投入</span><span></span></div>
          <article v-for="{line, seconds} in rows" :key="line.id" class="pc-progress-row">
            <h3 :title="line.name"><i :style="{background:line.color}" aria-hidden="true"/><span>{{ line.name }}</span></h3>
            <div class="pc-progress-steps">
              <span v-if="line.total" class="pc-progress-count"><span>{{ line.completed }} / {{ line.total }} 步骤</span><strong>{{ progressPercent(line.completed, line.total) }}</strong></span>
              <span v-else>尚未添加步骤</span>
              <progress v-if="line.total" :value="line.completed" :max="line.total" :aria-label="`${line.name}完成进度`"/>
            </div>
            <span class="pc-progress-time"><span class="pc-progress-time-label">投入 </span>{{ compactDuration(seconds) }}</span>
            <router-link class="btn" :aria-label="`查看路线：${line.name}`" :to="{path:'/mainlines',query:{line:line.id}}">查看路线</router-link>
          </article>
        </section>
        <p class="helper-text">计时暂停或完成后，累计投入才会更新。</p>
      </template>
    </template>
  </template>
  <template v-else>
  <header class="page-head"><div><h1>路线进展</h1><p>只统计目标路线，不包含周期计划任务，也不计算每日达标率。</p></div></header>
  <p v-if="error" class="error-text" role="alert">{{ error }}</p>
  <section class="stats-metric-grid"><article class="metric"><span>目标路线</span><strong>{{ summary.routes }}</strong></article><article class="metric"><span>完成步骤</span><strong>{{ summary.completed }} / {{ summary.total }}</strong></article><article class="metric"><span>已记录投入</span><strong>{{ routeDuration(summary.seconds) }}</strong></article></section>
  <section class="section"><header class="section-title"><h2>各路线进度</h2></header><article v-for="line in lines" :key="line.id" class="route-card"><div><h2>{{ line.name }}</h2><p>{{ line.completed }} / {{ line.total }} 步骤 · {{ routeDuration(routeSummary([line]).seconds) }}</p><progress :value="line.completed" :max="Math.max(1, line.total)" :aria-label="`${line.name}完成进度`"/></div><router-link class="btn" :to="{path:'/mainlines',query:{line:line.id}}">查看路线</router-link></article><p v-if="!lines.length && !error" class="empty">创建目标路线并添加步骤后，这里会显示推进情况。</p></section>
  <p class="helper-text">投入时间为服务器已累计记录的时长；正在运行的计时在暂停或完成后计入。不设结束日期，不因间隔较长而扣减进度。</p>
  </template>
</div></template>
<style scoped>
.pc-route-progress .page-head { margin: 0; padding: 10px 12px; }
.pc-route-progress .page-head h1 { font-size: 1.27rem; }
.pc-route-progress .page-head p, .pc-route-progress > .helper-text { margin: 4px 0 0; }
.pc-progress-message, .pc-progress-summary, .pc-progress-list { margin: 0; border: 1px solid var(--line); border-radius: 8px; background: var(--paper); }
.pc-progress-message { display: grid; justify-items: start; gap: 8px; padding: 14px; }
.pc-progress-summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.pc-progress-summary + .pc-progress-list { margin-block-start: 12px; }
.pc-progress-summary > div { padding: 10px 14px; min-width: 0; }
.pc-progress-summary > div + div { border-inline-start: 1px solid var(--line); }
.pc-progress-summary dt { color: var(--muted); font-size: .82rem; }
.pc-progress-summary dd { margin: 3px 0 0; font-size: 1.18rem; font-weight: 700; font-variant-numeric: tabular-nums; }
.pc-progress-route-total dd:first-of-type { font-size: 1.9rem; line-height: 1.12; color: var(--blue); }
.pc-progress-route-total dd.pc-progress-route-finished { font-size: .8rem; font-weight: 500; color: var(--muted); }
.pc-progress-list-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 12px; }
.pc-progress-list-head h2, .pc-progress-message h2 { margin: 0; font-size: 1rem; }
.pc-progress-list-head nav { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; color: var(--muted); font-size: .83rem; }
.pc-route-progress .btn { min-height: 32px; min-width: 0; display: inline-flex; align-items: center; justify-content: center; padding: 4px 9px; text-align: center; text-decoration: none; }
.pc-progress-column-head, .pc-progress-row { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) minmax(6.8rem, .75fr) 6rem; align-items: center; gap: 12px; padding: 8px 12px; border-block-start: 1px solid var(--line); font-variant-numeric: tabular-nums; }
.pc-progress-column-head { background: var(--canvas); color: var(--muted); font-size: .78rem; }
.pc-progress-row h3 { display: flex; align-items: baseline; gap: 8px; margin: 0; min-width: 0; overflow-wrap: anywhere; font-size: .94rem; }
.pc-progress-row h3 span { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.pc-progress-row i { flex: 0 0 4px; height: 12px; border-radius: 2px; }
.pc-progress-steps { display: grid; gap: 4px; color: var(--ink); font-size: .85rem; }
.pc-progress-count { display: flex; align-items: baseline; justify-content: space-between; gap: 2px 6px; flex-wrap: wrap; }
.pc-progress-count strong { color: var(--blue); font-size: .82rem; white-space: nowrap; }
.pc-progress-steps small { color: var(--muted); font-size: .78rem; font-weight: normal; }
.pc-progress-steps progress { appearance: none; border: 0; width: 100%; height: 11px; border-radius: 8px; background: var(--blue-soft); }
.pc-progress-steps progress::-webkit-progress-bar { background: var(--blue-soft); border-radius: inherit; }
.pc-progress-steps progress::-webkit-progress-value { background: var(--blue); border-radius: inherit; }
.pc-progress-steps progress::-moz-progress-bar { background: var(--blue); border-radius: inherit; }
.pc-progress-time { font-size: .85rem; white-space: nowrap; }
.pc-progress-time-label { display: none; }
.route-progress--star .pc-progress-summary, .route-progress--star .pc-progress-list { border-color:#d9cbe8; }
.route-progress--star .pc-progress-route-total { position:relative; isolation:isolate; }
.route-progress--star .pc-progress-route-total::after {
  content:""; position:absolute; z-index:-1; pointer-events:none; inset:auto 8px 6px auto; width:clamp(32px,10vw,72px); aspect-ratio:1;
  background:linear-gradient(135deg,#c45e82 0 49%,#536da8 51%); opacity:.48;
  mask:url('../ui-foundation/motifs/dual-trails.svg') center/contain no-repeat;
}
.route-progress--star .pc-progress-summary div:nth-child(2) dt::before {
  content:""; display:inline-block; width:16px; height:16px; margin-inline-end:4px; vertical-align:-3px; background:#315895;
  mask:url('../ui-foundation/motifs/feather.svg') center/contain no-repeat;
}
.route-progress--star .pc-progress-count strong { color:#513280; }
.route-progress--star .pc-progress-steps progress { background:#e9def3; }
.route-progress--star .pc-progress-steps progress::-webkit-progress-bar { background:#e9def3; }
.route-progress--star .pc-progress-steps progress::-webkit-progress-value { background:linear-gradient(to bottom,#a3456c 0 45%,#f9f5fc 45% 55%,#405c9e 55%); }
.route-progress--star .pc-progress-steps progress::-moz-progress-bar { background:linear-gradient(to bottom,#a3456c 0 45%,#f9f5fc 45% 55%,#405c9e 55%); }
@media (max-width: 800px) {
  .pc-progress-column-head { display: none; }
  .pc-progress-row { grid-template-columns: minmax(0, 1fr) minmax(6rem, auto); gap: 7px 12px; }
  .pc-progress-time-label { display: inline; }
}
@media (max-width: 430px) {
  .pc-progress-summary > div { padding: 8px; }
  .pc-progress-summary dd { font-size: .95rem; }
  .pc-progress-route-total dd:first-of-type { font-size: 1.5rem; }
}
@media (max-width: 340px) {
  .pc-progress-row { grid-template-columns: minmax(0, 1fr); }
  .pc-progress-row .btn { justify-self: start; }
}
</style>
