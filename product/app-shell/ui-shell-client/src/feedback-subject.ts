import { accessibleName } from '@platform/a11y-shared/accessible-name';
import { isTransparentRole, roleOf } from '@platform/a11y-shared/roles';
import {
  isHiddenFromAt,
  unpainted,
  withStableStyles,
} from '@platform/a11y-shared/visibility';
import type { UiCuePort } from '@platform/ui-client/theme-context';
import {
  ANNOTATION_TOOLS,
  type AnnotationInk,
  type AnnotationStroke,
  type AnnotationTool,
  arrowEndpoints,
  type NormalizedPoint,
  normalizePointInBox,
  strokePixelRect,
} from '@product/feedback-shared/annotation';
import { MAX_ANNOTATIONS } from '@product/feedback-shared/bug-report';
import {
  MAX_SUBJECT_SELECTION,
  MAX_SUBJECT_TEST_IDS,
} from '@product/feedback-shared/bug-report-subject';
import type {
  BugReportAnnotation,
  BugReportSubject,
} from '@product/feedback-shared/types';

import { createSignal } from 'solid-js';
import { isMarkKey, PRIVATE_REGIONS as PRIVATE } from './private-content-host';

const NATIVE_CONTEXT_MENU = '[data-native-context-menu]';

const THING =
  'button, a[href], summary, select, input, textarea, [contenteditable=""], [contenteditable="true"], img, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="option"], [role="switch"], [role="checkbox"], [role="radio"], [role="slider"], [data-testid]';
const FIELD =
  'textarea, select, [contenteditable=""], [contenteditable="true"], input';
const PRESSED_INPUT =
  /^(button|submit|reset|checkbox|radio|image|file|color|range)$/;
const MAX_NAME = 200;

export type MenuTarget = {
  readonly subject: Element;
  readonly field: {
    readonly element: Element;
    readonly selected: string;
  } | null;
  readonly selection: string | null;
  readonly link: { readonly element: Element; readonly href: string } | null;
  readonly image: string | null;
};

function typedInto(element: Element): boolean {
  if (!element.matches(FIELD)) return false;
  return (
    !element.matches('input') ||
    !PRESSED_INPUT.test(element.getAttribute('type') ?? 'text')
  );
}

function fieldOf(element: Element): Element | null {
  const field = element.closest(FIELD);
  return field && typedInto(field) ? field : null;
}

type TextField = {
  readonly value: string;
  readonly selectionStart: number | null;
  readonly selectionEnd: number | null;
};

function isTextField(element: Element): element is Element & TextField {
  return (
    'selectionStart' in element &&
    'value' in element &&
    typeof element.value === 'string'
  );
}

function fieldSelection(field: Element): string {
  if (!isTextField(field))
    return field.ownerDocument.getSelection()?.toString() ?? '';
  return field.selectionStart === null || field.selectionEnd === null
    ? ''
    : field.value.slice(field.selectionStart, field.selectionEnd);
}

function pageSelection(document: Document): string | null {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed) return null;
  const anchor = selection.anchorNode;
  const from = anchor instanceof Element ? anchor : anchor?.parentElement;
  if (!from || fieldOf(from) || from.closest(PRIVATE)) return null;
  const text = selection.toString().trim();
  return text === '' ? null : text;
}

function menuSubject(target: Element): Element | null {
  if (target.closest(PRIVATE) || target.closest(NATIVE_CONTEXT_MENU))
    return null;
  return target.closest(THING) ?? target.closest('[data-component]') ?? target;
}

export function readMenuTarget(target: Element): MenuTarget | null {
  const subject = menuSubject(target);
  if (!subject) return null;
  const field = fieldOf(target);
  const link = target.closest<HTMLAnchorElement>('a[href]');
  const image = target.closest('img');
  return {
    subject,
    field: field && { element: field, selected: fieldSelection(field) },
    selection: field ? null : pageSelection(target.ownerDocument),
    link: link && { element: link, href: link.href },
    image: image?.currentSrc || image?.src || null,
  };
}

function typedValues(element: Element): string[] {
  return [element, ...element.querySelectorAll(FIELD)]
    .filter(typedInto)
    .map((field) =>
      'value' in field ? String(field.value) : field.textContent
    )
    .map((value) => value.trim())
    .filter((value) => value !== '');
}

