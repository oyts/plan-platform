<script setup lang="ts">
import { computed } from 'vue'; import { normalizeHex } from '@/colors';
import { usesStarboundFields } from '@/ui-foundation/starboundFields';
const p=defineProps<{name:string;color?:string|null}>();
const accent=computed(()=>normalizeHex(p.color??'')??'#002FA7');
const starLayout=computed(usesStarboundFields);
</script>
<template><span class="plan-tag-pill" :class="{ 'plan-tag-pill--star':starLayout }" :style="{'--tag-accent':accent}"><i aria-hidden="true"/>{{ name }}</span></template>
<style scoped>
.plan-tag-pill{display:inline-flex;align-items:center;max-width:100%;width:fit-content;gap:7px;padding:4px 10px;border-radius:999px;background:color-mix(in srgb,var(--tag-accent) 10%,#fff);color:#202b3c;font-size:.82rem;font-weight:650;line-height:1.35;overflow-wrap:anywhere}.plan-tag-pill i{flex:0 0 8px;width:8px;height:8px;border-radius:50%;border:1px solid #64748b;background:var(--tag-accent)}
.plan-tag-pill--star{box-shadow:inset 0 0 0 1px #d8cce5;color:#251d38}
</style>
