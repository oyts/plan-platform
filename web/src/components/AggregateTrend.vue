<script setup lang="ts">
import {computed,ref,watch} from 'vue';
const props=defineProps<{title:string;rows:{date:string;value:number}[];from:string;to:string;meaning?:string;tablePageSize?:number;alignedTable?:boolean}>();
const max=computed(()=>Math.max(1,...props.rows.map(r=>r.value))),span=computed(()=>Math.max(1,Math.round((Date.parse(props.to)-Date.parse(props.from))/86400000)+1));
const bars=computed(()=>props.rows.map(r=>({...r,x:(Date.parse(r.date)-Date.parse(props.from))/86400000*600/span.value,width:Math.max(1,560/span.value),height:r.value/max.value*110})));
const page=ref(1);
const pages=computed(()=>Math.max(1,Math.ceil(props.rows.length/(props.tablePageSize||1))));
const pageRows=computed(()=>props.tablePageSize
  ? [...props.rows].sort((a,b)=>b.date.localeCompare(a.date)).slice((page.value-1)*props.tablePageSize,page.value*props.tablePageSize)
  : props.rows);
watch(()=>[props.from,props.to,props.tablePageSize],()=>{page.value=1;});
watch(pages, count=>{page.value=Math.min(page.value,count);});
</script>
<template><section class="trend"><h3>{{title}}</h3><p v-if="meaning">{{meaning}}</p><p v-if="!rows.length">所选范围没有已采集记录，未补造历史。</p><template v-else><svg viewBox="0 0 620 140" role="img" :aria-label="title+'柱状趋势；下方有同数据表格'"><line x1="0" y1="120" x2="620" y2="120" stroke="#d8d8df"/><rect v-for="b in bars" :key="b.date" :x="b.x+4" :y="120-b.height" :width="b.width" :height="b.height" fill="#002FA7"><title>{{b.date}}：{{b.value}}</title></rect></svg><div class="range"><span>{{from}}</span><span>{{to}}</span></div><details :class="{'trend-paged-table':tablePageSize,'trend-aligned-table':alignedTable}">
  <summary>查看{{title}}数据表</summary>
  <nav v-if="tablePageSize&&pages>1" :aria-label="title+'数据表分页'">
    <button type="button" class="btn" :disabled="page===1" @click="page--">上一页</button>
    <span role="status">第 {{page}} / {{pages}} 页 · {{rows.length}} 天</span>
    <button type="button" class="btn" :disabled="page===pages" @click="page++">下一页</button>
  </nav>
  <table :aria-label="alignedTable?title+'数据表':undefined"><thead><tr><th scope="col">北京时间日期</th><th scope="col">{{title}}</th></tr></thead><tbody><tr v-for="r in pageRows" :key="r.date"><td>{{r.date}}</td><td>{{r.value}}</td></tr></tbody></table>
</details></template></section></template>
<style scoped>.trend{min-width:0;border-top:1px solid var(--line);padding:20px 0}.trend h3{font-size:1rem;margin:0 0 12px}.trend p{font-size:.8rem;line-height:1.8}.trend svg{display:block;width:100%;height:160px}.range{display:flex;justify-content:space-between;font-size:.75rem;color:var(--muted)}.trend summary{cursor:pointer;padding:16px 0}.trend table{width:100%;font-size:.8rem;border-collapse:collapse}.trend th,.trend td{padding:10px;border:1px solid var(--line);text-align:left}</style>
<style scoped>
.trend-paged-table{border:1px solid var(--line);border-radius:7px;margin-top:8px}
.trend-paged-table summary{padding:8px 10px;color:var(--blue);font-weight:650}
.trend-paged-table nav{display:flex;align-items:center;flex-wrap:wrap;gap:5px;padding:5px 10px 8px;color:var(--muted);font-size:.8rem}
.trend-paged-table nav .btn{min-height:30px;padding:4px 7px}
.trend-paged-table :is(th,td){padding:5px 10px;font-variant-numeric:tabular-nums;border-inline:0}
.trend-paged-table :is(th,td):last-child{text-align:right}
.trend-paged-table th{background:var(--canvas)}
.trend-paged-table tr:last-child td{border-bottom:0}
.trend-aligned-table summary{padding:9px 10px}
.trend-aligned-table :is(th,td){padding:7px 10px;border-inline:0;font-variant-numeric:tabular-nums}
.trend-aligned-table :is(th,td):first-child{white-space:nowrap}
.trend-aligned-table :is(th,td):last-child{text-align:right}
.trend-aligned-table th{background:#f7f7f8;color:var(--ink)}
</style>
