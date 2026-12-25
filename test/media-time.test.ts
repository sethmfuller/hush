import { describe, expect, it } from 'vitest';
import { formatMediaTime } from '../src/shared/media-time';

describe('formatMediaTime', () => {
  it('shows minutes and seconds, and hours when there are any', () => {
    expect(formatMediaTime(0)).toBe('0:00');
    expect(formatMediaTime(123.9)).toBe('2:03');
    expect(formatMediaTime(3723)).toBe('1:02:03');
    expect(formatMediaTime(-0.2)).toBe('0:00');
  });
});
