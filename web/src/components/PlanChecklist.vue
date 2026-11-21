<script setup lang="ts">
import { nextTick, ref, useId, watch } from 'vue';
withDefaults(defineProps<{label?:string;disabled?:boolean}>(),{label:'验收标准'});
const items=defineModel<string[]>({required:true});
const id=useId();const rows=ref<number[]>([]);let sequence=0;
watch(()=>items.value.length,count=>{if(count!==rows.value.length) rows.value=Array.from({length:count},()=>++sequence);},{immediate:true});
function add(){rows.value.push(++sequence);items.value=[...items.value,''];void nextTick(()=>document.getElementById(`${id}-${rows.value.at(-1)}`)?.focus());}
function update(index:number,value:string){items.value=items.value.map((entry,i)=>i===index?value:entry);}
function remove(index:number){rows.value.splice(index,1);items.value=items.value.filter((_,i)=>i!==index);void nextTick(()=>document.getElementById(rows.value.length?`${id}-${rows.value[Math.min(index,rows.value.length-1)]}`:`${id}-add`)?.focus());}
</script>
<template>
  <fieldset class="plan-checklist" :disabled="disabled">
    <legend>{{ label }}</legend>
    <div v-for="(item,index) in items" :key="rows[index]" class="checklist-item">
      <span aria-hidden="true">{{ String(index+1).padStart(2,'0') }}</span>
      <textarea :id="`${id}-${rows[index]}`" :aria-label="`验收项 ${index+1}`" :value="item" rows="1" maxlength="500" @input="update(index,($event.target as HTMLTextAreaElement).value)"/>
      <button type="button" class="btn" :aria-label="`移除验收项 ${index+1}`" @click="remove(index)">移除</button>
    </div>
    <p v-if="!items.length" class="helper-text">还没有验收项，可以按需添加。</p>
    <button :id="`${id}-add`" class="btn checklist-add" type="button" @click="add"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v12M2 8h12"/></svg>添加验收项</button>
  </fieldset>
</template>
<style scoped>
.plan-checklist{border:1px solid var(--line);border-radius:7px;padding:10px 11px;margin:0;min-width:0;display:grid;gap:8px}.plan-checklist legend{padding:0 5px;font-weight:700;font-size:.87rem;color:var(--ink)}.checklist-item{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:9px;align-items:center}.checklist-item span{font-size:.75rem;color:var(--blue);font-variant-numeric:tabular-nums}.checklist-item textarea{min-width:0;min-height:36px;line-height:1.4;resize:none;padding:8px;overflow:auto;font-size:.86rem}.checklist-item .btn{min-height:35px;padding:6px 10px;white-space:nowrap}.checklist-add{justify-self:start;display:inline-flex;align-items:center;gap:6px}.checklist-add svg{width:14px;stroke:currentColor;stroke-width:1.5;fill:none}
</style>
