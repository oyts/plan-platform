import { nextTick, ref, watch, type Ref } from 'vue';

// Android can resize the layout viewport, while mobile browsers often resize only the visual viewport.
export function useCompactWorkspaceViewport(enabled: Ref<boolean>) {
  const shortViewport = ref(false);
  const quickKeyboardOpen = ref(false);
  const keyboardInset = ref(0);

  watch(enabled, (active, _, onCleanup) => {
    if (!active) return;
    const viewport = window.visualViewport;
    let width = 0;
    let fullHeight = 0;
    let frame = 0;
    function measure() {
      frame = 0;
      if (viewport && Math.abs(viewport.scale - 1) > .01) {
        shortViewport.value = false;
        quickKeyboardOpen.value = false;
        keyboardInset.value = 0;
        return;
      }
      const height = viewport?.height ?? window.innerHeight;
      const top = viewport?.offsetTop ?? 0;
      const layoutWidth = window.innerWidth;
      const focused = document.activeElement;
      const form = focused instanceof HTMLInputElement
        ? focused.closest<HTMLFormElement>('[data-mobile-quick-record]')
        : null;
      if (width !== layoutWidth) {
        width = layoutWidth;
        fullHeight = form ? 0 : height;
      }
      if (!form) fullHeight = Math.max(fullHeight, height);
      shortViewport.value = height < 300;
      const obscured = Math.max(window.innerHeight - height, fullHeight - height);
      quickKeyboardOpen.value = !!form && (obscured >= 90 || (!fullHeight && width >= 500 && height < 300));
      keyboardInset.value = quickKeyboardOpen.value ? Math.max(0, Math.ceil(window.innerHeight - height - top)) : 0;
      if (!form || !quickKeyboardOpen.value) return;

      void nextTick(() => {
        if (!quickKeyboardOpen.value || !form.isConnected || document.activeElement !== focused) return;
        const bounds = form.getBoundingClientRect();
        const safeTop = top + 8;
        const safeBottom = top + height - 8;
        const delta = bounds.top < safeTop ? bounds.top - safeTop : Math.max(0, bounds.bottom - safeBottom);
        if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: 'instant' });
      });
    }
    function schedule() {
      if (!frame) frame = window.requestAnimationFrame(measure);
    }
    window.addEventListener('resize', schedule);
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    document.addEventListener('focusin', schedule);
    document.addEventListener('focusout', schedule);
    schedule();
    onCleanup(() => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
      document.removeEventListener('focusin', schedule);
      document.removeEventListener('focusout', schedule);
      shortViewport.value = false;
      quickKeyboardOpen.value = false;
      keyboardInset.value = 0;
    });
  }, { immediate: true, flush: 'post' });

  return { shortViewport, quickKeyboardOpen, keyboardInset };
}
