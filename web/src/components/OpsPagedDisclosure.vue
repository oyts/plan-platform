<script setup lang="ts">
import {computed,ref,useId,watch} from 'vue';

const props=defineProps<{title:string;count:number;unit:string}>();
const id=useId(),open=ref(false),page=ref(1);
const size=5;
const pages=computed(()=>Math.max(1,Math.ceil(props.count/size)));
const current=computed(()=>Math.min(page.value,pages.value));
watch(pages,count=>{page.value=Math.min(page.value,count);});
</script>

<template>
  <div class="ops-disclosure">
    <div class="ops-disclosure-head">
      <button :id="id+'-label'" type="button" class="ops-disclosure-toggle" :aria-expanded="open" :aria-controls="id" @click="open=!open">
        <span>{{title}}</span><small>{{count}} {{unit}}</small>
      </button>
      <nav v-if="open&&pages>1" :aria-label="title+'分页'">
        <button type="button" class="btn" :disabled="current===1" @click="page=current-1">上一页</button>
        <span role="status">第 {{current}} / {{pages}} 页</span>
        <button type="button" class="btn" :disabled="current===pages" @click="page=current+1">下一页</button>
      </nav>
    </div>
    <div :id="id" v-show="open" role="region" :aria-labelledby="id+'-label'" class="ops-disclosure-body">
      <slot :start="(current-1)*size" :end="current*size"/>
    </div>
  </div>
</template>

<style scoped>
.ops-disclosure{margin-top:8px;border-top:1px solid var(--line);min-width:0}
.ops-disclosure-head,.ops-disclosure-head nav{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px}
.ops-disclosure-head{justify-content:space-between;padding:5px 0}
.ops-disclosure-head nav{font-size:.8rem;font-variant-numeric:tabular-nums}
.ops-disclosure-head nav .btn{height:auto;min-height:34px;padding:4px 9px}
.ops-disclosure-toggle{display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;position:relative;padding:6px 3px 6px 17px;min-height:34px;border:0;background:none;color:var(--ink);text-align:left;font:inherit;font-weight:650;cursor:pointer}
.ops-disclosure-toggle:hover,.ops-disclosure-toggle[aria-expanded=true]{color:var(--blue)}
.ops-disclosure-toggle::before{content:'';position:absolute;left:4px;top:14px;width:6px;height:6px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg)}
.ops-disclosure-toggle[aria-expanded=true]::before{transform:translateY(-1px) rotate(45deg)}
.ops-disclosure-toggle small{color:var(--muted);font-size:.78rem;font-weight:500}
.ops-disclosure-body{overflow-wrap:anywhere}
</style>
