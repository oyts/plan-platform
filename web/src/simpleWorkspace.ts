import {isNativeClient} from '@/desktop';
import {isSimplePlanDesktop} from '@/pcPlanFields';
import {uiPreferences} from '@/uiPreferences';

export const isSimpleWebWorkspace = () => !isNativeClient() && uiPreferences.theme === 'simple';
// Opt in on reviewed workspace pages only. Device actions still use their own capability checks.
export const hasSimpleWorkspaceLayout = () => isSimplePlanDesktop() || isSimpleWebWorkspace();
