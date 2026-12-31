<script setup lang="ts">
import { computed, ref } from 'vue';
import type { AiCoverageRule } from '@/aiPlanning';
import { shiftCoverageDate, type AiCoverageRequirements } from '@/aiCoverageRequirements';
import ScheduleDatePicker from './ScheduleDatePicker.vue';
import RestDaysPicker from './RestDaysPicker.vue';

const props = defineProps<{ initial: AiCoverageRequirements; desktop: boolean }>();
const emit = defineEmits<{ confirm: [AiCoverageRule, string]; cancel: [] }>();
const duration = props.initial.durationDays;
const goal = ref(props.initial.goal ?? '');
const frequency = ref<AiCoverageRule['frequency'] | ''>(props.initial.frequency ?? '');
const startDate = ref(props.initial.startDate ?? (duration && props.initial.endDate ? shiftCoverageDate(props.initial.endDate, 1 - duration) : ''));
const endDate = ref(props.initial.endDate ?? (duration ? shiftCoverageDate(startDate.value, duration - 1) : ''));
const deriveEnd = ref(!!duration && !props.initial.endDate);
const restDays = ref([...(props.initial.restDays ?? [])]);
const noFixedRest = ref(props.initial.restDays?.length === 0);
const weeklyDays = ref<number | ''>(props.initial.weeklyDays ?? '');
const dailyMinutes = ref<number | ''>(props.initial.dailyMinutes ?? '');
const weeklyMaximum = computed(() => 7 - restDays.value.length);
const missing = computed(() => {
  const fields: string[] = [];
  if (!startDate.value) fields.push('开始日期');
  if (!endDate.value && !deriveEnd.value) fields.push('结束日期');
  if (!frequency.value) fields.push('安排频率');
  if (frequency.value === 'WEEKLY' && !weeklyDays.value) fields.push('每周安排天数');
  if (!restDays.value.length && !noFixedRest.value) fields.push('休息日');
  if (!dailyMinutes.value) fields.push('每日用时上限');
  return fields;
});
const issue = computed(() => {
  if (startDate.value && endDate.value && endDate.value < startDate.value) return '结束日期不能早于开始日期。';
  if (restDays.value.length === 7) return '请至少留出一天安排事项。';
  if (frequency.value === 'WEEKLY' && weeklyDays.value && (!Number.isInteger(weeklyDays.value) || weeklyDays.value < 1 || weeklyDays.value > weeklyMaximum.value)) return `每周可安排 1 至 ${weeklyMaximum.value} 天。`;
  if (dailyMinutes.value && (!Number.isInteger(dailyMinutes.value) || dailyMinutes.value < 1 || dailyMinutes.value > 1440)) return '每日用时上限须为 1 至 1440 分钟的整数。';
  return '';
});
const valid = computed(() => !missing.value.length && !!endDate.value && !issue.value);

function setStart(value: string) {
  startDate.value = value;
  if (deriveEnd.value && duration) endDate.value = shiftCoverageDate(value, duration - 1);
}
function setEnd(value: string) {
  deriveEnd.value = false;
  endDate.value = value;
}
function setRestDays(value: number[]) {
  restDays.value = value;
  noFixedRest.value = false;
}
function setNoFixedRest(event: Event) {
  noFixedRest.value = (event.target as HTMLInputElement).checked;
  if (noFixedRest.value) restDays.value = [];
}
function confirm() {
  if (!valid.value || !frequency.value) return;
  const editedGoal = goal.value.trim();
  emit('confirm', {
    frequency: frequency.value, startDate: startDate.value, endDate: endDate.value, restDays: [...restDays.value],
    weeklyDays: frequency.value === 'WEEKLY' ? Number(weeklyDays.value) : null, dailyMinutes: Number(dailyMinutes.value),
  }, editedGoal === props.initial.goal ? '' : editedGoal);
}
</script>