function safeName(element: Element): string | null {
  const name = accessibleName(element);
  if (name === '') return null;
  return typedValues(element).some((typed) => name.includes(typed))
    ? null
    : name.slice(0, MAX_NAME);
}

function testIdsOf(element: Element): string[] {
  const ids: string[] = [];
  let node: Element | null = element.closest('[data-testid]');
  for (let depth = 0; depth < MAX_SUBJECT_TEST_IDS; depth++) {
    if (node === null) break;
    ids.push(node.getAttribute('data-testid') ?? '');
    node = node.parentElement?.closest('[data-testid]') ?? null;
  }
  return ids;
}

const round = (value: number): number => Math.round(value);

export function describeSubject(
  target: Pick<MenuTarget, 'subject' | 'selection'>,
  pointer: { readonly x: number; readonly y: number } | null
): BugReportSubject {
  const { subject } = target;
  const view = subject.ownerDocument.defaultView;
  const box = subject.getBoundingClientRect();
  return {
    testIds: testIdsOf(subject),
    component:
      subject.closest('[data-component]')?.getAttribute('data-component') ??
      null,
    screen:
      subject.closest('[data-screen]')?.getAttribute('data-screen') ?? null,
    name: safeName(subject),
    role: roleOf(subject),
    box: {
      x: round(box.x),
      y: round(box.y),
      width: round(box.width),
      height: round(box.height),
    },
    viewport: {
      width: round(view?.innerWidth ?? 0),
      height: round(view?.innerHeight ?? 0),
    },
    pointer: pointer && { x: round(pointer.x), y: round(pointer.y) },
    selectedText: target.selection?.slice(0, MAX_SUBJECT_SELECTION) ?? null,
  };
}

function inViewport(element: Element): boolean {
  const view = element.ownerDocument.defaultView;
  if (!view) return false;
  const box = element.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0 || box.bottom <= 0 || box.right <= 0)
    return false;
  return box.top < view.innerHeight && box.left < view.innerWidth;
}

function visiblePickerTarget(element: Element): boolean {
  return (
    menuSubject(element) === element &&
    inViewport(element) &&
    !element.querySelector(PRIVATE) &&
    !isHiddenFromAt(element) &&
    !unpainted(element) &&
    element.checkVisibility?.({ opacityProperty: true }) !== false
  );
}

function locationName(role: string | null, y: number, height: number) {
  const where =
    y < height / 3 ? 'top' : y > (height * 2) / 3 ? 'bottom' : 'middle';
  const kinds: Readonly<Record<string, string>> = {
    paragraph: 'Text',
    textbox: 'Text field',
    img: 'Image',
  };
  const kind =
    role && !isTransparentRole(role) ? (kinds[role] ?? role) : 'Area';
  return `${kind} near the ${where}`;
}

function pickerChoices(doc: Document) {
  return withStableStyles(() => {
    const height = doc.defaultView?.innerHeight ?? 0;
    const named = [];
    const other = [];
    for (const target of doc.body.querySelectorAll('*')) {
      if (!visiblePickerTarget(target)) continue;
      const name = safeName(target);
      const role = roleOf(target);
      const semantic = !isTransparentRole(role);
      if (name)
        named.push({ target, label: semantic ? `${name} (${role})` : name });
      else if (
        semantic ||
        target.matches('canvas, video, img') ||
        [...target.childNodes].some(
          (n) => n.nodeType === n.TEXT_NODE && n.textContent?.trim()
        )
      ) {
        const { y } = target.getBoundingClientRect();
        const label = locationName(role, y, height);
        other.push({ target, label });
      }
    }
    return [...named, ...other];
  });
}

function inspectPickerChoice(subject: Element): BugReportSubject | null {
  if (!visiblePickerTarget(subject)) return null;
  return describeSubject({ subject, selection: null }, null);
}

export function subjectSummary(subject: BugReportSubject): string {
  const name = subject.name ?? subject.component ?? subject.role ?? 'Element';
  const id = subject.testIds[0];
  return id ? `${name} [${id}]` : name;
}

export function inspectElementAt(
  doc: Document,
  clientX: number,
  clientY: number
): BugReportSubject | null {
  if (typeof doc.elementsFromPoint !== 'function') return null;
  for (const element of doc.elementsFromPoint(clientX, clientY)) {
    if (element.closest(PRIVATE)) continue;
    if (element === doc.documentElement || element === doc.body) continue;
    const target = readMenuTarget(element);
    return target
      ? describeSubject(target, { x: round(clientX), y: round(clientY) })
      : null;
  }
  return null;
}

