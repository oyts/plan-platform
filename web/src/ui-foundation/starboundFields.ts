import { computed, inject, provide, type ComputedRef, type InjectionKey } from 'vue';
import { usesDesktopWorkspaceLayout } from '@/workspaceLayout';
import { uiPreferences } from '@/uiPreferences';
import './starbound-fields.css';

export const usesStarboundFields=()=>usesDesktopWorkspaceLayout()&&uiPreferences.theme==='stars';

const context: InjectionKey<ComputedRef<boolean>> = Symbol('starbound-fields');

export function provideStarboundFields(usesThemedWorkspace: () => boolean) {
  const themed = computed(() => (usesDesktopWorkspaceLayout() || usesThemedWorkspace()) && uiPreferences.theme === 'stars');
  provide(context, themed);
  return themed;
}

export function useStarboundFields() {
  return inject(context, () => computed(usesStarboundFields), true);
}
