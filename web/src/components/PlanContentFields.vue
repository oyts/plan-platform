<script setup lang="ts">
import { computed, useId } from 'vue';
import PlanGrowText from './PlanGrowText.vue';
import PlanChecklist from './PlanChecklist.vue';
import ScheduleSelect from './ScheduleSelect.vue';
import { usesStarboundFields } from '@/ui-foundation/starboundFields';
const props=defineProps<{categories:readonly string[]}>();
const draft=defineModel<{title:string;description:string;category:string;plannedMinutes:number;acceptance:string[];resourceUrl:string;required:boolean}>({required:true});
const options=computed(()=>[...new Set(props.categories.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-CN')));
const id=useId();
const starField=computed(usesStarboundFields);
const categoryOptions=computed(()=>[{value:'',label:'选择已有分类'},...options.value.map(value=>({value,label:value}))]);
</script>
<template>
  <label :class="{ 'starbound-field':starField }">任务标题<input v-model="draft.title" maxlength="180" required/></label>
  <PlanGrowText v-model="draft.description" label="任务内容" :maxlength="2000"/>
  <slot/>
  <div class="form-grid">
    <label :for="id">分类<input :id="id" v-model="draft.category" maxlength="40" required placeholder="可输入新分类"/></label>
    <ScheduleSelect v-if="options.length" label="已有分类" :model-value="options.includes(draft.category)?draft.category:''" :options="categoryOptions" @update:model-value="value=>{if(value)draft.category=value;}"/>
    <label>计划分钟<input v-model.number="draft.plannedMinutes" type="number" min="1" max="1440" required/></label>
  </div>
  <PlanChecklist v-model="draft.acceptance"/>
  <label>资料链接<input v-model="draft.resourceUrl" type="url" maxlength="1000"/></label>
  <label class="check"><input v-model="draft.required" type="checkbox"/>计入核心完成率</label>
</template>
