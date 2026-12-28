import { afterEach, expect, mock, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import {
  arrowEndpoints,
  fitCanvasSize,
  normalizePointInBox,
  strokePixelRect,
} from '@product/feedback-shared/annotation';
import type { BugReportAnnotation } from '@product/feedback-shared/types';
import { render } from '@solidjs/web';
import { flush } from 'solid-js';
import { userEvent } from 'storybook/test';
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

function mountPicker(initial?: readonly BugReportAnnotation[]) {
  const host = document.createElement('div');
  document.body.append(host);
  const onConfirm = mock((_pins: readonly BugReportAnnotation[]) => undefined);
  const onCancel = mock(() => undefined);
  cleanups.push(
    render(
      () => (
        <ThemeProvider>
          <ElementPickerOverlay
            initialAnnotations={initial}
            onConfirm={onConfirm}
            onCancel={onCancel}
          />
        </ThemeProvider>
      ),
      host
    )
  );
  flush();
  return { host, onConfirm, onCancel };
}

test('ElementPickerOverlay shows initial pins, edits pin notes, and confirms annotations', () => {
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
  const { host, onConfirm } = mountPicker(initial);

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
  const confirmed = present(onConfirm.mock.calls[0]?.[0], 'confirmed pins');
  expect(confirmed).toHaveLength(1);
  expect(confirmed[0]?.note).toBe('Needs more tap target height');
});

function pickerPart<T extends HTMLElement = HTMLElement>(id: string): T {
  return present(document.querySelector<T>(`[data-testid="${id}"]`), id);
}

function screenItem<T extends HTMLElement>(element: T, y: number): T {
  element.getBoundingClientRect = () => new DOMRect(140, y, 110, 44);
  document.body.append(element);
  return element;
}

function screenButton(name: string, y: number) {
  const target = screenItem(document.createElement('button'), y);
  target.textContent = name;
  return target;
}

function phoneTargets(overlay: HTMLElement) {
  const top = screenButton('Settings', 12);
  const bottom = screenButton('Search', 788);
  Object.defineProperty(document, 'elementsFromPoint', {
    configurable: true,
    value: (_x: number, y: number) => [overlay, y < 422 ? top : bottom],
  });
  cleanups.push(() => {
    Reflect.deleteProperty(document, 'elementsFromPoint');
  });
}

function releaseAt(target: HTMLElement, y: number) {
  target.dispatchEvent(
    new PointerEvent('pointerup', {
      bubbles: true,
      pointerType: 'touch',
      clientX: 195,
      clientY: y,
    })
  );
  flush();
}

test('move the picker and its notes together to pin both edges in one session', () => {
  const { onConfirm, onCancel } = mountPicker();
  const overlay = pickerPart('element-picker');
  phoneTargets(overlay);
  const move = pickerPart('element-picker-move');
  const panel = present(move.closest('[data-placement]'), 'picker panel');
  expect(panel.getAttribute('data-placement')).toBe('bottom');
  expect(move.textContent).toContain('Move to top');
  releaseAt(overlay, 34);
  const note = pickerPart<HTMLInputElement>('element-picker-note');
  note.value = 'Top bar is clipped';
  note.dispatchEvent(new Event('input', { bubbles: true }));
  flush();
  releaseAt(note, 810);
  releaseAt(move, 740);
  move.click();
  flush();
  expect(panel.getAttribute('data-placement')).toBe('top');
  expect(move.textContent).toContain('Move to bottom');
  expect(panel.contains(note)).toBe(true);
  expect(panel.contains(pickerPart('element-picker-cancel'))).toBe(true);
  expect(pickerPart('element-picker-done').textContent).toContain('Done (1)');
  releaseAt(overlay, 810);
  move.click();
  flush();
  expect(panel.getAttribute('data-placement')).toBe('bottom');
  pickerPart('element-picker-done').click();
  expect(onCancel).not.toHaveBeenCalled();
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(onConfirm.mock.calls[0]?.[0]).toMatchObject([
    { index: 1, subject: { name: 'Settings' }, note: 'Top bar is clipped' },
    { index: 2, subject: { name: 'Search' } },
  ]);
});

test('moving the picker keeps keyboard focus and Cancel leaves the draft alone', () => {
  const initial = [{ index: 1, subject: subject({}), note: 'Original note' }];
  const { onCancel, onConfirm } = mountPicker(initial);
  const move = pickerPart('element-picker-move');
  move.focus();
  move.click();
  flush();
  expect(document.activeElement).toBe(move);
  const note = pickerPart<HTMLInputElement>('element-picker-note');
  note.value = 'Unconfirmed edit';
  note.dispatchEvent(new Event('input', { bubbles: true }));
  flush();
  pickerPart('element-picker-cancel').click();
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onConfirm).not.toHaveBeenCalled();
  expect(initial[0]?.note).toBe('Original note');
});

function chooseFocusedItem(label: string) {
  const select = pickerPart<HTMLSelectElement>('element-picker-target');
  expect(document.activeElement).toBe(select);
  const option = [...select.options].find((item) =>
    item.textContent.startsWith(label)
  );
  select.value = present(option, label).value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  flush();
}

async function pinWithNote(label: string, note: string) {
  await userEvent.tab();
  chooseFocusedItem(label);
  await userEvent.tab();
  expect(document.activeElement).toBe(pickerPart('element-picker-add'));
  await userEvent.keyboard('{Enter}');
  const input = pickerPart<HTMLInputElement>('element-picker-note');
  expect(document.activeElement).toBe(input);
  expect(input.value).toBe('');
  await userEvent.keyboard(note);
  expect(document.activeElement).toBe(input);
  expect(pickerPart('element-picker-status').textContent).toContain(label);
}

