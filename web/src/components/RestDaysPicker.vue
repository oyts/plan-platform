<script setup lang="ts">
import { WEEKDAYS } from '@/restDays';
import { useStarboundFields } from '@/ui-foundation/starboundFields';
defineProps<{ disabled?: boolean; wide?: boolean; hint?: string }>();
const days = defineModel<number[]>({ required: true });
const starLayout = useStarboundFields();
</script>
<template>
  <fieldset class="rest-days" :class="{'rest-days--wide':wide,'rest-days--star':starLayout}" :disabled="disabled">
    <legend>每周休息日</legend>
    <div class="weekdays"><label v-for="(label, index) in WEEKDAYS" :key="label" :class="{ selected: days.includes(index + 1) }"><input v-model="days" type="checkbox" :value="index + 1" :aria-label="label" /><span>{{ wide ? label.replace('星期','周') : label }}</span></label></div>
    <p>{{ hint ?? '可多选；不选表示没有固定休息日。休息日仍可安排任务和补做，不会删除已有任务。' }}</p>
  </fieldset>
</template>
<style scoped>
.rest-days{min-width:0;margin:0;padding:12px;border:1px solid var(--line-strong)}.rest-days legend{padding:0 6px;color:var(--ink);font-size:.85rem;font-weight:700}.weekdays{display:flex;flex-wrap:wrap;gap:6px}.weekdays label{display:flex;align-items:center;gap:6px;padding:8px;border:1px solid var(--line-strong);background:var(--paper);color:var(--ink);cursor:pointer}.weekdays label.selected{border-color:var(--blue);color:var(--blue);background:var(--blue-soft)}.weekdays input{width:16px;min-height:16px;height:16px;margin:0;accent-color:var(--blue)}.rest-days p{margin:10px 0 0;font-size:.78rem;line-height:1.6;color:var(--muted)}.rest-days:disabled{opacity:.65}
</style>
<style scoped>
.rest-days--wide{container-type:inline-size;border-radius:8px}
.rest-days--wide .weekdays{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;align-items:stretch}
.rest-days--wide .weekdays label{flex-direction:column;justify-content:center;min-width:0;min-height:52px;gap:5px;margin:0;padding:6px 2px;border-radius:6px;white-space:nowrap;font-size:.8rem}
.rest-days--wide .weekdays label:has(input:focus-visible){outline:2px solid var(--blue);outline-offset:2px}
@container (max-width:340px){.rest-days--wide .weekdays{grid-template-columns:repeat(4,minmax(0,1fr))}}
@container (max-width:190px){.rest-days--wide .weekdays{grid-template-columns:repeat(3,minmax(0,1fr))}}

.rest-days--star{border-color:#cbb9dc;border-radius:10px;background:#fff}
.rest-days--star legend{color:#39234e}
.rest-days--star legend::before{content:"";display:inline-block;width:18px;height:18px;margin-inline-end:5px;vertical-align:-4px;background:#315895;mask:url('../ui-foundation/motifs/feather.svg') center/contain no-repeat}
.rest-days--star .weekdays label{border-color:#cbb9dc;border-radius:7px;background:#fff;color:#251d38}
.rest-days--star:not(:disabled) .weekdays label:hover{background:#f7f2fb}
.rest-days--star .weekdays label.selected,.rest-days--star:not(:disabled) .weekdays label.selected:hover{border-color:#7650a2;background:#eee6fa;color:#48276f}
.rest-days--star .weekdays input{accent-color:#63409a}
.rest-days--star .weekdays label:has(input:focus-visible){outline:2px solid #2557bd;outline-offset:1px}
.rest-days--star .weekdays input:focus-visible{outline:none}
.rest-days--star:disabled .weekdays label{cursor:not-allowed}
</style>
