<script setup lang="ts">
import { computed } from 'vue';
import {navigationIcons,navigationIconKey} from './navigationIcons';
const props = defineProps<{ path: string }>();
const iconKey = computed(() => navigationIconKey(props.path));
</script>
<template><svg class="feature-icon" :data-icon="iconKey" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path :d="navigationIcons[iconKey]"/></svg></template>
<style>
.feature-icon { display:inline-block; width:20px; height:20px; flex:none; }
</style>
