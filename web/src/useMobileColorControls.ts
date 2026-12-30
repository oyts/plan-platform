import { computed } from 'vue';
import { isAndroid, isNativeClient } from '@/desktop';
import { useMobileLayout } from '@/useMobileLayout';

export function useMobileColorControls() {
  const mobile = useMobileLayout(), touch = window.matchMedia('(pointer: coarse)');
  return computed(() => isAndroid() || (!isNativeClient() && mobile.value && touch.matches));
}
