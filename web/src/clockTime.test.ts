import { describe, expect, it } from 'vitest';
import { clockMinute, displayClockTime } from './clockTime';
import { validPlanTime } from './pcPlanFields';

describe('minute clock fields', () => {
  it('reads older seconds without rounding across a minute or date', () => {
    expect(displayClockTime('23:59:59')).toBe('23:59');
    expect(displayClockTime('00:00:25.123456')).toBe('00:00');
    expect(displayClockTime('09:17')).toBe('09:17');
  });

  it('keeps an empty optional field empty and rejects invalid input', () => {
    expect(displayClockTime(null)).toBe('');
    expect(validPlanTime('')).toBe(true);
    expect(clockMinute.test('')).toBe(false);
    expect(validPlanTime('23:59:25')).toBe(false);
    expect(clockMinute.test(displayClockTime('24:02:25'))).toBe(false);
    expect(clockMinute.test(displayClockTime('23:59:70'))).toBe(false);
  });
});