export function reindexAnnotations(
  pins: readonly BugReportAnnotation[]
): readonly BugReportAnnotation[] {
  return pins.map((pin, idx) => ({ ...pin, index: idx + 1 }));
}

type CanvasInput = {
  readonly getCanvas: () => HTMLCanvasElement | undefined;
  readonly tool: () => AnnotationTool;
  readonly ink: () => AnnotationInk;
  readonly history: ReturnType<typeof useStrokeHistory>;
};

function bindCanvasPointer(args: CanvasInput) {
  let pointerId: number | null = null;
  const ptOf = (canvas: HTMLCanvasElement, e: PointerEvent) =>
    normalizePointInBox(canvas.getBoundingClientRect(), e.clientX, e.clientY);
  return {
    onDown: (e: PointerEvent): void => {
      const canvas = args.getCanvas();
      if (!canvas || args.history.active()) return;
      e.preventDefault();
      pointerId = e.pointerId;
      canvas.setPointerCapture?.(e.pointerId);
      args.history.setActive({
        tool: args.tool(),
        ink: args.ink(),
        points: [ptOf(canvas, e)],
      });
    },
    onMove: (e: PointerEvent): void => {
      const canvas = args.getCanvas();
      const cur = args.history.active();
      if (!canvas || !cur || pointerId !== e.pointerId) return;
      const pt = ptOf(canvas, e);
      const points =
        cur.tool === 'pen' || cur.tool === 'highlight'
          ? [...cur.points, pt]
          : [cur.points[0] ?? pt, pt];
      args.history.setActive({ ...cur, points });
    },
    onUp: (e: PointerEvent): void => {
      const cur = args.history.active();
      if (!cur || pointerId !== e.pointerId) return;
      pointerId = null;
      args.history.setActive(null);
      args.history.push(cur);
    },
  };
}

const DIRECTIONS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

function movePoint(point: NormalizedPoint, event: KeyboardEvent) {
  const direction = DIRECTIONS[event.key];
  if (!direction) return null;
  const step = event.shiftKey ? 10 : 1;
  const shift = (n: number, delta: number) =>
    Math.min(100, Math.max(0, round(n * 100) + step * delta)) / 100;
  return { x: shift(point.x, direction[0]), y: shift(point.y, direction[1]) };
}

function drawable(
  stroke: AnnotationStroke,
  canvas: HTMLCanvasElement
): boolean {
  if (stroke.tool === 'arrow') return arrowEndpoints(stroke, canvas) !== null;
  const rect = strokePixelRect(stroke, canvas);
  const min = stroke.tool === 'blur' ? 4 : 2;
  return !!rect && rect.width >= min && rect.height >= min;
}

function toolName(tool: AnnotationTool) {
  return ANNOTATION_TOOLS.find((entry) => entry.id === tool)?.label;
}

