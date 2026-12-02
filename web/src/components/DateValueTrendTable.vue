<script setup lang="ts">
import {computed,ref,watch} from 'vue';

const props=defineProps<{title:string;rows:readonly {date:string;value:number}[];from:string;to:string;pageSize?:number}>();
const page=ref(1);
const ordered=computed(()=>[...props.rows].sort((a,b)=>b.date.localeCompare(a.date)));
const max=computed(()=>Math.max(1,...props.rows.map(row=>row.value)));
const pages=computed(()=>props.pageSize?Math.max(1,Math.ceil(ordered.value.length/props.pageSize)):1);
const visible=computed(()=>props.pageSize?ordered.value.slice((page.value-1)*props.pageSize,page.value*props.pageSize):ordered.value);
const span=computed(()=>Math.max(0,Math.round((Date.parse(props.to)-Date.parse(props.from))/86400000)+1));
const missing=computed(()=>Math.max(0,span.value-new Set(props.rows.map(row=>row.date)).size));
watch(()=>[props.from,props.to,props.pageSize],()=>page.value=1);
watch(pages,count=>{page.value=Math.min(page.value,count);});
</script>

<template>
  <details class="date-value-trend">
    <summary><span>查看{{title}}数据表</span></summary>
    <div class="date-value-toolbar">
      <p>{{rows.length}} 天有记录<span v-if="missing"> · {{missing}} 天无记录，未按 0 计</span></p>
      <nav v-if="pages>1" :aria-label="title+'数据表分页'">
        <button type="button" class="btn" :disabled="page===1" @click="page--">上一页</button>
        <span role="status">第 {{page}} / {{pages}} 页</span>
        <button type="button" class="btn" :disabled="page===pages" @click="page++">下一页</button>
      </nav>
    </div>
    <table :aria-label="title+'数据表'">
      <colgroup><col class="date-column"/><col/></colgroup>
      <thead><tr><th scope="col">北京时间日期</th><th scope="col">{{title}}</th></tr></thead>
      <tbody>
        <tr v-for="row in visible" :key="row.date">
          <td><time :datetime="row.date">{{row.date}}</time></td>
          <td :class="{'zero-value':row.value===0}">
            <div class="value-cell">
              <span class="value-track" aria-hidden="true"><i v-if="row.value>0" :style="{width:`${row.value/max*100}%`}" /></span>
              <strong>{{row.value}}</strong>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </details>
</template>

<style scoped>
.date-value-trend{margin:8px 0 0;border:1px solid var(--line);border-radius:8px;background:var(--paper);min-width:0;overflow:hidden}
.date-value-trend summary{padding:11px 13px;cursor:pointer;color:var(--blue);font-size:.86rem;font-weight:700}
.date-value-trend[open] summary{background:var(--blue-soft);border-bottom:1px solid var(--line)}
.date-value-toolbar,.date-value-toolbar nav{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.date-value-toolbar{justify-content:space-between;padding:7px 12px}.date-value-toolbar p{margin:0;font-size:.78rem;color:var(--muted)}
.date-value-toolbar nav{font-size:.8rem;font-variant-numeric:tabular-nums}.date-value-toolbar nav .btn{height:auto;min-height:34px;padding:4px 9px}
.date-value-trend table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:.82rem;font-variant-numeric:tabular-nums}
.date-value-trend .date-column{width:clamp(114px,23%,180px)}
.date-value-trend :is(th,td){padding:8px 12px;border:0;border-top:1px solid var(--line);text-align:left}
.date-value-trend th{background:#f7f7f8;color:var(--muted);font-size:.76rem}
.date-value-trend :is(th,td):last-child{text-align:right}
.date-value-trend tbody tr:nth-child(even){background:#f8faff}
.date-value-trend time{white-space:nowrap}
.value-cell{display:grid;grid-template-columns:minmax(0,1fr) minmax(7ch,auto);gap:12px;align-items:center}
.value-track{display:block;height:6px;background:#e9eef7;border-radius:5px;overflow:hidden}
.value-track i{display:block;height:100%;min-width:2px;background:var(--blue);border-radius:5px;opacity:.66}
.value-cell strong{color:var(--blue);overflow-wrap:anywhere}.zero-value strong{color:var(--muted);font-weight:500}
@media(max-width:480px){.date-value-trend :is(th,td){padding:7px 8px}.value-cell{gap:7px;grid-template-columns:minmax(0,1fr) minmax(4ch,auto)}}
</style>
