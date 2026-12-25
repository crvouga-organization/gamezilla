import { afterEach, expect, test } from 'bun:test';
import {
  arrowEndpoints,
  fitCanvasSize,
  normalizePointInBox,
  strokePixelRect,
} from '@pkgs/feedback-shared-ts/annotation';
import type { BugReportAnnotation } from '@pkgs/feedback-shared-ts/types';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { render } from '@solidjs/web';
import { flush } from 'solid-js';
import {
  ElementPickerOverlay,
  ScreenshotAnnotator,
} from '../src/evidence-studio';
import { reindexAnnotations, subjectSummary } from '../src/feedback-subject';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  document.body.innerHTML = '';
});

test('clamps normalized points inside box and scales canvas sizes within max edge', () => {
  expect(
    normalizePointInBox(
      { left: 100, top: 20, width: 100, height: 100 },
      150,
      70
    )
  ).toEqual({ x: 0.5, y: 0.5 });

  expect(
    normalizePointInBox({ left: 0, top: 0, width: 100, height: 100 }, -10, 999)
  ).toEqual({ x: 0, y: 1 });

  expect(fitCanvasSize(3840, 2160, 1920)).toEqual({
    width: 1920,
    height: 1080,
  });
  expect(fitCanvasSize(800, 600, 1920)).toEqual({ width: 800, height: 600 });
});

test('computes pixel rects and arrow endpoints from normalized strokes', () => {
  const stroke = {
    tool: 'rect' as const,
    ink: 'red' as const,
    points: [
      { x: 0.8, y: 0.6 },
      { x: 0.2, y: 0.1 },
    ],
  };
  expect(strokePixelRect(stroke, { width: 100, height: 200 })).toEqual({
    x: 20,
    y: 20,
    width: 60,
    height: 100,
  });
  const arrow = arrowEndpoints(stroke, { width: 100, height: 200 });
  expect(arrow).not.toBeNull();
  expect(arrow?.x1).toBe(80);
  expect(arrow?.y1).toBe(120);
  expect(arrow?.x2).toBe(20);
  expect(arrow?.y2).toBe(20);
});

function subject(
  overrides: Partial<BugReportAnnotation['subject']>
): BugReportAnnotation['subject'] {
  return {
    testIds: [],
    component: null,
    screen: null,
    name: null,
    role: null,
    box: { x: 0, y: 0, width: 80, height: 40 },
    viewport: { width: 390, height: 844 },
    pointer: null,
    selectedText: null,
    ...overrides,
  };
}

test('subjectSummary combines accessible name or component with testId', () => {
  expect(
    subjectSummary(
      subject({
        testIds: ['play-btn'],
        component: 'Button',
        name: 'Start match',
      })
    )
  ).toBe('Start match [play-btn]');

  expect(
    subjectSummary(
      subject({
        testIds: ['play-btn'],
        component: 'Button',
      })
    )
  ).toBe('Button [play-btn]');

  expect(
    subjectSummary(
      subject({
        testIds: [],
        component: 'BoardView',
      })
    )
  ).toBe('BoardView');
});

test('reindexAnnotations keeps 1-based numbering contiguous', () => {
  const sample: BugReportAnnotation[] = [
    {
      index: 4,
      subject: subject({
        testIds: ['a'],
        box: { x: 0, y: 0, width: 10, height: 10 },
        viewport: { width: 100, height: 100 },
      }),
    },
    {
      index: 9,
      subject: subject({
        testIds: ['b'],
        box: { x: 20, y: 20, width: 10, height: 10 },
        viewport: { width: 100, height: 100 },
      }),
    },
  ];
  expect(reindexAnnotations(sample).map((p) => p.index)).toEqual([1, 2]);
});

test('ScreenshotAnnotator renders all markup tools, ink swatches, and cancels cleanly', () => {
  const host = document.createElement('div');
  document.body.append(host);
  let cancelled = 0;
  const dispose = render(
    () => (
      <ThemeProvider>
        <ScreenshotAnnotator
          imageUrl="data:image/png;base64,iVBORw0KGgo="
          onSave={() => undefined}
          onCancel={() => {
            cancelled += 1;
          }}
        />
      </ThemeProvider>
    ),
    host
  );
  cleanups.push(dispose);
  flush();

  expect(
    host.querySelector('[data-testid="screenshot-annotator"]')
  ).not.toBeNull();
  expect(
    host.querySelector('[data-testid="annotator-tool-arrow"]')
  ).not.toBeNull();
  expect(
    host.querySelector('[data-testid="annotator-tool-pen"]')
  ).not.toBeNull();
  expect(
    host.querySelector('[data-testid="annotator-tool-rect"]')
  ).not.toBeNull();
  expect(
    host.querySelector('[data-testid="annotator-tool-highlight"]')
  ).not.toBeNull();
  expect(
    host.querySelector('[data-testid="annotator-tool-blur"]')
  ).not.toBeNull();

  const rectTool = host.querySelector<HTMLButtonElement>(
    '[data-testid="annotator-tool-rect"]'
  );
  rectTool?.click();
  flush();
  expect(rectTool?.getAttribute('aria-pressed')).toBe('true');

  const cancel = host.querySelector<HTMLButtonElement>(
    '[data-testid="annotator-cancel"]'
  );
  expect(host.querySelector('[role="dialog"]')).toBe(document.activeElement);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(cancelled).toBe(1);
  cancel?.click();
  expect(cancelled).toBe(2);
});

test('ElementPickerOverlay shows initial pins, edits pin notes, and confirms annotations', () => {
  const host = document.createElement('div');
  document.body.append(host);
  const initial: BugReportAnnotation[] = [
    {
      index: 1,
      subject: subject({
        testIds: ['play-cta'],
        component: 'Button',
        name: 'Play now',
        role: 'button',
        box: { x: 20, y: 40, width: 140, height: 44 },
      }),
    },
  ];
  let confirmed: readonly BugReportAnnotation[] = [];
  const dispose = render(
    () => (
      <ThemeProvider>
        <ElementPickerOverlay
          initialAnnotations={initial}
          onConfirm={(pins) => {
            confirmed = pins;
          }}
          onCancel={() => undefined}
        />
      </ThemeProvider>
    ),
    host
  );
  cleanups.push(dispose);
  flush();

  expect(host.querySelector('[data-testid="element-picker"]')).not.toBeNull();
  expect(host.querySelector('[role="dialog"]')).toBe(document.activeElement);
  const noteInput = host.querySelector<HTMLInputElement>(
    '[data-testid="element-picker-note"]'
  );
  expect(noteInput).not.toBeNull();
  if (noteInput) {
    noteInput.value = 'Needs more tap target height';
    noteInput.dispatchEvent(new Event('input', { bubbles: true }));
  }
  flush();

  const done = host.querySelector<HTMLButtonElement>(
    '[data-testid="element-picker-done"]'
  );
  done?.click();
  expect(confirmed).toHaveLength(1);
  expect(confirmed[0]?.note).toBe('Needs more tap target height');
});
