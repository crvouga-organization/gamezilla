// @io-wall-ok platform
/// <reference lib="dom" />

import type { CrashHandler } from '@platform/assert-shared/crash-handler';
import type { Timers } from '@platform/clock-shared/types';

const FAILURE = 'assert-crash-overlay';

import { CRASH_OVERLAY_STYLES } from './recovery-styles';

function serialize(context: Record<string, unknown> | undefined): string {
  if (!context) return '';
  try {
    return JSON.stringify(context, (_key, value: unknown) => value, 2);
  } catch {
    return 'Details unavailable';
  }
}

type FailureFeedback = {
  readonly capture: (error: Error) => void;
  readonly open: () => void;
};

function recoveryActions(
  error: string,
  timers: Timers,
  onReport?: () => void
): HTMLElement {
  const actions = document.createElement('div');
  actions.className = 'assert-actions';
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.className = 'assert-btn assert-btn-primary';
  reload.textContent = 'Reload';
  reload.addEventListener('click', () => location.reload());
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'assert-btn assert-btn-secondary';
  copy.textContent = 'Copy error';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  let reset: unknown;
  copy.addEventListener('click', async () => {
    if (copy.getAttribute('aria-disabled') === 'true') return;
    if (reset !== undefined) timers.clearTimeout(reset);
    copy.setAttribute('aria-disabled', 'true');
    try {
      await navigator.clipboard.writeText(error);
      status.textContent = 'Copied';
    } catch {
      status.textContent = 'Copy failed';
    } finally {
      copy.removeAttribute('aria-disabled');
    }
    reset = timers.setTimeout(() => {
      status.textContent = '';
    }, 1500);
  });
  const count = document.createElement('span');
  count.setAttribute('role', 'status');
  count.id = 'assert-suppressed-count';
  count.className = 'assert-suppressed';
  actions.append(reload);
  if (onReport) {
    const report = document.createElement('button');
    report.type = 'button';
    report.className = 'assert-btn assert-btn-secondary';
    report.textContent = 'Send feedback';
    report.addEventListener('click', onReport);
    actions.append(report);
  }
  actions.append(copy, status, count);
  return actions;
}

function presentFailure(
  message: string,
  details: string,
  timers: Timers,
  feedback?: FailureFeedback
) {
  const failure = document.createElement('dialog');
  failure.id = FAILURE;
  failure.setAttribute('data-feedback-private', '');
  failure.setAttribute('role', 'alertdialog');
  failure.setAttribute('aria-labelledby', 'assert-heading');
  failure.setAttribute('aria-describedby', 'assert-message');
  const style = document.createElement('style');
  style.textContent = CRASH_OVERLAY_STYLES;
  const card = document.createElement('div');
  card.className = 'assert-card';
  const header = document.createElement('div');
  header.className = 'assert-header';
  const icon = document.createElement('span');
  icon.className = 'assert-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = '!';
  const title = document.createElement('h2');
  title.id = 'assert-heading';
  title.className = 'assert-title';
  title.textContent = 'Assertion failed';
  header.append(icon, title);
  const description = document.createElement('p');
  description.id = 'assert-message';
  description.className = 'assert-message';
  description.textContent = message;
  card.append(header, description);
  if (details) {
    const context = document.createElement('pre');
    context.className = 'assert-context';
    context.textContent = details;
    context.tabIndex = 0;
    card.append(context);
  }
  const text = details ? message + '\n\n' + details : message;
  card.append(
    recoveryActions(
      'Assertion failed: ' + text,
      timers,
      feedback &&
        (() => {
          failure.remove();
          feedback.open();
        })
    )
  );
  failure.append(style, card);
  failure.addEventListener('close', () => failure.remove(), { once: true });
  document.body.appendChild(failure);
  if (typeof failure.showModal === 'function') failure.showModal();
  else failure.setAttribute('open', '');
}

export function createFailureHandler(
  timers: Timers,
  feedback?: FailureFeedback
): CrashHandler {
  let suppressed = 0;
  return {
    priority: 10,
    match: () =>
      typeof window !== 'undefined' &&
      typeof document !== 'undefined' &&
      document.nodeType === Node.DOCUMENT_NODE,
    crash(message, context) {
      const error = new Error(message);
      error.name = 'AssertCrashError';
      console.error('Assertion failed:', message, context, error.stack);
      const count = document.getElementById('assert-suppressed-count');
      if (count) {
        suppressed++;
        count.textContent = '+' + suppressed + ' more';
        return;
      }
      suppressed = 0;
      presentFailure(message, serialize(context), timers, feedback);
      feedback?.capture(error);
    },
  };
}
