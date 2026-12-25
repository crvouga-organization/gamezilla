import { assertCommitDateIso } from '@platform/git-shared/git';
import { dateTimeFormat } from '@platform/intl-format-client/intl-format';

export function formatCommitDate(iso: string, locale: string): string {
  assertCommitDateIso(iso);
  return dateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(iso));
}
