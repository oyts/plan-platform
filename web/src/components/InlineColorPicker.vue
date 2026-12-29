<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue';
import { hexToHsv, hexToRgb, hsvToHex, normalizeHex, rgbToHex, type HsvColor } from '@/colors';
import { isAndroid } from '@/desktop';

const props = defineProps<{ modelValue: string; label: string; disabled?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [color: string]; 'open-change': [open: boolean] }>();
const uid = useId();
const trigger = ref<HTMLButtonElement>(), plane = ref<HTMLElement>();
const open = ref(false), original = ref(''), draft = ref(''), hex = ref('');
const rgb = ref<(string | number)[]>([]);
const error = ref<'HEX' | 'RGB' | null>(null);
const hsv = ref<HsvColor>({ hue: 0, saturation: 0, brightness: 0 });
const originalValue = computed(() => normalizeHex(props.modelValue) ?? '#002FA7');
const percent = (value: number) => Math.round(100 * value);
const clamp = (value: number) => Math.min(1, Math.max(0, value));
let pointer: number | null = null, rememberedHue = 0;

function applyPrecise(color: string) {
  draft.value = color;
  hsv.value = hexToHsv(color, hsv.value.hue)!;
}
function show() {
  if (props.disabled) return;
  original.value = originalValue.value;
  hsv.value = hexToHsv(original.value, rememberedHue)!;
  draft.value = hex.value = original.value;
  rgb.value = hexToRgb(original.value)!;
  error.value = null;
  open.value = true;
  emit('open-change', true);
}
function close(restoreFocus = true) {
  pointer = null;
  open.value = false;
  emit('open-change', false);
  if (restoreFocus) void nextTick(() => trigger.value?.focus());
}
function confirm() {
  if (error.value || props.disabled) return;
  rememberedHue = hsv.value.hue;
  emit('update:modelValue', draft.value);
  close();
}
watch(() => props.disabled, disabled => { if (disabled && open.value) close(false); });
watch(open, (shown, _, cleanup) => {
  // Android's Capacitor back handler handles the inline editor before its parent.
  const BrowserCloseWatcher = (window as Window & { CloseWatcher?: new () => EventTarget & { destroy(): void } }).CloseWatcher;
  if (!shown || isAndroid() || !BrowserCloseWatcher) return;
  const watcher = new BrowserCloseWatcher();
  watcher.addEventListener('close', () => close());
  cleanup(() => watcher.destroy());
});
function updateHsv(components: Partial<HsvColor>) {
  hsv.value = { ...hsv.value, ...components };
  draft.value = hex.value = hsvToHex(hsv.value);
  rgb.value = hexToRgb(draft.value)!;
  error.value = null;
}
function setHex(text: string) {
  hex.value = text;
  const next = normalizeHex(text);
  error.value = next ? null : 'HEX';
  if (next) {
    rgb.value = hexToRgb(next)!;
    applyPrecise(next);
  }
}
function setRgb(index: number, text: string) {
  rgb.value[index] = text;
  const next = rgbToHex(rgb.value);
  error.value = next ? null : 'RGB';
  if (next) {
    hex.value = next;
    applyPrecise(next);
  }
}
function point(event: PointerEvent) {
  const box = plane.value?.getBoundingClientRect();
  if (!box?.width || !box.height) return;
  updateHsv({ saturation: clamp((event.clientX - box.left) / box.width), brightness: clamp(1 - (event.clientY - box.top) / box.height) });
}
function start(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0) return;
  pointer = event.pointerId;
  plane.value?.setPointerCapture(pointer);
  point(event);
}
function move(event: PointerEvent) { if (pointer === event.pointerId) point(event); }
function end(event: PointerEvent) { if (pointer === event.pointerId) pointer = null; }
function adjust(event: KeyboardEvent) {
  const increment = event.shiftKey ? 0.1 : 0.01;
  const { saturation, brightness } = hsv.value;
  switch (event.key) {
    case 'ArrowLeft': updateHsv({ saturation: clamp(saturation - increment) }); break;
    case 'ArrowRight': updateHsv({ saturation: clamp(saturation + increment) }); break;
    case 'ArrowDown': updateHsv({ brightness: clamp(brightness - increment) }); break;
    case 'ArrowUp': updateHsv({ brightness: clamp(brightness + increment) }); break;
    default: return;
  }
  event.preventDefault();
}
</script>

