<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';
const props = defineProps<{ open: boolean; title: string; titleId: string; busy?: boolean; initialFocus?: string; exactBackdrop?: boolean; fitWebViewport?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
const webViewport = ref<{height:string;bottom:string}|null>(null);
watch(() => props.open&&props.fitWebViewport, (enabled, _, onCleanup) => {
  const viewport=window.visualViewport;
  if(!enabled||!viewport){webViewport.value=null;return;}
  function fit() {
    if(!viewport||Math.abs(viewport.scale-1)>.01){webViewport.value=null;return;}
    webViewport.value={height:`${Math.floor(viewport.height)}px`,bottom:`${Math.max(0,Math.round(window.innerHeight-viewport.height-viewport.offsetTop))}px`};
  }
  fit();viewport.addEventListener('resize',fit);viewport.addEventListener('scroll',fit);
  onCleanup(()=>{viewport.removeEventListener('resize',fit);viewport.removeEventListener('scroll',fit);});
},{immediate:true});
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
watch([() => props.open, dialog], async ([open]) => {
  if (open && dialog.value && !dialog.value.open) {
    oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.value.showModal();
    if (props.initialFocus) { await nextTick(); if (props.open) dialog.value.querySelector<HTMLElement>(props.initialFocus)?.focus(); }
  } else if (!open) { clearBackdrop(); dialog.value?.close(); unlock(); }
}, { flush: 'post', immediate: true });
onBeforeUnmount(() => { dialog.value?.close(); unlock(); });
</script>
<template>
  <dialog ref="dialog" class="app-sheet" :class="{'app-sheet--footer':$slots.footer,'app-sheet--web-fit':webViewport}" :style="webViewport?{'--web-sheet-height':webViewport.height,'--web-sheet-bottom':webViewport.bottom}:undefined" :aria-labelledby="titleId" @cancel="requestClose" @close="unlock" @pointerdown="onPointerDown" @pointerup="onPointerUp" @pointercancel="clearBackdrop" @click="onDialogClick">
    <header class="sheet-header"><h2 :id="titleId" tabindex="-1">{{ title }}</h2><button type="button" class="sheet-close" :disabled="busy" aria-label="关闭面板" @click="requestClose()"><AppIcon name="close"/></button></header>
    <div class="sheet-content"><slot /></div>
    <footer v-if="$slots.footer" class="sheet-footer"><slot name="footer"/></footer>
  </dialog>
</template>
<style scoped>
.app-sheet--footer .sheet-content{flex:1 1 auto;scroll-padding-block:12px}
.app-sheet--footer .sheet-header,.sheet-footer{flex:0 0 auto}
.sheet-footer{min-width:0;border-top:1px solid var(--line);background:var(--paper)}
@media(max-width:700px),(max-height:500px) and (pointer:coarse){
 dialog.app-sheet.app-sheet--web-fit[open]{height:min(94dvh,var(--web-sheet-height));max-height:var(--web-sheet-height);bottom:var(--web-sheet-bottom)}
 .app-sheet--web-fit .sheet-header{flex:none}
 .app-sheet--web-fit .sheet-content{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;scroll-padding-block:12px}
 .app-sheet.app-sheet--web-fit :deep(:is(input:not([type=checkbox]):not([type=radio]):not([type=color]),textarea,select)){font-size:16px}
}
</style>
