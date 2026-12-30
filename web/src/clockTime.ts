export const clockMinutePattern = '(?:[01][0-9]|2[0-3]):[0-5][0-9]';
export const clockMinute = new RegExp(`^${clockMinutePattern}$`);
const legacyClock = new RegExp(`^(${clockMinutePattern}):[0-5][0-9](?:\\.[0-9]{1,9})?$`);

/** Read legacy local clock strings without applying time zones or rounding. */
export function displayClockTime(value?: string | null): string {
  return value?.match(legacyClock)?.[1] ?? value ?? '';
}
