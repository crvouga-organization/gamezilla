// @io-wall-ok locale
import { dateTimeFormat } from '@platform/intl-format-client/intl-format';

export function feedDayKey(at: number | null): string {
  if (at === null) return '';
  const day = new Date(at);
  return `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`;
}

export function formatFeedDay(at: number | null, locale: string): string {
  if (at === null) return '';
  return dateTimeFormat(locale, { dateStyle: 'medium' }).format(at);
}

export function formatFeedTime(at: number | null, locale: string): string {
  if (at === null) return '';
  return dateTimeFormat(locale, { timeStyle: 'short' }).format(at);
}
