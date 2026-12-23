import { expect, test } from 'bun:test';
import type { BugReport } from '@platform/feedback-shared/types';
import { bugReportLabels } from '../src/bug-report-labels';

function report(overrides: Partial<BugReport> = {}): BugReport {
  return {
    schema: 'bug-report/v1',
    id: '11111111-1111-4111-8111-111111111111',
    reporterId: '22222222-2222-4222-8222-222222222222',
    description: 'Board looks clipped',
    createdAt: '2026-03-02T10:00:00.000Z',
    debugInfo: { events: [], details: [] },
    screenshots: [],
    attachments: [],
    ...overrides,
  };
}

test('maps category, visuals, video, and domain areas to verified repo labels', () => {
  const labels = bugReportLabels(
    report({
      category: 'ui',
      screenshots: [
        {
          contentType: 'image/jpeg',
          size: 1024,
          url: 'https://app.example/s/1',
        },
      ],
      attachments: [
        {
          name: 'clip.mp4',
          contentType: 'video/mp4',
          size: 4096,
          url: 'https://app.example/a/1',
        },
      ],
      debugInfo: {
        events: [],
        details: [
          {
            name: 'app',
            status: 'available',
            value: {
              path: '/games/chess/123',
              screens: ['chess-board'],
            },
          },
        ],
      },
    })
  );
  expect(labels).toContain('type-visual-polish');
  expect(labels).toContain('has-visuals');
  expect(labels).toContain('has-video');
  expect(labels).toContain('area-chess');
  expect(labels).toContain('area-chess-board');
  expect(labels).toContain('area-games');
});

test('maps bug, perf, and idea categories and pinned annotation testIds', () => {
  expect(bugReportLabels(report({ category: 'bug' }))).toContain('type-defect');
  expect(bugReportLabels(report({ category: 'perf' }))).toContain(
    'type-performance'
  );
  expect(bugReportLabels(report({ category: 'idea' }))).toContain(
    'enhancement'
  );

  const fromAnnotations = bugReportLabels(
    report({
      annotations: [
        {
          index: 1,
          subject: {
            testIds: ['billing-checkout-cta'],
            component: 'CheckoutButton',
            screen: 'spaces',
            name: null,
            role: null,
            box: { x: 0, y: 0, width: 100, height: 40 },
            viewport: { width: 390, height: 844 },
            pointer: null,
            selectedText: null,
          },
        },
      ],
    })
  );
  expect(fromAnnotations).toContain('area-billing');
  expect(fromAnnotations).toContain('area-spaces');
});
