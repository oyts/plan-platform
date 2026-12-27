<script setup lang="ts">
import { computed, useId } from 'vue';
import { useStarboundFields } from '@/ui-foundation/starboundFields';
import { uiPreferences } from '@/uiPreferences';
const props=withDefaults(defineProps<{label:string;maxlength?:number;disabled?:boolean;placeholder?:string;required?:boolean;touch?:boolean; workspaceTheme?:boolean}>(),{maxlength:8000});
const value=defineModel<string>({required:true});
const id=useId();
const inheritedTheme=useStarboundFields();
const starField=computed(() => inheritedTheme.value || ((props.touch || props.workspaceTheme) && uiPreferences.theme === 'stars'));
</script>
<template>
  <div class="grow-field" :class="{ 'starbound-field':starField, 'grow-field--touch':touch }">
    <label :for="id">{{ props.label }}</label>
    <div class="grow-body" :data-text="value+' '">
      <textarea :id="id" v-model="value" :maxlength="props.maxlength" :disabled="props.disabled" :placeholder="props.placeholder" :required="props.required" rows="2"/>
    </div>
  </div>
</template>
<style scoped>
.grow-field{display:grid;gap:6px;min-width:0}.grow-field label{margin:0}.grow-body{display:grid;min-width:0}.grow-body::after,.grow-body textarea{grid-area:1/1/2/2;min-height:64px;max-height:min(32vh,230px);padding:10px 11px;border:1px solid var(--line-strong);box-sizing:border-box;font:inherit;font-size:.88rem;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}.grow-body::after{content:attr(data-text);visibility:hidden;overflow:hidden;pointer-events:none}.grow-body textarea{width:100%;height:100%;resize:none;overflow:auto;border-radius:7px;background:var(--paper);color:var(--ink)}.grow-body textarea:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.grow-field--touch .grow-body::after,.grow-field--touch textarea{font-size:1rem}
</style>
