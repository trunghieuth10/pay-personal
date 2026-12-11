import { describe, expect, it } from 'vitest';
import { DEFAULT_DEDUPE_WINDOW_SECONDS, resolveDedupeWindowMs } from '../src/worker/pipeline';

describe('dedupe time window helper', () => {
  it('defaults to 10 minutes (600s) when unset or invalid', () => {
    expect(DEFAULT_DEDUPE_WINDOW_SECONDS).toBe(600);
    expect(resolveDedupeWindowMs(undefined)).toBe(600_000);
    expect(resolveDedupeWindowMs(null)).toBe(600_000);
    expect(resolveDedupeWindowMs(Number.NaN)).toBe(600_000);
  });

  it('supports seconds, minutes, hours and clamps between 0 and 24h', () => {
    expect(resolveDedupeWindowMs(0)).toBe(0);
    expect(resolveDedupeWindowMs(-10)).toBe(0);
    expect(resolveDedupeWindowMs(45)).toBe(45_000);
    expect(resolveDedupeWindowMs(300)).toBe(300_000);
    expect(resolveDedupeWindowMs(3600)).toBe(3_600_000);
    expect(resolveDedupeWindowMs(100_000)).toBe(86_400_000);
  });
});
