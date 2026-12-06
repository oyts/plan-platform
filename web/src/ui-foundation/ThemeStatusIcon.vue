<script setup lang="ts">
import { computed } from 'vue';
import offline from './icons/offline.svg';
import sync from './icons/sync.svg';
import conflict from './icons/conflict.svg';
import update from './icons/export.svg';
import ai from './icons/ai.svg';
const props = defineProps<{ name: 'offline' | 'sync' | 'conflict' | 'update' | 'ai' }>();
const icon = computed(() => ({ offline, sync, conflict, update, ai })[props.name]);
</script>
<template><img class="theme-status-icon" :src="icon" alt="" aria-hidden="true" width="20" height="20" /></template>
<style>
.theme-status-icon { display: none; }
html[data-ui-theme="stars"] .theme-status-icon { display:inline-block; width:20px; height:20px; vertical-align:-4px; margin-right:8px; }
</style>