<template>
  <form class="sheet-form" @submit.prevent="confirm">
    <div class="coverage-summary" tabindex="-1" data-coverage-summary>
      <p>核对对话中已带入的条件，也可以在这里直接修改。</p>
      <p v-if="initial.approximateDeadline && !initial.endDate">对话中的截止时间约为 {{ initial.approximateDeadline }}，请选定具体一天。</p>
      <p v-if="initial.durationMonths && !initial.endDate">对话中的周期为 {{ initial.durationMonths }} 个月，可据此选择结束日期。</p>
      <p v-if="missing.length" role="status"><strong>待补</strong> {{ missing.join('、') }}</p>
    </div>
    <label>规划目标<input v-model="goal" maxlength="240" placeholder="选填，可在这里调整学习重点"/></label>
    <div v-if="desktop" class="coverage-dates">
      <ScheduleDatePicker :model-value="startDate" label="周期开始日期" :max="!deriveEnd && endDate ? endDate : undefined" required @update:model-value="setStart"/>
      <ScheduleDatePicker :model-value="endDate" label="周期结束日期" :min="startDate || undefined" required @update:model-value="setEnd"/>
    </div>
    <div v-else class="coverage-dates">
      <label>周期开始日期<input :value="startDate" type="date" :max="!deriveEnd && endDate ? endDate : undefined" required @input="setStart(($event.target as HTMLInputElement).value)"/></label>
      <label>周期结束日期<input :value="endDate" type="date" :min="startDate || undefined" required @input="setEnd(($event.target as HTMLInputElement).value)"/></label>
    </div>
    <p v-if="deriveEnd && duration" class="helper-text">周期为 {{ duration % 7 === 0 ? `${duration / 7} 周` : `${duration} 天` }}。结束日期随开始日期推算，也可以直接修改。</p>
    <fieldset class="coverage-frequency">
      <legend>安排频率</legend>
      <div class="coverage-options">
        <label><input v-model="frequency" type="radio" name="coverage-frequency" value="WORKDAYS" required/>每个工作日都安排</label>
        <label><input v-model="frequency" type="radio" name="coverage-frequency" value="WEEKLY" required/>每周安排指定天数</label>
      </div>
      <label v-if="frequency==='WEEKLY'">每周安排天数<input v-model.number="weeklyDays" type="number" min="1" :max="weeklyMaximum" step="1" required/></label>
      <p v-if="frequency==='WEEKLY'" class="helper-text">同一天多项只算一天。按周一到周日计算，首尾不足一周按该周可用工作日计算。</p>
    </fieldset>
    <RestDaysPicker :model-value="restDays" :wide="desktop" hint="AI 会将选中的休息日留空。" @update:model-value="setRestDays"/>
    <label class="coverage-no-rest"><input :checked="noFixedRest" type="checkbox" @change="setNoFixedRest"/>不设固定休息日</label>
    <label>每天最多安排多少分钟<input v-model.number="dailyMinutes" type="number" min="1" max="1440" step="1" required/></label>
    <p v-if="issue" class="error-text" role="alert">{{ issue }}</p>
    <div class="button-row sheet-actions">
      <button type="button" class="btn" @click="emit('cancel')">取消</button>
      <button class="btn primary" :disabled="!valid">确认并发送给 AI</button>
    </div>
  </form>
</template>

<style scoped>
.coverage-summary { display:grid; gap:6px; padding:12px; border:1px solid var(--line); border-radius:8px; background:var(--paper-soft,var(--paper)); }
.coverage-summary p,.sheet-form > p { margin:0; }
.coverage-frequency { min-width:0; margin:0; padding:12px; display:grid; gap:10px; border:1px solid var(--line); border-radius:8px; }
.coverage-frequency legend { font-weight:700; padding:0 6px; }
.coverage-options { display:flex; flex-wrap:wrap; gap:8px 16px; }
.coverage-options > label,.sheet-form > .coverage-no-rest { display:flex; align-items:center; gap:8px; }
.coverage-options input,.coverage-no-rest input { margin:0; min-height:18px; width:18px; height:18px; accent-color:var(--blue); }
.coverage-frequency p { margin:0; }
.coverage-dates { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr)); gap:12px; }
</style>
