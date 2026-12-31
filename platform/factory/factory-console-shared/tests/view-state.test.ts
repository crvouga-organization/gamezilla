import { expect, test } from 'bun:test';
import {
  autoMergeConfirmation,
  dequeueConfirmation,
  resumeConfirmation,
  startRunConfirmation,
  turnOffConfirmation,
  turnOnConfirmation,
} from '../src/confirmations';
import { errorText } from '../src/console-api';
import { statusSummary } from '../src/health';
import { runDuration, triggerText } from '../src/runs';
import { pageOf } from '../src/view-state';
import { item, overview, request, run } from './overview-fixture';

const NOW = Date.parse('2026-01-01T12:10:00Z');

test('the page comes from the address and falls back to the overview', () => {
  expect(pageOf('#pull-requests')).toBe('pull-requests');
  expect(pageOf('work-items')).toBe('work-items');
  expect(pageOf('#unknown')).toBe('overview');
  expect(pageOf('')).toBe('overview');
});

test('each confirmation names the action it sends', () => {
  expect(startRunConfirmation()).toMatchObject({
    action: 'dispatch',
    input: {},
  });
  expect(resumeConfirmation()).toMatchObject({ action: 'resume' });
  expect(turnOnConfirmation()).toMatchObject({
    action: 'enable',
    input: { enabled: true },
    tone: 'accent',
  });
  expect(turnOffConfirmation()).toMatchObject({
    action: 'enable',
    input: { enabled: false },
    tone: 'danger',
  });
  expect(dequeueConfirmation(item())).toMatchObject({
    action: 'queue-remove',
    input: { id: '3' },
  });
});

test('auto-merge is enabled when off and disabled when on', () => {
  expect(autoMergeConfirmation(request())).toMatchObject({
    action: 'enable-auto-merge',
    input: { id: '7' },
    confirmLabel: 'Enable auto-merge',
    tone: 'accent',
  });
  expect(autoMergeConfirmation(request({ autoMerge: true }))).toMatchObject({
    action: 'disable-auto-merge',
    confirmLabel: 'Disable auto-merge',
    tone: 'danger',
  });
});

test('the status summary follows pause, the on/off setting and the latest run', () => {
  const paused = overview({
    status: {
      paused: true,
      pauses: [{ id: '9', title: 'Hold', url: 'https://example.test/9' }],
      autoMerge: [],
    },
  });
  expect(statusSummary(paused, NOW).title).toBe('The factory is paused');
  expect(statusSummary(paused, NOW).detail).toContain('#9');
  const off = overview({
    settings: [{ name: 'ENABLED', value: 'false', role: 'enabled' }],
  });
  expect(statusSummary(off, NOW).title).toBe('The factory is off');
  const waiting = overview({
    factoryRuns: [run({ phase: 'waiting', outcome: 'none' })],
  });
  expect(statusSummary(waiting, NOW).title).toBe('A run is queued');
  const running = overview({
    factoryRuns: [run({ phase: 'running', outcome: 'none' })],
  });
  expect(statusSummary(running, NOW)).toEqual({
    title: 'A run is in progress',
    detail: 'The current run started 10m ago.',
  });
  expect(statusSummary(overview({ factoryRuns: [run()] }), NOW)).toEqual({
    title: 'The factory is ready',
    detail: 'The last run started 10m ago and took 5m.',
  });
  expect(statusSummary(overview(), NOW).detail).toBe('No runs yet.');
});

test('a run reports its trigger and how long it took or has taken', () => {
  expect(triggerText(run())).toBe('Scheduled');
  expect(triggerText(run({ trigger: 'item' }))).toBe('Work item');
  expect(runDuration(run(), NOW)).toBe('5m');
  expect(runDuration(run({ phase: 'running' }), NOW)).toBe('10m');
});

test('an error becomes its message and anything else its text', () => {
  expect(errorText(new Error('refused'))).toBe('refused');
  expect(errorText('plain')).toBe('plain');
});
