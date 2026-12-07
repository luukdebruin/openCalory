import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLoggerStore } from '../logger-store';

const LATE_EVENING = new Date(2026, 11, 7, 23, 59);
const NEXT_MORNING = new Date(2026, 11, 8, 7, 30);

describe('logger store day rollover', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('moves the active date to the new day when the user was on today', () => {
    vi.useFakeTimers();
    vi.setSystemTime(LATE_EVENING);
    useLoggerStore.setState({ todayIso: '2026-12-07', activeDate: '2026-12-07' });

    vi.setSystemTime(NEXT_MORNING);
    useLoggerStore.getState().rollToToday();

    expect(useLoggerStore.getState().activeDate).toBe('2026-12-08');
    expect(useLoggerStore.getState().todayIso).toBe('2026-12-08');
  });

  it('keeps a past date the user picked on purpose', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NEXT_MORNING);
    useLoggerStore.setState({ todayIso: '2026-12-07', activeDate: '2026-12-03' });

    useLoggerStore.getState().rollToToday();

    expect(useLoggerStore.getState().activeDate).toBe('2026-12-03');
    expect(useLoggerStore.getState().todayIso).toBe('2026-12-08');
  });
});