<template>
  <div class="inline-color">
    <button ref="trigger" class="btn color-open" type="button" :aria-label="`自定义${label}`"
      :aria-expanded="open" :aria-controls="`${uid}-editor`" :disabled="disabled" @click="open ? close() : show()">
      <i class="color-sample" aria-hidden="true" :style="{background:originalValue}"/>自定义
      <span class="color-value">{{ originalValue }}</span>
    </button>
    <section v-if="open" :id="`${uid}-editor`" class="color-editor" :aria-label="`自定义${label}`" data-inline-color-editor
      @cancel-inline-color.stop="close()" @keydown.escape.stop.prevent="close()">
      <div ref="plane" class="color-plane" tabindex="0" role="slider" aria-label="饱和度与明度"
        aria-valuemin="0" aria-valuemax="100" :aria-valuenow="percent(hsv.saturation)"
        :aria-valuetext="`饱和度 ${percent(hsv.saturation)}%，明度 ${percent(hsv.brightness)}%`"
        :aria-describedby="`${uid}-hint`"
        :style="{'--hue':hsv.hue,'--saturation':`${hsv.saturation * 100}%`,'--top':`${(1 - hsv.brightness) * 100}%`}"
        @keydown="adjust" @pointerdown="start" @pointermove="move" @pointerup="end" @pointercancel="end" @lostpointercapture="end">
        <i class="color-handle" aria-hidden="true"/>
      </div>
      <p :id="`${uid}-hint`" class="color-hint">左右调饱和度，上下调明度。</p>
      <label class="color-hue">色相
        <input type="range" min="0" max="359" step="1" :value="Math.round(hsv.hue) % 360"
          :aria-valuetext="`${Math.round(hsv.hue) % 360} 度`"
          @input="updateHsv({hue:Number(($event.target as HTMLInputElement).value)})"/>
      </label>
      <div class="color-comparison">
        <span><i class="color-sample" aria-hidden="true" :style="{background:original}"/>原色 <code>{{ original }}</code></span>
        <span><i class="color-sample" aria-hidden="true" :style="{background:draft}"/>新色 <code>{{ draft }}</code></span>
      </div>
      <div class="color-precise" @keydown.enter.stop.prevent>
        <label>HEX<input :value="hex" maxlength="7" autocomplete="off" autocapitalize="characters" :aria-invalid="error==='HEX'"
          :aria-describedby="error==='HEX' ? `${uid}-error` : undefined" @input="setHex(($event.target as HTMLInputElement).value)"/></label>
        <div class="color-precise-rgb">
          <label v-for="(channel,index) in ['R','G','B']" :key="channel">{{ channel }}
            <input :value="rgb[index]" maxlength="3" inputmode="numeric" :aria-invalid="error==='RGB'"
              :aria-describedby="error==='RGB' ? `${uid}-error` : undefined" @input="setRgb(index,($event.target as HTMLInputElement).value)"/>
          </label>
        </div>
      </div>
      <p v-if="error" :id="`${uid}-error`" class="error-text" role="alert">{{ error==='HEX' ? '请输入 3 或 6 位十六进制颜色。' : 'R、G、B 须为 0 至 255 的整数。' }}</p>
      <div class="color-editor-actions">
        <button type="button" class="btn" @click="close()">取消取色</button>
        <button type="button" class="btn primary" :disabled="!!error || disabled" @click="confirm">确定颜色</button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.inline-color,.color-editor{display:grid;gap:8px;min-width:0}
.inline-color .color-open{display:flex;justify-content:flex-start;align-items:center;gap:8px;text-align:start;min-height:44px;width:100%}
.color-open .color-value{margin-inline-start:auto;font-variant-numeric:tabular-nums}
.color-editor{padding:10px;border:1px solid var(--line);border-radius:10px;background:var(--paper);color:var(--ink)}
.color-plane{position:relative;height:clamp(110px,30vw,172px);border:1px solid var(--line-strong);border-radius:8px;touch-action:none;cursor:crosshair;background:linear-gradient(transparent,#000),linear-gradient(90deg,#fff,hsl(var(--hue) 100% 50%))}
.color-handle{position:absolute;left:clamp(8px,var(--saturation),calc(100% - 8px));top:clamp(8px,var(--top),calc(100% - 8px));width:16px;height:16px;transform:translate(-50%,-50%);border:2px solid #fff;border-radius:50%;box-shadow:0 0 0 1px #222;pointer-events:none}
.color-hint{margin:0;color:var(--muted);font-size:.76rem}
.color-editor .color-hue{display:grid;gap:2px}
.color-editor .color-hue input{width:100%;min-height:44px;margin:0;padding:0;border:0;appearance:none;background:none;box-shadow:none;cursor:pointer}
.color-hue input::-webkit-slider-runnable-track{height:12px;border-radius:8px;background:linear-gradient(90deg,red,#ff0,#0f0,#0ff,#00f,#f0f,red)}
.color-hue input::-webkit-slider-thumb{appearance:none;width:20px;height:20px;margin-top:-4px;background:#fff;border:2px solid var(--ink);border-radius:50%}
.color-hue input::-moz-range-track{height:12px;border-radius:8px;background:linear-gradient(90deg,red,#ff0,#0f0,#0ff,#00f,#f0f,red)}
.color-hue input::-moz-range-thumb{width:16px;height:16px;background:#fff;border:2px solid var(--ink);border-radius:50%}
.color-plane:focus-visible,.color-hue input:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.color-comparison,.color-editor-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.color-comparison>span{display:flex;align-items:center;flex-wrap:wrap;gap:4px;font-size:.78rem}
.color-comparison code{white-space:nowrap}
.color-sample{display:inline-block;flex:0 0 20px;height:20px;border:1px solid var(--line-strong);border-radius:4px}
.color-precise,.color-precise-rgb{display:grid;gap:6px}
.color-precise-rgb{grid-template-columns:repeat(3,minmax(0,1fr))}
.color-precise label{display:grid;gap:3px;min-width:0}
.color-precise input{width:100%;min-width:0;min-height:44px;font-variant-numeric:tabular-nums}
.color-precise [aria-invalid=true]{border-color:var(--danger)}
.color-editor-actions>.btn{min-width:0;min-height:44px;white-space:nowrap}
@media (max-height:500px) and (pointer:coarse){.color-plane{height:104px}}
</style>