test('the keyboard can pin two items and edit their notes inside the dialog', async () => {
  const first = screenButton('Settings', 12);
  const second = screenButton('Search', 132);
  const activated = mock(() => undefined);
  first.onclick = second.onclick = activated;
  const { onConfirm } = mountPicker();
  await pinWithNote('Settings', 'Clipped');
  await pinWithNote('Search', 'Hard to see');
  const pin1 = pickerPart('element-picker-pin-1').querySelector('button');
  const pin2 = pickerPart('element-picker-pin-2').querySelector('button');
  expect(pin1?.getAttribute('aria-pressed')).toBe('false');
  expect(pin2?.getAttribute('aria-pressed')).toBe('true');
  await userEvent.keyboard('{Shift>}{Tab}{Tab}{Tab}{Tab}{/Shift}');
  expect(document.activeElement).toBe(pin1);
  await userEvent.keyboard('{Enter}');
  expect(pin1?.getAttribute('aria-pressed')).toBe('true');
  expect(pickerPart<HTMLInputElement>('element-picker-note').value).toBe(
    'Clipped'
  );
  await userEvent.tab({ shift: true });
  expect(document.activeElement).toBe(pickerPart('element-picker-done'));
  await userEvent.keyboard('{Enter}');
  expect(activated).not.toHaveBeenCalled();
  expect(onConfirm.mock.calls[0]?.[0]).toMatchObject([
    { index: 1, subject: { name: 'Settings', pointer: null }, note: 'Clipped' },
    {
      index: 2,
      subject: { name: 'Search', pointer: null },
      note: 'Hard to see',
    },
  ]);
});

test('keyboard targets exclude private, hidden and offscreen content, and discard selections', async () => {
  screenButton('Private', 12).setAttribute('data-feedback-private', '');
  screenButton('Menu', 20).setAttribute('data-native-context-menu', '');
  screenButton('Hidden', 28).hidden = true;
  screenButton('Elsewhere', -50);
  const field = screenItem(document.createElement('input'), 100);
  field.setAttribute('aria-label', 'Note');
  field.value = 'private text';
  const text = document.createTextNode('selected words');
  document.body.append(text);
  const { onConfirm } = mountPicker();
  document.getSelection()?.setBaseAndExtent(text, 0, text, 8);
  await userEvent.tab();
  chooseFocusedItem('Note');
  const chooser = pickerPart<HTMLSelectElement>('element-picker-target');
  expect(chooser.options).toHaveLength(2);
  expect(chooser.textContent).not.toContain(field.value);
  await userEvent.keyboard('{Tab}{Enter}{Control>}{Enter}{/Control}');
  expect(onConfirm.mock.calls[0]?.[0]).toMatchObject([
    { subject: { name: 'Note', selectedText: null, pointer: null } },
  ]);
  expect(JSON.stringify(onConfirm.mock.calls)).not.toContain(field.value);
});

test('a target that becomes private before Add pin is dropped and focus returns to the list', async () => {
  const target = screenButton('Settings', 20);
  const { onConfirm } = mountPicker();
  await userEvent.tab();
  chooseFocusedItem('Settings');
  await userEvent.tab();
  target.setAttribute('data-feedback-private', '');
  await userEvent.keyboard('{Enter}');
  const chooser = pickerPart('element-picker-target');
  expect(document.activeElement).toBe(chooser);
  expect(chooser.textContent).not.toContain('Settings');
  expect(pickerPart('element-picker-status')).toHaveAttribute('role', 'status');
  expect(pickerPart('element-picker-status').textContent).toContain(
    'no longer available'
  );
  await userEvent.keyboard('{Control>}{Enter}{/Control}');
  expect(onConfirm).toHaveBeenCalledWith([]);
});

test('a keyboard pin of a non-control discards an unrelated page selection', async () => {
  const heading = screenItem(document.createElement('h2'), 34);
  heading.textContent = 'Lobby';
  const text = document.createTextNode('some unrelated words');
  document.body.append(text);
  const { onConfirm } = mountPicker();
  await userEvent.tab();
  document.getSelection()?.setBaseAndExtent(text, 0, text, 14);
  chooseFocusedItem('Lobby');
  await userEvent.keyboard('{Tab}{Enter}{Control>}{Enter}{/Control}');
  expect(onConfirm.mock.calls[0]?.[0]).toMatchObject([
    {
      subject: {
        name: 'Lobby',
        role: 'heading',
        selectedText: null,
        pointer: null,
      },
    },
  ]);
});

test('the chooser names controls first and describes anonymous text without reading its contents', async () => {
  const paragraph = screenItem(document.createElement('p'), 20);
  paragraph.dataset['component'] = 'P';
  paragraph.textContent = 'A personal message';
  for (const name of ['ScrollView', 'StackVertical', 'SurfaceStackHost']) {
    screenItem(document.createElement('div'), 8).dataset['component'] = name;
  }
  screenButton('Start match', 100);
  screenButton('Invite friend', 150);
  const { onConfirm } = mountPicker();
  await userEvent.tab();
  const select = pickerPart<HTMLSelectElement>('element-picker-target');
  expect([...select.options].map((o) => o.textContent)).toEqual([
    'Choose an item',
    'Start match (button)',
    'Invite friend (button)',
    'Text near the top',
  ]);
  chooseFocusedItem('Text near the top');
  await userEvent.keyboard('{Tab}{Enter}');
  expect(pickerPart('element-picker-status').textContent).toContain(
    'Text near the top'
  );
  await userEvent.keyboard('{Control>}{Enter}{/Control}');
  expect(JSON.stringify(onConfirm.mock.calls)).not.toContain(
    paragraph.textContent
  );
});
