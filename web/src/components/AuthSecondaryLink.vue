<script setup lang="ts">
import type {RouteLocationRaw} from 'vue-router';
import {isSimplePlanDesktop} from '@/pcPlanFields';
defineProps<{to:RouteLocationRaw}>();
</script>
<template><router-link :to="to" :class="{'pc-auth-secondary':isSimplePlanDesktop()}"><slot/></router-link></template>
<style scoped>
.pc-auth-secondary{justify-self:start;display:inline-flex;align-items:center;min-height:34px;padding:5px 9px;border:1px solid var(--line);border-radius:6px;background:var(--paper);color:var(--blue);text-decoration:none;font-size:.875rem;overflow-wrap:anywhere}
.pc-auth-secondary:hover{background:var(--blue-soft)}.pc-auth-secondary:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
</style>
<style>
html.desktop-client[data-ui-theme="simple"] .auth-page .auth-mark>strong{display:none}
</style>
