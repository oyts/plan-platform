<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps<{ count: number; labelledBy: string }>();
const value = defineModel<number>({ required: true });
const scroller = ref<HTMLElement>(), row = ref<HTMLElement>();
const repeat = 9;
const middle = Math.floor(repeat / 2);
const digits = computed(() => Array.from({ length: repeat * props.count }, (_, index) => format(wrap(index))));
const wrap = (index: number) => (index % props.count + props.count) % props.count;
const format = (number: number) => String(number).padStart(2, '0');
const keySteps: Readonly<Record<string, number | undefined>> = { ArrowUp: -1, ArrowDown: 1, PageUp: -5, PageDown: 5 };
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let pointerDown = false;

function stepHeight() { return row.value?.offsetHeight ?? 0; }
function position() {
  const height = stepHeight();
  return height && scroller.value ? scroller.value.scrollTop / height : middle * props.count + value.value;
}
function readCentered() { return wrap(Math.round(position())); }
function scrollToSlot(index: number) {
  const node = scroller.value;
  if (node) node.scrollTop = index * stepHeight();
}
function jumpTo(next: number) {
  value.value = wrap(next);
  scrollToSlot(middle * props.count + value.value);
}
function settle() {
  clearTimeout(idleTimer);
  if (pointerDown || !scroller.value) return;
  const index = position(), nearest = Math.round(index);
  value.value = wrap(nearest);
  // Rebase only after the browser's touch momentum has finished. Keep the
  // phase within the selected period when recentering a partly scrolled row.
  if (nearest < props.count * 2 || nearest >= props.count * (repeat - 2)) {
    scrollToSlot(middle * props.count + value.value + index - nearest);
  }
}
function onScroll() {
  value.value = readCentered();
  clearTimeout(idleTimer);
  idleTimer = setTimeout(settle, 150);
}
function beforeWheel() {
  const index = position(), nearest = Math.round(index);
  // Trackpad and wheel gestures can continue without a scrollend between events.
  if (nearest < props.count || nearest >= props.count * (repeat - 1)) {
    scrollToSlot(middle * props.count + wrap(nearest) + index - nearest);
  }
}
function choose(index: number) {
  value.value = wrap(index);
  scrollToSlot(index);
  scroller.value?.focus({ preventScroll: true });
}
function key(event: KeyboardEvent) {
  const current = Math.round(position());
  const delta = keySteps[event.key];
  if (delta !== undefined) {
    event.preventDefault();
    const target = current + delta;
    if (target < props.count || target >= props.count * (repeat-1)) jumpTo(target);
    else choose(target);
  } else if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault();
    jumpTo(event.key === 'Home' ? 0 : props.count - 1);
  }
}
function release() {
  pointerDown = false;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(settle, 150);
}
watch(value, next => { if (readCentered() !== next) jumpTo(next); });
onMounted(() => jumpTo(value.value));
onBeforeUnmount(() => clearTimeout(idleTimer));
defineExpose({ readCentered, jumpTo, focus: () => scroller.value?.focus({ preventScroll: true }) });
</script>

<template>
  <div class="cycle-time-wheel">
    <div class="cycle-time-band" aria-hidden="true"/>
    <div ref="scroller" class="cycle-time-scroll" role="spinbutton" tabindex="0"
      :aria-labelledby="labelledBy" aria-valuemin="0" :aria-valuemax="count - 1"
      :aria-valuenow="value" :aria-valuetext="format(value)"
      @scroll.passive="onScroll" @scrollend="settle" @wheel.passive="beforeWheel" @keydown="key"
      @touchstart.passive="pointerDown=true" @touchend.passive="release" @touchcancel.passive="release">
      <div class="cycle-time-track" aria-hidden="true">
        <div v-for="(digit,index) in digits" :key="index" :ref="index===0 ? node=>row=node as HTMLElement : undefined"
          class="cycle-time-row" @click="choose(index)">{{ digit }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cycle-time-wheel {
  --row-height:38px;
  --viewport-height:calc(5 * var(--row-height));
  position:relative; isolation:isolate; min-width:0; border:1px solid var(--line); border-radius:8px;
}
.cycle-time-scroll {
  position:relative; height:var(--viewport-height); overflow-y:auto; overscroll-behavior:contain;
  scroll-snap-type:y mandatory; scrollbar-width:none; border-radius:inherit; touch-action:pan-y;
}
.cycle-time-scroll::-webkit-scrollbar{display:none}
.cycle-time-scroll:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.cycle-time-track{padding-block:calc((var(--viewport-height) - var(--row-height)) / 2)}
.cycle-time-row{
  height:var(--row-height); display:grid; place-items:center; scroll-snap-align:center;
  font-variant-numeric:tabular-nums; font-weight:600; cursor:pointer; user-select:none;
}
.cycle-time-band{
  position:absolute; inset:50% 4px auto; transform:translateY(-50%); height:var(--row-height);
  border-block:1px solid var(--wheel-band-line,var(--line-strong)); border-radius:5px;
  background:var(--wheel-band,var(--blue-soft)); pointer-events:none;
}
@media(max-height:500px) { .cycle-time-wheel{--viewport-height:calc(3 * var(--row-height))} }
</style>
