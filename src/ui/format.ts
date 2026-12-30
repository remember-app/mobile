import { i18n, locale } from './i18n';

export function number(value: number, digits = 1): string {
  return new Intl.NumberFormat(locale(), { maximumFractionDigits: digits }).format(value);
}

export function gigabytes(value: number): string {
  return `${number(value)} ${i18n.t('unit.gb')}`;
}

export function megabytes(bytes: number): string {
  return `${number(bytes / 1024 / 1024, 2)} ${i18n.t('unit.mb')}`;
}

export function sizeParts(bytes: number): { value: string; unit: string } {
  if (bytes >= 1024 ** 3) {
    return { value: number(bytes / 1024 ** 3, 1), unit: i18n.t('unit.gb') };
  }
  const mb = bytes / 1024 ** 2;
  return { value: number(mb, mb < 1 ? 2 : 0), unit: i18n.t('unit.mb') };
}

export function size(bytes: number): string {
  const parts = sizeParts(bytes);
  return `${parts.value} ${parts.unit}`;
}

const moneyDigits = (amount: number): number => (Math.abs(amount) < 0.01 ? 4 : 2);

// Внутри баланс считается в нано-долларах, но наружу отдаётся токенами:
// это внутренний лимит, который выдаётся бесплатно, а не деньги.
export function money(nanos: number): string {
  const amount = nanos / 1_000_000_000;
  const value = new Intl.NumberFormat(locale(), {
    minimumFractionDigits: 0,
    maximumFractionDigits: moneyDigits(amount),
  }).format(amount);
  return `${value} ${i18n.t('unit.tokens', { count: amount })}`;
}

export function moneyNumber(nanos: number): string {
  const dollars = nanos / 1_000_000_000;
  return new Intl.NumberFormat(locale(), {
    minimumFractionDigits: 0,
    maximumFractionDigits: moneyDigits(dollars),
  }).format(dollars);
}

export function dayMonth(value: Date): string {
  return new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'long' }).format(value);
}

export function dateRange(start: Date, end: Date | null): string {
  if (!end || dayMonth(start) === dayMonth(end)) return dayMonth(start);
  return `${dayMonth(start)} — ${dayMonth(end)}`;
}

export function numericDay(value: Date): string {
  return new Intl.DateTimeFormat(locale(), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(value);
}

export function fullDay(value: Date): string {
  return new Intl.DateTimeFormat(locale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(value);
}

export function monthYear(value: Date): string {
  return new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' }).format(value);
}

export function time(value: Date): string {
  return new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit' }).format(value);
}

export function dateTime(value: Date): string {
  const text = new Intl.DateTimeFormat(locale(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(value);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function duration(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export function videoDuration(seconds: number | null | undefined): string {
  return seconds !== null && seconds !== undefined && seconds > 0 ? duration(seconds) : '-0:00';
}

const SCORE_RED = [255, 59, 48] as const;
const SCORE_YELLOW = [255, 204, 0] as const;
const SCORE_GREEN = [52, 199, 89] as const;

export function scoreColor(score: number): string {
  const value = Math.min(Math.max(score, 0), 10) / 10;
  const [from, to, part] =
    value < 0.5
      ? ([SCORE_RED, SCORE_YELLOW, value / 0.5] as const)
      : ([SCORE_YELLOW, SCORE_GREEN, (value - 0.5) / 0.5] as const);
  const channel = (index: 0 | 1 | 2) => Math.round(from[index] + (to[index] - from[index]) * part);
  return `rgb(${channel(0)}, ${channel(1)}, ${channel(2)})`;
}
