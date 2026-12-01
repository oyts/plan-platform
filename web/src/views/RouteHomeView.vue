<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { api, apiMessage } from '@/api/client';
import { nextRouteItem, routeDuration, routeStatus } from '@/routeProgress';
import type { Mainline } from '@/types';
import { isSimplePlanDesktop } from '@/pcPlanFields';
const lines = ref<Mainline[]>([]); const error = ref(''); const loading = ref(true);
const desk=computed(isSimplePlanDesktop), readingCache=ref(false), page=ref(1), pageSize=5;
const choices=computed(()=>lines.value.map(line=>{
  const next=nextRouteItem(line);
  const state=line.paused?'路线已暂停':!line.total?'尚未拆分步骤':line.completed===line.total?'路线已完成':next?
    next.status==='RUNNING'?'正在进行':next.status==='PAUSED'?'步骤已暂停':'可以推进':'等待前置步骤';
  return {line,next,state,to:{path:'/mainlines',query:{line:line.id}}};
}));
const featured=computed(()=>choices.value.find(row=>row.next?.status==='RUNNING')??choices.value.find(row=>row.next));
const remaining=computed(()=>choices.value.filter(row=>row!==featured.value));
const totalPages=computed(()=>Math.max(1,Math.ceil(remaining.value.length/pageSize)));
const routePage=computed(()=>remaining.value.slice((page.value-1)*pageSize,page.value*pageSize));
function changePage(delta:number){page.value=Math.min(totalPages.value,Math.max(1,page.value+delta));}
let reading=false;
async function load(){
  if(reading)return;reading=true;loading.value=true;error.value='';
  try{
    const response=await api.get<Mainline[]>('/mainlines');
    if(!Array.isArray(response.data))throw new Error('未能读取路线列表，请重试。');
    lines.value=response.data;readingCache.value=Boolean(response.headers['x-plan-local-cache']);
    page.value=Math.min(page.value,totalPages.value);
  }catch(e){error.value=apiMessage(e);}
  finally{reading=false;loading.value=false;}
}
onMounted(load);
</script>
<template><div class="page route-home-page" :class="{'pc-route-continue':desk}">
  <template v-if="desk">
    <header class="page-head">
      <div><h1>继续路线</h1><p>从可推进的步骤接着做，进度随时保留。</p></div>
      <router-link class="btn" to="/mainlines">管理目标路线</router-link>
    </header>
    <p v-if="loading" class="pc-route-panel" role="status">正在读取路线…</p>
    <section v-else-if="error" class="pc-route-panel" aria-label="路线读取失败">
      <p class="error-text" role="alert">{{error}}</p>
      <button class="btn" type="button" @click="load">重新读取路线</button>
    </section>
    <template v-else>
      <p v-if="readingCache" class="pc-route-cache" role="status">正在查看本机缓存，路线状态可能尚未更新。</p>
      <section v-if="!lines.length" class="pc-route-panel" aria-labelledby="pc-route-empty">
        <h2 id="pc-route-empty">{{readingCache?'缓存中没有目标路线':'还没有目标路线'}}</h2>
        <p>{{readingCache?'联网后可重新读取最新路线。':'可以先创建一条路线，再把目标拆成可以推进的步骤。'}}</p>
        <button v-if="readingCache" class="btn" type="button" @click="load">重新读取路线</button>
      </section>
      <template v-else>
        <section v-if="featured?.next" class="pc-route-panel pc-route-feature" aria-labelledby="pc-route-next">
          <header class="pc-route-line">
            <h2 id="pc-route-next">接着做这一步</h2>
            <span class="pc-route-state pc-route-state-active">{{featured.state}}</span>
          </header>
          <div class="pc-route-feature-body">
            <div>
              <p class="pc-route-name">{{featured.line.name}}</p>
              <h3>{{featured.next.title}}</h3>
              <p>已记录 {{routeDuration(featured.next.accumulatedSeconds)}}</p>
            </div>
            <div class="pc-route-metric">
              <span>完成步骤 <strong>{{featured.line.completed}} / {{featured.line.total}}</strong></span>
              <progress v-if="featured.line.total" :value="featured.line.completed" :max="featured.line.total" :aria-label="`${featured.line.name}完成进度`"/>
              <router-link class="btn primary" :to="featured.to">继续这条路线</router-link>
            </div>
          </div>
          <details v-if="featured.line.description||featured.next.description" class="pc-route-notes">
            <summary>查看说明</summary>
            <p v-if="featured.line.description">{{featured.line.description}}</p>
            <p v-if="featured.next.description">{{featured.next.description}}</p>
          </details>
        </section>
        <section v-if="remaining.length" class="pc-route-panel pc-route-list" aria-labelledby="pc-route-list">
          <header class="pc-route-line">
            <h2 id="pc-route-list">{{featured?'其他目标路线':'我的目标路线'}} <small>{{remaining.length}} 条</small></h2>
            <div v-if="totalPages>1" class="pc-route-pager" role="group" aria-label="路线分页">
              <button class="btn" type="button" :disabled="page===1" @click="changePage(-1)">上一页</button>
              <span role="status">第 {{page}} / {{totalPages}} 页</span>
              <button class="btn" type="button" :disabled="page>=totalPages" @click="changePage(1)">下一页</button>
            </div>
          </header>
          <article v-for="row in routePage" :key="row.line.id" class="pc-route-row">
            <div class="pc-route-row-text">
              <h3>{{row.line.name}}</h3>
              <p v-if="row.next"><span>{{row.next.status==='RUNNING'?'当前步骤：':'下一步：'}}</span>{{row.next.title}}</p>
              <p v-else>{{row.line.paused?'进度已保留，可在「编排与历史」恢复。':!row.line.total?'先把目标拆成可执行的步骤。':row.line.completed===row.line.total?'所有步骤均已完成。':'查看路线中的前置条件。'}}</p>
              <details v-if="row.line.description" class="pc-route-notes"><summary>查看路线说明</summary><p>{{row.line.description}}</p></details>
            </div>
            <div class="pc-route-row-progress">
              <span class="pc-route-state" :class="{'pc-route-state-active':row.next}">{{row.state}}</span>
              <span v-if="row.line.total">完成 {{row.line.completed}} / {{row.line.total}} 步</span>
            </div>
            <router-link class="btn" :aria-label="`${row.next?'继续':'查看'}${row.line.name}`" :to="row.to">{{row.next?'继续路线':'查看路线'}}</router-link>
          </article>
        </section>
      </template>
    </template>
  </template>
  <template v-else>
  <header class="page-head"><div><h1>继续路线</h1><p>有空就推进一步，进度会保留。没有每日配额，也不按日期计算欠账。</p></div><router-link class="btn primary" to="/mainlines">管理目标路线</router-link></header>
  <p v-if="error" class="error-text" role="alert">{{ error }}</p><p v-if="loading" class="loading">正在读取路线…</p>
  <section v-else class="section"><header class="section-title"><h2>我的目标路线</h2><span>{{ lines.length }}</span></header>
    <article v-for="line in lines" :key="line.id" class="route-card">
      <div><span class="tag" :style="{ color: line.color, borderColor: line.color }">{{ line.completed }} / {{ line.total }} 步骤</span><h2>{{ line.name }}</h2><p v-if="line.description">{{ line.description }}</p>
        <template v-if="nextRouteItem(line)"><p class="route-next-label">{{ nextRouteItem(line)!.status === 'RUNNING' ? '正在进行' : '下一步' }} · {{ routeStatus(nextRouteItem(line)!.status) }}</p><h3>{{ nextRouteItem(line)!.title }}</h3><p>已记录 {{ routeDuration(nextRouteItem(line)!.accumulatedSeconds) }}</p></template>
        <p v-else>{{ line.paused ? '路线已暂停，进度保留。有空时可在编排与历史中恢复。' : !line.total ? '还没有步骤，先把目标拆成可以执行的行动。' : line.completed === line.total ? '所有步骤已完成，可以继续添加新的步骤。' : '暂时没有可推进的步骤，请查看路线中的前置条件。' }}</p>
      </div><router-link class="btn primary" :to="{ path: '/mainlines', query: { line: line.id } }">{{ nextRouteItem(line) ? '继续这条路线' : '查看路线' }}</router-link>
    </article><p v-if="!lines.length && !error" class="empty">还没有目标路线。可以先创建一条，再逐步添加学习或项目步骤。</p>
  </section>
  </template>
