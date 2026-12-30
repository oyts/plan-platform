import { validScheduleDate } from '@/scheduleWindow';
import { clockMinute } from '@/clockTime';
export const cleanChecklist = (items: string[]) => items.map(item => item.trim()).filter(Boolean);
export const validPlanDate = (date: string, min?: string, max?: string) => validScheduleDate(date) && (!min || date >= min) && (!max || date <= max);
export const validPlanTime = (value: string) => !value || clockMinute.test(value);
