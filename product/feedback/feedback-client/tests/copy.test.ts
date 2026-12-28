import { expect, test } from 'bun:test';
import {
  attachmentsText,
  type BugReportNotice,
  DEBUG_INFO_NOTE,
  DESCRIPTION_FULL,
  DROP,
  descriptionFullText,
  FORM,
  MAX_SCREENSHOT_MB,
  noticeText,
  screenshotsText,
  waitingText,
} from '@product/feedback-client/copy';
import { SUBJECT_FEEDBACK } from '@product/feedback-shared/bug-report-subject';

const NOTICES: readonly BugReportNotice[] = [
  'describe',
  'sent',
  'offline',
  'later',
  'limit',
  'failed',
  'screenshot-refresh-failed',
  'too-many',
  'too-many-attachments',
  'too-large',
  'attachment-too-large',
];

// regression: feedback-offered-only-as-bug-report
test('the app offers feedback, never only a bug report', () => {
  expect(FORM.title).toBe('Send feedback');
  expect(FORM.send).toBe('Send feedback');
  expect(SUBJECT_FEEDBACK).toBe('Send feedback about this');
  const said = [
    ...Object.values(FORM),
    ...Object.values(DROP),
    DEBUG_INFO_NOTE,
    SUBJECT_FEEDBACK,
    ...NOTICES.map(noticeText),
    ...[1, 2].flatMap((count) => [
      waitingText(count),
      screenshotsText(count),
      attachmentsText(count),
    ]),
  ];
  for (const text of said)
    expect(text.toLowerCase()).not.toContain('bug report');
});

test('interpolates MAX_SCREENSHOT_MB and formats DESCRIPTION_FULL using intl formatter without hardcoded en-US', () => {
  expect(noticeText('too-large')).toContain(`${MAX_SCREENSHOT_MB} MB`);
  expect(descriptionFullText('en-US')).toBe(
    'Your description is full at 4,000 characters.'
  );
  expect(descriptionFullText('de-DE')).toBe(
    'Your description is full at 4.000 characters.'
  );
  expect(DESCRIPTION_FULL).toContain('Your description is full at ');
});