</div></template>
<style scoped>
.pc-route-continue .page-head{align-items:center;flex-wrap:wrap;gap:10px 16px;padding-block:10px}
.pc-route-continue .page-head h1{font-size:clamp(1.35rem,3vw,1.9rem)}
.pc-route-continue a.btn{display:inline-flex;align-items:center;justify-content:center;text-align:center;text-decoration:none}
.pc-route-continue :is(a,button,summary):focus-visible{outline:2px solid var(--blue);outline-offset:3px}
.pc-route-panel{margin:12px 0;padding:14px;border:1px solid var(--line);border-radius:8px;background:var(--paper);min-width:0}
.pc-route-panel :is(h2,h3,p){margin:0;overflow-wrap:anywhere}
.pc-route-panel h2{font-size:1.125rem}
.pc-route-panel p{color:var(--muted)}
.pc-route-panel :is(p,.error-text)+.btn{margin-top:8px}
.pc-route-panel .error-text{color:var(--danger)}
.pc-route-cache{margin:10px 0 0;color:var(--muted);font-size:.85rem}
.pc-route-line{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px 12px;padding-bottom:8px;border-bottom:1px solid var(--line)}
.pc-route-line small{margin-inline-start:5px;color:var(--muted);font-size:.8rem;font-weight:600}
.pc-route-feature-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(10rem,14rem);gap:10px 20px;padding-top:10px}
.pc-route-feature-body h3{margin:3px 0;font-size:clamp(1.2rem,2.5vw,1.65rem)}
.pc-route-metric{display:grid;align-content:start;gap:6px;font-variant-numeric:tabular-nums}
.pc-route-metric strong{color:var(--blue)}
.pc-route-metric progress{width:100%;height:8px;accent-color:var(--blue)}
.pc-route-metric .btn{justify-self:start}
.pc-route-state{display:inline-block;padding:3px 7px;border:1px solid var(--line);border-radius:6px;color:var(--muted);font-size:.8rem;font-weight:650}
.pc-route-state-active{border-color:var(--blue-soft);color:var(--blue);background:var(--blue-soft)}
.pc-route-notes{margin-top:7px;font-size:.85rem}
.pc-route-notes summary{cursor:pointer;color:var(--blue)}
.pc-route-notes p{white-space:pre-wrap;margin-top:5px}
.pc-route-row{display:grid;align-items:start;grid-template-columns:minmax(0,1fr) minmax(7rem,auto) auto;gap:6px 14px;padding:9px 0;border-bottom:1px solid var(--line)}
.pc-route-row:last-child{border-bottom:0;padding-bottom:0}
.pc-route-row h3{font-size:1rem}
.pc-route-row-text>p,.pc-route-row-progress{font-size:.85rem}
.pc-route-row-progress{display:grid;justify-items:start;gap:4px;color:var(--muted);font-variant-numeric:tabular-nums}
.pc-route-row .btn{justify-self:start}
.pc-route-pager{display:flex;align-items:center;flex-wrap:wrap;gap:5px;font-size:.8rem;font-variant-numeric:tabular-nums}
.pc-route-pager .btn{padding:4px 8px;min-height:32px}
@media(max-width:700px){
  .pc-route-feature-body,.pc-route-row{grid-template-columns:minmax(0,1fr)}
  .pc-route-row-progress{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
}
</style>
