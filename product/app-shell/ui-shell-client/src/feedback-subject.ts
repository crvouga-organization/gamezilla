import { accessibleName } from '@platform/a11y-shared/accessible-name';
import { isTransparentRole, roleOf } from '@platform/a11y-shared/roles';
import {
  isHiddenFromAt,
  unpainted,
  withStableStyles,
} from '@platform/a11y-shared/visibility';
import type { UiCuePort } from '@platform/ui-client/theme-context';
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
