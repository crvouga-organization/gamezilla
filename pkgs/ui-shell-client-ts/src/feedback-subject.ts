import { accessibleName } from '@pkgs/a11y-shared-ts/accessible-name';
import { roleOf } from '@pkgs/a11y-shared-ts/roles';
import {
  type AnnotationInk,
  type AnnotationStroke,
  type AnnotationTool,
  normalizePointInBox,
} from '@pkgs/feedback-shared-ts/annotation';
import {
  MAX_SUBJECT_SELECTION,
  MAX_SUBJECT_TEST_IDS,
} from '@pkgs/feedback-shared-ts/bug-report';
import type {
  BugReportAnnotation,
  BugReportSubject,
} from '@pkgs/feedback-shared-ts/types';

import { PRIVATE_REGIONS as PRIVATE } from './private-content-host';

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

export function fieldOf(element: Element): Element | null {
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

function imageSource(image: HTMLImageElement | null): string | null {
  if (!image) return null;
  return image.currentSrc || image.src || null;
}

export function readMenuTarget(target: Element): MenuTarget | null {
  if (target.closest(PRIVATE) || target.closest(NATIVE_CONTEXT_MENU))
    return null;
  const field = fieldOf(target);
  const link = target.closest<HTMLAnchorElement>('a[href]');
  return {
    subject:
      target.closest(THING) ?? target.closest('[data-component]') ?? target,
    field: field && { element: field, selected: fieldSelection(field) },
    selection: field ? null : pageSelection(target.ownerDocument),
    link: link && { element: link, href: link.href },
    image: imageSource(target.closest('img')),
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
  const name = accessibleName(element).slice(0, MAX_NAME);
  if (name === '') return null;
  return typedValues(element).some((typed) => name.includes(typed))
    ? null
    : name;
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
  target: MenuTarget,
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

export function bindStudioShortcuts(handlers: {
  readonly onEscape: () => void;
  readonly onSubmit: () => void;
  readonly onUndo?: (() => void) | undefined;
  readonly onRedo?: (() => void) | undefined;
}): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      handlers.onEscape();
    } else if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      handlers.onSubmit();
    } else if (
      handlers.onUndo &&
      (event.metaKey || event.ctrlKey) &&
      event.key.toLowerCase() === 'z'
    ) {
      event.preventDefault();
      if (event.shiftKey) handlers.onRedo?.();
      else handlers.onUndo();
    }
  };
  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}

export function bindCanvasPointer(args: {
  readonly getCanvas: () => HTMLCanvasElement | undefined;
  readonly isSaving: () => boolean;
  readonly tool: () => AnnotationTool;
  readonly ink: () => AnnotationInk;
  readonly getActive: () => AnnotationStroke | null;
  readonly setActive: (stroke: AnnotationStroke | null) => void;
  readonly commit: (stroke: AnnotationStroke) => void;
}) {
  let pointerId: number | null = null;
  const ptOf = (canvas: HTMLCanvasElement, e: PointerEvent) =>
    normalizePointInBox(canvas.getBoundingClientRect(), e.clientX, e.clientY);
  return {
    onDown: (e: PointerEvent): void => {
      const canvas = args.getCanvas();
      if (!canvas || args.isSaving()) return;
      pointerId = e.pointerId;
      canvas.setPointerCapture?.(e.pointerId);
      args.setActive({
        tool: args.tool(),
        ink: args.ink(),
        points: [ptOf(canvas, e)],
      });
    },
    onMove: (e: PointerEvent): void => {
      const canvas = args.getCanvas();
      const cur = args.getActive();
      if (!canvas || !cur || pointerId !== e.pointerId) return;
      const pt = ptOf(canvas, e);
      const points =
        cur.tool === 'pen' || cur.tool === 'highlight'
          ? [...cur.points, pt]
          : [cur.points[0] ?? pt, pt];
      args.setActive({ ...cur, points });
    },
    onUp: (e: PointerEvent): void => {
      const cur = args.getActive();
      if (!cur || pointerId !== e.pointerId) return;
      pointerId = null;
      args.setActive(null);
      args.commit(cur);
    },
  };
}
