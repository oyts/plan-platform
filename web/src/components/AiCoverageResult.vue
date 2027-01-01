<script setup lang="ts">
import type { AiCoverageReport } from '@/aiPlanning';
defineProps<{ report: AiCoverageReport; dailyMinutes: number; rejected?: boolean }>();
</script>

<template>
  <section class="ai-coverage-result" :class="{ 'ai-coverage-result--issue':!report.complete }" aria-label="计划覆盖检查">
    <h3>{{ report.complete ? '计划覆盖已通过' : '计划覆盖需要调整' }}</h3>
    <p>已安排 {{ report.scheduledDays }} 天，确认范围需安排 {{ report.expectedDays }} 天。每日上限 {{ dailyMinutes }} 分钟。</p>
    <p v-if="rejected">本次建议未保存，额度已退回。</p>
    <ul v-if="!report.complete">
      <li v-if="report.calendarChanged">生成的周期或休息日与确认设置不同。</li>
      <li v-if="report.missingDates.length">漏排 {{ report.missingDates.length }} 天<details><summary>查看漏排日期</summary>{{ report.missingDates.join('、') }}</details></li>
      <li v-if="report.weeks.length">有 {{ report.weeks.length }} 周的安排天数与确认频率不同
        <details><summary>查看各周差异</summary><ul><li v-for="week in report.weeks" :key="week.weekStart">{{ week.weekStart }} 当周安排 {{ week.scheduled }} 天，应为 {{ week.expected }} 天</li></ul></details>
      </li>
      <li v-if="report.restDates.length">休息日有安排 · {{ report.restDates.join('、') }}</li>
      <li v-if="report.outsideDates.length">安排超出周期 · {{ report.outsideDates.join('、') }}</li>
      <li v-if="report.overLimit.length">超出每日用时上限
        <ul><li v-for="day in report.overLimit" :key="day.date">{{day.date}} 共 {{day.minutes}} 分钟</li></ul>
      </li>
    </ul>
    <slot/>
  </section>
</template>

<style scoped>
.ai-coverage-result { display:grid; gap:10px; border:1px solid var(--line); border-radius:10px; padding:14px; background:var(--paper); overflow-wrap:anywhere; }
.ai-coverage-result--issue { border-inline-start:3px solid var(--blue); }
h3,p,ul { margin:0; }
ul { padding-inline-start:20px; line-height:1.65; }
summary { cursor:pointer; }
</style>
