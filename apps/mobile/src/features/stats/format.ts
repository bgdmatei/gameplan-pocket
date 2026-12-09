export const MISSING = '—';

const usable = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const grouped = (value: number): string =>
  String(Math.floor(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export const formatCount = (value: number | null | undefined): string =>
  usable(value) ? grouped(value) : MISSING;

export const formatHoursFigure = (minutes: number | null | undefined): string => {
  if (!usable(minutes)) return MISSING;
  return minutes > 0 && minutes < 60 ? '<1' : grouped(minutes / 60);
};

export const formatDuration = (minutes: number | null | undefined): string => {
  if (!usable(minutes)) return MISSING;
  if (minutes > 0 && minutes < 60) return `${String(Math.floor(minutes))} min`;
  return `${grouped(minutes / 60)} h`;
};

export const formatPercent = (rate: number | null | undefined): string =>
  usable(rate) && rate <= 1 ? `${String(Math.round(rate * 100))}%` : MISSING;

export const formatStars = (stars: number | null | undefined): string =>
  usable(stars) && stars <= 5 ? stars.toFixed(1) : MISSING;

export const barShare = (value: number, largest: number): number =>
  usable(value) && usable(largest) && largest > 0 ? Math.min(1, value / largest) : 0;
