<script setup lang="ts">
import InAppReminder from './InAppReminder.vue';
import LearningPrompt from './LearningPrompt.vue';
</script>

<template>
  <InAppReminder v-slot="reminder">
    <LearningPrompt v-slot="learning">
      <details v-if="reminder.visible || learning.lesson" class="compact-workspace-notices" aria-label="工作区提示">
        <summary>
          <span v-if="reminder.visible">{{ reminder.count }} 项待留意</span>
          <span v-if="learning.lesson" :class="{'notice-separated':reminder.visible}">使用教学</span>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>
        </summary>
        <section v-if="reminder.visible" class="notice-content" aria-label="站内事项提醒">
          <p>{{ reminder.description }}</p>
          <div class="button-row">
            <router-link class="btn" to="/overview">查看事项</router-link>
            <button type="button" class="btn" @click="reminder.dismiss">今天不再提示</button>
          </div>
        </section>
        <section v-if="learning.lesson" class="notice-content" aria-label="首次使用教学">
          <p>第一次使用{{ learning.lesson.title }}？{{ learning.lesson.steps.length }} 步练习，使用示例数据。</p>
          <div class="button-row">
            <router-link class="btn primary" :to="`/learn/${learning.lesson.id}`">开始教学</router-link>
            <button type="button" class="btn" @click="learning.dismiss(learning.lesson.id)">稍后再看</button>
          </div>
        </section>
      </details>
    </LearningPrompt>
  </InAppReminder>
</template>

<style scoped>
.compact-workspace-notices { max-width: 1280px; margin: 8px auto 0; width: calc(100% - 24px); border: 1px solid var(--line); border-radius: 10px; background: var(--paper); }
.compact-workspace-notices summary { display:flex; align-items:center; gap:8px; min-height:44px; padding: 5px 10px; list-style:none; color:var(--blue); font-size:.82rem; font-weight:650; cursor:pointer; }
.compact-workspace-notices summary::-webkit-details-marker { display:none; }
.compact-workspace-notices summary svg { width:16px; height:16px; margin-inline-start:auto; flex:none; fill:none; stroke:currentColor; stroke-width:1.5; }
.compact-workspace-notices[open] summary svg { transform:rotate(180deg); }
.notice-separated { padding-inline-start:8px; border-inline-start:1px solid var(--line); }
.notice-content { padding:8px 10px 10px; border-top:1px solid var(--line); }
.notice-content p { margin:0 0 6px; color:var(--muted); font-size:.8rem; }
.notice-content .button-row { gap:6px; }
.notice-content .btn { min-height:44px; padding:5px 9px; }
</style>
