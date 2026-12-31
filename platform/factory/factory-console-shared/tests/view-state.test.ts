import { expect, test } from 'bun:test';
import {
  autoMergeConfirmation,
  dequeueConfirmation,
  resumeConfirmation,
  startRunConfirmation,
  turnOffConfirmation,
  turnOnConfirmation,
} from '../src/confirmations';
import { pageOf } from '../src/view-state';
import { item, request } from './overview-fixture';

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
