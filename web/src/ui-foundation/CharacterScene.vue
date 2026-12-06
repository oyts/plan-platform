<script setup lang="ts">
import { uiPreferences } from '@/uiPreferences';
import tanglu from './characters/tanglu-ui-v1.webp';
import chengling from './characters/chengling-ui-v1.webp';
</script>
<template><div v-if="uiPreferences.theme === 'stars' && uiPreferences.showIp" class="character-scene" aria-hidden="true"><span class="scene-orbit"/><img class="scene-tanglu" :src="tanglu" alt=""/><img class="scene-chengling" :src="chengling" alt=""/></div></template>
