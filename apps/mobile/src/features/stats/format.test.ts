import { describe, expect, it } from 'vitest';
import {
  barShare,
  formatCount,
  formatDuration,
  formatHoursFigure,
  formatPercent,
  formatStars,
} from './format';

describe('stats formatting', () => {
  // The attack: a crafted value that slipped past storage must read as "—", never NaN.
  it.each([
    ['count', formatCount(1234567), '1,234,567'],
    ['hours figure', formatHoursFigure(74_100), '1,235'],
    ['hours figure under an hour', formatHoursFigure(45), '<1'],
    ['duration in hours', formatDuration(612 * 60 + 59), '612 h'],
    ['duration under an hour', formatDuration(45), '45 min'],
    ['no playtime', formatDuration(0), '0 h'],
    ['percent', formatPercent(0.4166), '42%'],
    ['stars', formatStars(3.8), '3.8'],
    ['NaN count', formatCount(Number.NaN), '—'],
    ['infinite hours', formatHoursFigure(Number.POSITIVE_INFINITY), '—'],
    ['negative duration', formatDuration(-5), '—'],
    ['no completion rate', formatPercent(null), '—'],
    ['rate over 100%', formatPercent(1.5), '—'],
    ['stars over five', formatStars(7), '—'],
  ])('%s', (_, actual, expected) => {
    expect(actual).toBe(expected);
  });

  it('sizes a bar by its share of the largest, never past full or below empty', () => {
    expect([
      barShare(50, 200),
      barShare(300, 200),
      barShare(Number.NaN, 200),
      barShare(10, 0),
    ]).toEqual([0.25, 1, 0, 0]);
  });
});
