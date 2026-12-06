<script setup lang="ts">
defineProps<{ name: 'today' | 'schedule' | 'plans' | 'more' | 'close' | 'route' | 'progress' }>();
</script>
<template>
  <svg class="default-navigation-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <template v-if="name === 'today'"><path d="m3 10 9-7 9 7v10H3Z"/><path d="M9 20v-7h6v7"/></template>
    <template v-else-if="name === 'schedule'"><rect x="3" y="5" width="18" height="16" rx="1"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h3m3 0h2"/></template>
    <template v-else-if="name === 'plans'"><rect x="4" y="3" width="16" height="18" rx="1"/><path d="m7 9 1 1 2-2m3 1h4m-10 6 1 1 2-2m3 1h4"/></template>
    <template v-else-if="name === 'more'"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></template>
    <template v-else-if="name === 'route'"><circle cx="5" cy="5" r="2"/><circle cx="19" cy="19" r="2"/><path d="M7 5h8a4 4 0 0 1 0 8H9a4 4 0 0 0 0 6h8"/></template>
    <template v-else-if="name === 'progress'"><path d="M4 3v18h17M8 17v-5m5 5V8m5 9V4"/></template>
    <path v-else d="m6 6 12 12M6 18 18 6"/>
  </svg>
  <svg class="star-navigation-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <template v-if="name === 'today'"><path d="M4 6l1.5 1.5L8 5M11 6h9M4 12l1.5 1.5L8 11M11 12h9M4 18l1.5 1.5L8 17M11 18h9"/></template>
    <template v-else-if="name === 'schedule'"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01"/></template>
    <template v-else-if="name === 'plans'"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 2v4M16 2v4M4 9h16M8 13h3M8 16h6"/></template>
    <template v-else-if="name === 'more'"><rect x="3" y="4" width="8" height="7" rx="1"/><rect x="13" y="4" width="8" height="7" rx="1"/><rect x="3" y="13" width="8" height="7" rx="1"/><rect x="13" y="13" width="8" height="7" rx="1"/></template>
    <template v-else-if="name === 'route'"><circle cx="5" cy="18" r="2"/><circle cx="19" cy="6" r="2"/><path d="M7 18h5a3 3 0 0 0 0-6h-1a3 3 0 0 1 0-6h6"/></template>
    <template v-else-if="name === 'progress'"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></template>
    <path v-else d="M5 5l14 14M19 5 5 19"/>
  </svg>
</template>
<style>
.star-navigation-icon { display: none; }
html[data-ui-theme="stars"] .star-navigation-icon { display: inline-block; }
html[data-ui-theme="stars"] .default-navigation-icon { display: none; }
</style>
