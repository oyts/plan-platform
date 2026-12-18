<script setup lang="ts">
import ThemeStatusIcon from '@/ui-foundation/ThemeStatusIcon.vue';
import { usesStarboundFields } from '@/ui-foundation/starboundFields';
defineProps<{ kind: 'reminder'|'queue'|'connection'|'offline'|'learning'|'release'|'operations'|'reflection'; title: string; message?: string; compact?: boolean }>();
const labels={reminder:'站内事项提醒',queue:'离线入队提示',connection:'连接状态',offline:'连接状态',learning:'首次使用教学',release:'本版更新亮点',operations:'运行状态提示',reflection:'日复盘引导'};
const paths={
  reminder:'M5 17h14l-2-4V8a5 5 0 0 0-10 0v5Zm4 3a3 3 0 0 0 6 0M12 1v2',
  queue:'M20 8a8 8 0 0 0-14-3L3 8m0-5v5h5m-4 8a8 8 0 0 0 14 3l3-3m0 5v-5h-5',
  connection:'M3 7a14 14 0 0 1 18 0M6 11a9 9 0 0 1 12 0m-9 4a4 4 0 0 1 6 0m-3 4h.01',
  offline:'M3 8a16 16 0 0 1 3-2m4-2a15 15 0 0 1 11 4M6 12a10 10 0 0 1 3-2m5 0a10 10 0 0 1 4 2m-9 4a5 5 0 0 1 3-1m0 5h.01M3 3l18 18',
  learning:'m2 8 10-5 10 5-10 5Zm4 3v5a11 11 0 0 0 12 0v-5m4-3v9',
  release:'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 13h8m-8 4h8',
  operations:'M2 12h5l3-7 4 14 3-7h5',
  reflection:'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 13h8m-8 4h8',
};
</script>

<template>
  <aside class="pc-work-notice" :class="[`pc-work-notice--${kind}`,{'pc-work-notice--paired':kind==='connection'||kind==='reminder'||kind==='learning'||kind==='release'||kind==='reflection','pc-work-notice--compact':compact&&!usesStarboundFields(),'pc-work-notice--star':usesStarboundFields()}]" :role="kind==='release'?'status':undefined" :aria-label="labels[kind]">
    <span class="pc-work-notice-icon"><ThemeStatusIcon v-if="kind==='connection'||kind==='offline'" :name="kind==='offline'?'offline':'sync'"/><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path :d="paths[kind]"/></svg></span>
    <div class="pc-work-notice-copy" :role="kind==='queue'||kind==='operations'?'status':undefined">
      <strong>{{title}}</strong>
      <p v-if="message">{{message}}</p>
      <slot name="detail"/>
    </div>
    <div class="pc-work-notice-actions"><slot/></div>
  </aside>
</template>

<style scoped>
.pc-work-notice{display:grid;grid-template-columns:34px minmax(0,1fr) auto;gap:8px 12px;align-items:center;width:calc(100% - 32px);max-width:1320px;margin:8px auto;padding:9px 12px;border:1px solid var(--line);border-inline-start:3px solid var(--blue);border-radius:8px;background:var(--paper);color:var(--ink)}
.pc-work-notice-icon{display:grid;place-items:center;width:34px;height:34px;border-radius:6px;background:var(--blue-soft);color:var(--blue)}
.pc-work-notice-icon svg{width:18px;height:18px}
:global(html[data-ui-theme="stars"] .pc-work-notice-icon>.theme-status-icon){width:18px;height:18px;margin:0}
:global(html[data-ui-theme="stars"] .pc-work-notice-icon>.theme-status-icon+svg){display:none}
.pc-work-notice-copy{min-width:0;overflow-wrap:anywhere}.pc-work-notice-copy strong{display:block;font-size:.93rem;line-height:1.3}.pc-work-notice-copy p{margin:3px 0 0;color:var(--muted);font-size:.8rem;line-height:1.4}
.pc-work-notice-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.pc-work-notice-actions :slotted(.btn){display:inline-flex;align-items:center;justify-content:center;min-height:34px;padding:4px 9px;text-align:center;text-decoration:none;font-size:.8rem;line-height:1.35}
.pc-work-notice-actions :slotted(.btn:focus-visible){outline:2px solid var(--blue);outline-offset:2px}
.pc-work-notice-actions :slotted(.notice-quiet){border-color:transparent;background:transparent;color:var(--muted)}
.pc-work-notice-actions :slotted(.notice-quiet:hover){background:var(--blue-soft);color:var(--blue)}
.pc-work-notice--paired{margin-block:5px}
.pc-work-notice--paired .pc-work-notice-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));width:12.5rem}
.pc-work-notice--paired .pc-work-notice-actions :slotted(.btn){min-width:0;overflow-wrap:anywhere}
.pc-work-notice--paired .pc-work-notice-actions :slotted(.notice-quiet){grid-column:2}
.pc-work-notice--compact{padding-block:5px;background:#f7f7f8;border-inline-start-color:var(--line)}
.pc-work-notice--compact .pc-work-notice-icon{width:28px;height:28px}
.pc-work-notice--compact .pc-work-notice-actions :slotted(.btn){min-height:28px}
.pc-work-notice-actions :slotted(.notice-light){background:var(--paper);border-color:var(--line);color:var(--blue)}
.pc-work-notice-actions :slotted(.notice-light:hover){background:var(--blue-soft);border-color:var(--blue)}
.pc-work-notice--queue{max-width:440px;margin-inline:auto 16px;border-inline-start-width:1px}.pc-work-notice--queue .pc-work-notice-icon{background:var(--canvas)}
@media(max-width:620px){.pc-work-notice{grid-template-columns:30px minmax(0,1fr);padding:8px;gap:5px 8px}.pc-work-notice-icon{width:30px;height:30px}.pc-work-notice-actions{grid-column:2}.pc-work-notice--queue{margin-inline:auto}}
@media(max-width:620px){.pc-work-notice--paired .pc-work-notice-actions{width:min(12.5rem,100%)}.pc-work-notice--compact{padding-block:5px}}
.pc-work-notice--star.pc-work-notice--paired .pc-work-notice-actions{width:14.5rem}
@media(max-width:620px){.pc-work-notice--star.pc-work-notice--paired .pc-work-notice-actions{width:min(14.5rem,100%)}}
.pc-work-notice--star.pc-work-notice--paired .pc-work-notice-actions :slotted(.btn){padding-inline:6px}
@media(prefers-reduced-motion:reduce){.pc-work-notice-actions :slotted(.btn){transition:none}}
</style>