function useKeyboardMark(args: CanvasInput) {
  const [cursor, setCursor] = createSignal<NormalizedPoint>({ x: 0.5, y: 0.5 });
  const [pending, setPending] = createSignal(false);
  const { setMessage } = args.history;
  const supported = () => args.tool() !== 'pen' && args.tool() !== 'highlight';
  const finish = (status: string) => {
    args.history.setActive(null);
    setPending(false);
    setMessage(status);
  };
  const place = (canvas: HTMLCanvasElement) => {
    const active = args.history.active();
    if (!active) {
      const points = [cursor()];
      args.history.setActive({ tool: args.tool(), ink: args.ink(), points });
      setPending(true);
      setMessage('');
    } else if (!drawable(active, canvas)) {
      setMessage(
        active.tool === 'arrow'
          ? 'Move the endpoint farther.'
          : 'Move both across and down.'
      );
    } else {
      args.history.push(active);
      finish(`${toolName(active.tool)} added.`);
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const canvas = args.getCanvas();
    if (!canvas || !supported() || !isMarkKey(event, DIRECTIONS)) return;
    const active = args.history.active();
    if (active && !pending()) return;
    const next = movePoint(cursor(), event);
    event.preventDefault();
    if (next) {
      setMessage('');
      setCursor(next);
      if (active)
        args.history.setActive({
          ...active,
          points: [active.points[0] ?? next, next],
        });
    } else if (!event.repeat) place(canvas);
  };
  return {
    onKeyDown,
    pending,
    supported,
    cursor,
    cancel: () => {
      if (pending()) finish('Mark canceled.');
    },
  };
}

export function useCanvasInput(args: CanvasInput) {
  const keys = useKeyboardMark(args);
  const [focused, setFocused] = createSignal(false);
  const status = () => {
    const { x, y } = keys.cursor();
    const step = keys.pending() ? 'Set end.' : 'Set start.';
    const action =
      args.history.message() || `${toolName(args.tool())}. ${step}`;
    return `${action} ${round(x * 100)}% across, ${round(y * 100)}% down.`;
  };
  return {
    ...bindCanvasPointer(args),
    ...keys,
    focused,
    onFocus: () => {
      args.history.setMessage('');
      setFocused(true);
    },
    onBlur: () => setFocused(false),
    status,
    crosshair: () => (focused() && keys.supported() ? keys.cursor() : null),
  };
}

export function pinName(subject: BugReportSubject): string {
  const { name, role, box, viewport } = subject;
  return name ?? locationName(role, box.y, viewport.height);
}

function sameSubject(a: BugReportSubject, b: BugReportSubject): boolean {
  const dimensions = ['x', 'y', 'width', 'height'] as const;
  return dimensions.every((key) => a.box[key] === b.box[key]);
}

export function usePinList(
  initial: readonly BugReportAnnotation[] | undefined,
  cue: UiCuePort
) {
  const [pins, setPins] = createSignal(reindexAnnotations(initial ?? []));
  const [selected, setSelected] = createSignal(initial?.length ?? 0);
  const hint = 'Tap an item or choose from the list.';
  const [status, setStatus] = createSignal(hint);
  const select = (pin: BugReportAnnotation) => {
    if (selected() !== pin.index) cue('pick');
    setSelected(pin.index);
    setStatus(`Pin ${pin.index} selected. ${pinName(pin.subject)}`);
  };
  return {
    choices: pickerChoices,
    inspect: inspectPickerChoice,
    pins,
    selected,
    status,
    select,
    add: (subject: BugReportSubject | null): boolean => {
      if (!subject) {
        cue('warning');
        setStatus('That item is no longer available. Choose another.');
        return false;
      }
      const existing = pins().find((pin) => sameSubject(pin.subject, subject));
      if (existing) {
        select(existing);
        return true;
      }
      if (pins().length >= MAX_ANNOTATIONS) {
        cue('warning');
        setStatus(`Remove a pin to add another. Limit of ${MAX_ANNOTATIONS}.`);
        return false;
      }
      cue('pick');
      const next = pins().length + 1;
      setPins([...pins(), { index: next, subject }]);
      setSelected(next);
      setStatus(`Pin ${next} added. ${pinName(subject)}`);
      return true;
    },
    remove: (index: number): void => {
      cue('press-destructive');
      const next = reindexAnnotations(pins().filter((p) => p.index !== index));
      setPins(next);
      setSelected(next.at(-1)?.index ?? 0);
      setStatus(`Pin ${index} removed. ${next.length} remaining.`);
    },
    note: (index: number, note: string): void => {
      setPins(pins().map((p) => (p.index === index ? { ...p, note } : p)));
    },
  };
}

export function useStrokeHistory(cue: UiCuePort) {
  const [message, setMessage] = createSignal('');
  const [strokes, setStrokes] = createSignal<readonly AnnotationStroke[]>([]);
  const [undone, setUndone] = createSignal<readonly AnnotationStroke[]>([]);
  const [active, setActive] = createSignal<AnnotationStroke | null>(null);
  return {
    message,
    setMessage,
    strokes,
    undone,
    active,
    setActive,
    push: (stroke: AnnotationStroke): void => {
      setStrokes([...strokes(), stroke]);
      setUndone([]);
    },
    undo: (): void => {
      const last = strokes().at(-1);
      if (!last || active()) return;
      cue('back');
      setMessage(`${toolName(last.tool)} removed.`);
      setStrokes(strokes().slice(0, -1));
      setUndone([...undone(), last]);
    },
    redo: (): void => {
      const last = undone().at(-1);
      if (!last || active()) return;
      cue('forward');
      setMessage(`${toolName(last.tool)} restored.`);
      setUndone(undone().slice(0, -1));
      setStrokes([...strokes(), last]);
    },
    clear: (): void => {
      cue('press-destructive');
      setStrokes([]);
      setUndone([]);
    },
  };
}
