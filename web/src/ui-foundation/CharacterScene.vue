<script setup lang="ts">
import { uiPreferences } from '@/uiPreferences';
import { usesDesktopWorkspaceLayout } from '@/workspaceLayout';
import duoHearts from './motifs/duo-hearts.svg';
import tanglu from './characters/tanglu-ui-v1.webp';
import chengling from './characters/chengling-ui-v1.webp';
defineProps<{ workspaceArt?: boolean }>();
const desktop = usesDesktopWorkspaceLayout();
</script>
<template><div v-if="uiPreferences.theme === 'stars'" class="character-scene" aria-hidden="true">
  <img v-if="desktop || workspaceArt" class="scene-duo-hearts" :src="duoHearts" alt="" draggable="false"/>
  <template v-else><span class="scene-orbit"/><img class="scene-tanglu" :src="tanglu" alt=""/><img class="scene-chengling" :src="chengling" alt=""/></template>
</div></template>
