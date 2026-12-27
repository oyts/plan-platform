import { isAndroid, isDesktop, isNativeClient } from '@/desktop';
import { computed } from 'vue';
import { useMobileLayout } from '@/useMobileLayout';

// A theme only changes visuals. Native operations still use their own capability checks.
export const usesDesktopWorkspaceLayout = () => isDesktop();
export const usesWebWorkspaceLayout = () => !isNativeClient();
export const usesWorkspaceLayout = () => usesDesktopWorkspaceLayout() || usesWebWorkspaceLayout();
export const usesAdminWorkspaceLayout = () => usesWorkspaceLayout() || isAndroid();
const isWorkspacePilotPage = (path: string) =>
  ['/', '/todos', '/schedule', '/routes', '/mainlines', '/route-progress', '/ai',
    '/stats', '/records', '/route-records', '/reviews', '/reflection', '/weekly-review', '/exports',
    '/settings', '/sync', '/offline', '/overview', '/reminders',
    '/templates', '/organize', '/feedback', '/help', '/help/demo', '/desktop'].includes(path) ||
  /^\/plans(?:\/[^/]+(?:\/studio)?)?$/.test(path) || /^\/learn(?:\/[^/]+)?$/.test(path);
export const usesAndroidPilotLayout = (path: string) => isAndroid() && isWorkspacePilotPage(path);
export const usesWebPilotLayout = (path: string) => usesWebWorkspaceLayout() && isWorkspacePilotPage(path);

export function useCompactWorkspacePilot(path: () => string) {
  const mobile = usesWebWorkspaceLayout() ? useMobileLayout() : undefined;
  return computed(() => usesAndroidPilotLayout(path()) || (mobile?.value === true && usesWebPilotLayout(path())));
}
