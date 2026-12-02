<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';
const props = defineProps<{ open: boolean; title: string; titleId: string; busy?: boolean; exactBackdrop?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
let oldOverflow: string | undefined;
function unlock() { if (oldOverflow !== undefined) { document.body.style.overflow = oldOverflow; oldOverflow = undefined; } }
function requestClose(event?: Event) { event?.preventDefault(); if (!props.busy) emit('close'); }
function outside(event: MouseEvent) {
  const bounds = dialog.value?.getBoundingClientRect();
  return !!bounds && (event.clientX < bounds.left || event.clientX >= bounds.right || event.clientY < bounds.top || event.clientY >= bounds.bottom);
}
let backdropPointer: number | null = null;
let backdropReleased = false;
function clearBackdrop() { backdropPointer = null; backdropReleased = false; }
function onPointerDown(event: PointerEvent) {
  if (!event.isPrimary) return;
  clearBackdrop();
  if (event.button === 0 && event.target === dialog.value && outside(event)) backdropPointer = event.pointerId;
}
function onPointerUp(event: PointerEvent) {
  if (!event.isPrimary) return;
  backdropReleased = backdropPointer === event.pointerId && event.target === dialog.value && outside(event);
  backdropPointer = null;
}
function onDialogClick(event: MouseEvent) {
  const closeBackdrop = backdropReleased && event.target === dialog.value && event.detail > 0 && outside(event);
  clearBackdrop();
  if (closeBackdrop) requestClose();
}
watch([() => props.open, dialog], ([open]) => {
  if (open && dialog.value && !dialog.value.open) {
    oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.value.showModal();
  } else if (!open) { clearBackdrop(); dialog.value?.close(); unlock(); }
}, { flush: 'post', immediate: true });
onBeforeUnmount(() => { dialog.value?.close(); unlock(); });
</script>
<template>
  <dialog ref="dialog" class="app-sheet" :class="{'app-sheet--footer':$slots.footer}" :aria-labelledby="titleId" @cancel="requestClose" @close="unlock" @pointerdown="onPointerDown" @pointerup="onPointerUp" @pointercancel="clearBackdrop" @click="onDialogClick">
    <header class="sheet-header"><h2 :id="titleId">{{ title }}</h2><button type="button" class="sheet-close" :disabled="busy" aria-label="关闭面板" @click="requestClose()"><AppIcon name="close"/></button></header>
    <div class="sheet-content"><slot /></div>
    <footer v-if="$slots.footer" class="sheet-footer"><slot name="footer"/></footer>
  </dialog>
</template>
<style scoped>
.app-sheet--footer .sheet-content{flex:1 1 auto;scroll-padding-block:12px}
.app-sheet--footer .sheet-header,.sheet-footer{flex:0 0 auto}
.sheet-footer{min-width:0;border-top:1px solid var(--line);background:var(--paper)}
</style>
