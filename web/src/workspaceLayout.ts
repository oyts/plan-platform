import { isDesktop, isNativeClient } from '@/desktop';

// A theme only changes visuals. Native operations still use their own capability checks.
export const usesDesktopWorkspaceLayout = () => isDesktop();
export const usesWebWorkspaceLayout = () => !isNativeClient();
export const usesWorkspaceLayout = () => usesDesktopWorkspaceLayout() || usesWebWorkspaceLayout();
