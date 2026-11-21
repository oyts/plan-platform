import { isDesktop } from '@/desktop';
import { uiPreferences } from '@/uiPreferences';
import { validScheduleDate } from '@/scheduleWindow';
export const isSimplePlanDesktop = () => isDesktop() && uiPreferences.theme === 'simple';
export const cleanChecklist = (items: string[]) => items.map(item => item.trim()).filter(Boolean);
export const validPlanDate = (date: string, min?: string, max?: string) => validScheduleDate(date) && (!min || date >= min) && (!max || date <= max);
export const validPlanTime = (value: string) => !value || /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value);
export const displayPlanTime = (value?: string|null) => value?.endsWith(':00') && value.length === 8 ? value.slice(0,5) : value ?? '';
