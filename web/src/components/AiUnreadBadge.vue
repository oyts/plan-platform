<script setup lang="ts">
import { aiUnread } from '@/aiActivity';
</script>
<template>
  <span v-if="aiUnread.length" class="ai-unread-badge" :aria-label="`${aiUnread.length} 条 AI 未读结果`">{{ aiUnread.length > 9 ? '9+' : aiUnread.length }}</span>
</template>
<style scoped>
.ai-unread-badge{display:inline-grid;place-items:center;flex:none;min-width:18px;height:18px;padding-inline:3px;margin-inline-start:3px;border-radius:999px;background:var(--blue);color:#fff;font-size:.7rem;font-weight:700;line-height:1}
:global(.theme-stars) .ai-unread-badge{background:#513280}
</style>
