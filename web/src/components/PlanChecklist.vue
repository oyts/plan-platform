<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue';
import { usesStarboundFields } from '@/ui-foundation/starboundFields';
withDefaults(defineProps<{label?:string;disabled?:boolean}>(),{label:'验收标准'});
const items=defineModel<string[]>({required:true});
const id=useId();const rows=ref<number[]>([]);let sequence=0;
const starLayout=computed(usesStarboundFields);
watch(()=>items.value.length,count=>{if(count!==rows.value.length) rows.value=Array.from({length:count},()=>++sequence);},{immediate:true});
function add(){rows.value.push(++sequence);items.value=[...items.value,''];void nextTick(()=>document.getElementById(`${id}-${rows.value.at(-1)}`)?.focus());}
function update(index:number,value:string){items.value=items.value.map((entry,i)=>i===index?value:entry);}
function remove(index:number){rows.value.splice(index,1);items.value=items.value.filter((_,i)=>i!==index);void nextTick(()=>document.getElementById(rows.value.length?`${id}-${rows.value[Math.min(index,rows.value.length-1)]}`:`${id}-add`)?.focus());}
</script>
<template>
  <fieldset class="plan-checklist" :class="{ 'plan-checklist--star':starLayout }" :disabled="disabled">
    <legend class="checklist-legend">{{ label }}</legend>
    <div class="checklist-head">
      <strong aria-hidden="true">{{ label }}</strong>
      <button :id="`${id}-add`" class="btn checklist-add" type="button" @click="add"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v12M2 8h12"/></svg>添加验收项</button>
    </div>
    <div v-for="(item,index) in items" :key="rows[index]" class="checklist-item">
      <span aria-hidden="true">{{ String(index+1).padStart(2,'0') }}</span>
      <div class="checklist-copy">
        <span aria-hidden="true">{{ item+' ' }}</span>
        <textarea :id="`${id}-${rows[index]}`" :aria-label="`验收项 ${index+1}`" :value="item" rows="1" maxlength="500" @input="update(index,($event.target as HTMLTextAreaElement).value)"/>
      </div>
      <button type="button" class="btn" :aria-label="`移除验收项 ${index+1}`" @click="remove(index)">移除</button>
    </div>
    <p v-if="!items.length" class="helper-text">还没有验收项，可以按需添加。</p>
  </fieldset>
</template>
<style scoped>
.plan-checklist{border:1px solid var(--line);border-radius:7px;padding:10px 11px;margin:0;min-width:0;display:grid;gap:8px}
.checklist-legend{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.checklist-head{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:.88rem;padding-bottom:8px;border-bottom:1px solid var(--line)}
.checklist-item{display:grid;grid-template-columns:24px minmax(0,1fr) auto;gap:7px;align-items:start}
.checklist-item>span{margin-top:8px;text-align:center;padding:2px;border-radius:4px;background:var(--blue-soft);font-size:.74rem;color:var(--blue);font-variant-numeric:tabular-nums}
.checklist-copy{display:grid;min-width:0}
.checklist-copy :is(span,textarea){grid-area:1/1;min-width:0;min-height:37px;max-height:min(34dvh,180px);padding:8px;border:1px solid var(--line-strong);box-sizing:border-box;font:inherit;font-size:.86rem;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}
.checklist-copy span{visibility:hidden;overflow:hidden;pointer-events:none}
.checklist-copy textarea{width:100%;height:100%;resize:none;overflow:auto}
.checklist-item .btn,.checklist-add{min-height:35px;padding:6px 9px;white-space:nowrap}.checklist-add{display:inline-flex;align-items:center;gap:5px}.checklist-add svg{width:14px;stroke:currentColor;stroke-width:1.5;fill:none}
.plan-checklist .helper-text{margin:2px 0}
.plan-checklist--star .checklist-item{grid-template-rows:44px auto;row-gap:0}
.plan-checklist--star .checklist-item>span{grid-area:1/1;align-self:center;margin-top:0}
.plan-checklist--star .checklist-copy{grid-area:1/2/span 2}
fieldset.plan-checklist.plan-checklist--star .checklist-item .checklist-copy :is(span,textarea){min-height:44px;padding:10px 8px}
.plan-checklist--star .checklist-item>.btn{grid-area:1/3;align-self:stretch}
</style>
