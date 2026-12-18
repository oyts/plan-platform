import { usesDesktopWorkspaceLayout } from '@/workspaceLayout';
import { uiPreferences } from '@/uiPreferences';
import './starbound-fields.css';

export const usesStarboundFields=()=>usesDesktopWorkspaceLayout()&&uiPreferences.theme==='stars';
