import type {
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuPoint,
} from '@platform/ui-client/context-menu';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ClipboardPasteIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FeedbackIcon,
  ImageIcon,
  LinkIcon,
  PrinterIcon,
  RedoIcon,
  RefreshCwIcon,
  ScissorsIcon,
  SearchIcon,
  TextCursorInputIcon,
  UndoIcon,
} from '@platform/ui-client/icons';
import type { BrowserPort } from '@product/feedback-shared/browser';
import { SUBJECT_FEEDBACK } from '@product/feedback-shared/bug-report-subject';
import type { BugReportSubject } from '@product/feedback-shared/types';
import {
  describeSubject,
  type MenuTarget,
  readMenuTarget,
} from './feedback-subject';

export const CONTEXT_MENU = {
  label: 'Actions',
  reportBug: SUBJECT_FEEDBACK,
  copy: 'Copy',
  cut: 'Cut',
  paste: 'Paste',
  selectAll: 'Select all',
  undo: 'Undo',
  redo: 'Redo',
  openLink: 'Open link',
  openLinkInNewTab: 'Open link in new tab',
  copyLink: 'Copy link address',
  openImageInNewTab: 'Open image in new tab',
  copyImage: 'Copy image',
  saveImage: 'Save image',
  back: 'Back',
  forward: 'Forward',
  reload: 'Reload',
  copyPageLink: 'Copy page link',
  print: 'Print…',
  pasteRefused:
    'This browser does not let the app paste. Press Ctrl+V (⌘V on a Mac) instead.',
  copyFailed:
    'This browser did not let the app copy. Select it and press Ctrl+C (⌘C on a Mac) instead.',
} as const;

const SEARCH_QUOTE_LENGTH = 24;

function searchText(selected: string): string {
  const words = selected.replace(/\s+/g, ' ').trim();
  const quote =
    words.length > SEARCH_QUOTE_LENGTH
      ? `${words.slice(0, SEARCH_QUOTE_LENGTH - 1).trimEnd()}…`
      : words;
  return `Search the web for “${quote}”`;
}

type ContextMenuActions = {
  readonly browser: BrowserPort;
  readonly report: () => void;
  readonly refused: (notice: string) => void;
};

function item(
  id: string,
  label: string,
  icon: ContextMenuItem['icon'],
  onSelect: () => void
): ContextMenuItem {
  return { id, label, icon, onSelect };
}

function unless(available: boolean, offered: ContextMenuItem): ContextMenuItem {
  return available ? offered : { ...offered, disabled: true };
}

function copier(actions: ContextMenuActions, text: string): () => void {
  return () =>
    void actions.browser.writeText(text).then((copied) => {
      if (!copied) actions.refused(CONTEXT_MENU.copyFailed);
    });
}

function linkGroup(
  link: NonNullable<MenuTarget['link']>,
  actions: ContextMenuActions
): ContextMenuGroup {
  const { browser } = actions;
  return {
    id: 'link',
    items: [
      item('open-link', CONTEXT_MENU.openLink, LinkIcon, () =>
        browser.follow(link.element)
      ),
      item(
        'open-link-in-new-tab',
        CONTEXT_MENU.openLinkInNewTab,
        ExternalLinkIcon,
        () => browser.openInNewTab(link.href)
      ),
      item(
        'copy-link',
        CONTEXT_MENU.copyLink,
        CopyIcon,
        copier(actions, link.href)
      ),
    ],
  };
}

function imageGroup(
  src: string,
  actions: ContextMenuActions
): ContextMenuGroup {
  const { browser } = actions;
  return {
    id: 'image',
    items: [
      item(
        'open-image-in-new-tab',
        CONTEXT_MENU.openImageInNewTab,
        ImageIcon,
        () => browser.openInNewTab(src)
      ),
      item('copy-image', CONTEXT_MENU.copyImage, CopyIcon, () => {
        void browser.copyImage(src).then((copied) => {
          if (!copied) actions.refused(CONTEXT_MENU.copyFailed);
        });
      }),
      item('save-image', CONTEXT_MENU.saveImage, DownloadIcon, () =>
        browser.saveImage(src)
      ),
    ],
  };
}

function fieldGroups(
  field: NonNullable<MenuTarget['field']>,
  actions: ContextMenuActions
): ContextMenuGroup[] {
  const { browser } = actions;
  const selected = field.selected !== '';
  const edit = (command: 'cut' | 'copy', fallback: () => void) => () => {
    if (!browser.edit(command)) fallback();
  };
  return [
    {
      id: 'history',
      items: [
        item('undo', CONTEXT_MENU.undo, UndoIcon, () => browser.edit('undo')),
        item('redo', CONTEXT_MENU.redo, RedoIcon, () => browser.edit('redo')),
      ],
    },
    {
      id: 'field',
      items: [
        unless(
          selected,
          item(
            'cut',
            CONTEXT_MENU.cut,
            ScissorsIcon,
            edit('cut', () => {
              copier(actions, field.selected)();
              browser.insertText('');
            })
          )
        ),
        unless(
          selected,
          item(
            'copy',
            CONTEXT_MENU.copy,
            CopyIcon,
            edit('copy', copier(actions, field.selected))
          )
        ),
        item('paste', CONTEXT_MENU.paste, ClipboardPasteIcon, () => {
          void browser.readText().then((text) => {
            if (text === null) actions.refused(CONTEXT_MENU.pasteRefused);
            else browser.insertText(text);
          });
        }),
        item('select-all', CONTEXT_MENU.selectAll, TextCursorInputIcon, () =>
          browser.edit('selectAll')
        ),
      ],
    },
  ];
}

function selectionGroup(
  selected: string,
  actions: ContextMenuActions
): ContextMenuGroup {
  const { browser } = actions;
  return {
    id: 'selection',
    items: [
      item('copy', CONTEXT_MENU.copy, CopyIcon, copier(actions, selected)),
      item('search', searchText(selected), SearchIcon, () =>
        browser.search(selected)
      ),
      item('select-all', CONTEXT_MENU.selectAll, TextCursorInputIcon, () =>
        browser.edit('selectAll')
      ),
    ],
  };
}

function pageGroup(actions: ContextMenuActions): ContextMenuGroup {
  const { browser } = actions;
  const history = browser.history();
  return {
    id: 'page',
    items: [
      unless(
        history.back,
        item('back', CONTEXT_MENU.back, ArrowLeftIcon, () => browser.back())
      ),
      unless(
        history.forward,
        item('forward', CONTEXT_MENU.forward, ArrowRightIcon, () =>
          browser.forward()
        )
      ),
      item('reload', CONTEXT_MENU.reload, RefreshCwIcon, () =>
        browser.reload()
      ),
      item(
        'copy-page-link',
        CONTEXT_MENU.copyPageLink,
        LinkIcon,
        copier(actions, browser.pageUrl())
      ),
      item('print', CONTEXT_MENU.print, PrinterIcon, () => browser.print()),
    ],
  };
}

const REPORT_SHORTCUT = 'mod+shift+b';

function contextMenuGroups(
  target: MenuTarget,
  actions: ContextMenuActions
): ContextMenuGroup[] {
  const groups: ContextMenuGroup[] = [];
  if (target.link) groups.push(linkGroup(target.link, actions));
  if (target.image) groups.push(imageGroup(target.image, actions));
  if (target.field) groups.push(...fieldGroups(target.field, actions));
  else if (target.selection)
    groups.push(selectionGroup(target.selection, actions));
  if (groups.length === 0) groups.push(pageGroup(actions));
  groups.push({
    id: 'report',
    items: [
      {
        ...item(
          'report-bug',
          CONTEXT_MENU.reportBug,
          FeedbackIcon,
          actions.report
        ),
        shortcut: REPORT_SHORTCUT,
      },
    ],
  });
  return groups;
}

type ContextMenuState = {
  readonly open: boolean;
  readonly at: ContextMenuPoint | null;
  readonly groups: readonly ContextMenuGroup[];
  readonly notice?: string | undefined;
};

export type ContextMenuControl = {
  state(): ContextMenuState;
  subscribe(listener: () => void): () => void;
  close(): void;
  dispose(): void;
};

const CLOSED: ContextMenuState = { open: false, at: null, groups: [] };

type MenuStore = {
  readonly state: () => ContextMenuState;
  readonly set: (next: ContextMenuState) => void;
  readonly close: () => void;
  readonly subscribe: (listener: () => void) => () => void;
  readonly clear: () => void;
};

function createMenuStore(): MenuStore {
  const listeners = new Set<() => void>();
  let current = CLOSED;
  const set = (next: ContextMenuState): void => {
    current = next;
    for (const listener of listeners) listener();
  };
  return {
    state: () => current,
    set,
    close: () => {
      if (current.open) set({ ...current, open: false, notice: undefined });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    clear: () => listeners.clear(),
  };
}

type MenuSession = {
  lastPointer: string | null;
  keyboardOpened: boolean;
};

type MenuHost = {
  readonly document: Document;
  readonly browser: BrowserPort;
  readonly onReport: (subject: BugReportSubject) => void;
  readonly menu: MenuStore;
  readonly session: MenuSession;
};

type Binding = readonly [EventTarget | null, string, EventListener, boolean];

function pointerTypeOf(event: Event): string | null {
  const type: unknown = 'pointerType' in event ? event.pointerType : undefined;
  return typeof type === 'string' && type !== '' ? type : null;
}

function asksForMenu(event: KeyboardEvent): boolean {
  return event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey);
}

function underFocus(element: Element): ContextMenuPoint {
  const box = element.getBoundingClientRect();
  const view = element.ownerDocument.defaultView;
  const height = view?.innerHeight ?? box.bottom;
  return {
    x: Math.max(0, box.left),
    y: Math.min(Math.max(0, box.bottom), height),
  };
}

function showMenu(
  host: MenuHost,
  element: Element,
  at: ContextMenuPoint,
  pointer: ContextMenuPoint | null
): boolean {
  const target = readMenuTarget(element);
  if (!target) return false;
  const subject = describeSubject(target, pointer);
  const groups = contextMenuGroups(target, {
    browser: host.browser,
    report: () => host.onReport(subject),
    refused: (notice) => host.menu.set({ open: true, at, groups, notice }),
  });
  host.menu.set({ open: true, at, groups });
  return true;
}

function openFromMouse(host: MenuHost, event: MouseEvent): void {
  if (event.shiftKey) return;
  if ((pointerTypeOf(event) ?? host.session.lastPointer) !== 'mouse') return;
  if (!(event.target instanceof Element)) return;
  const at = { x: event.clientX, y: event.clientY };
  if (showMenu(host, event.target, at, at)) event.preventDefault();
}

function onContextMenu(host: MenuHost, event: Event): void {
  const { menu, session } = host;
  if (session.keyboardOpened) {
    session.keyboardOpened = false;
    if (menu.state().open) event.preventDefault();
    return;
  }
  if (event.defaultPrevented) return;
  if (menu.state().open) {
    menu.close();
    return;
  }
  if (event instanceof MouseEvent) openFromMouse(host, event);
}

function onKeyDown(host: MenuHost, event: Event): void {
  if (!(event instanceof KeyboardEvent)) return;
  if (event.defaultPrevented || !asksForMenu(event) || host.menu.state().open)
    return;
  const focused = host.document.activeElement ?? host.document.body;
  if (!showMenu(host, focused, underFocus(focused), null)) return;
  event.preventDefault();
  host.session.keyboardOpened = true;
}

function bindingsFor(host: MenuHost): Binding[] {
  const { document, menu, session } = host;
  const view = document.defaultView;
  return [
    [
      document,
      'pointerdown',
      (event) => {
        session.lastPointer = pointerTypeOf(event);
        session.keyboardOpened = false;
      },
      true,
    ],
    [document, 'contextmenu', (event) => onContextMenu(host, event), false],
    [document, 'keydown', (event) => onKeyDown(host, event), false],
    [document, 'scroll', menu.close, true],
    [view, 'resize', menu.close, false],
    [view, 'blur', menu.close, false],
  ];
}

export function installContextMenu(options: {
  readonly document: Document;
  readonly browser: BrowserPort;
  readonly onReport: (subject: BugReportSubject) => void;
}): ContextMenuControl {
  const menu = createMenuStore();
  const host: MenuHost = {
    document: options.document,
    browser: options.browser,
    onReport: options.onReport,
    menu,
    session: { lastPointer: null, keyboardOpened: false },
  };
  const bindings = bindingsFor(host);
  for (const [target, type, listener, capture] of bindings)
    target?.addEventListener(type, listener, capture);
  return {
    state: menu.state,
    subscribe: menu.subscribe,
    close: menu.close,
    dispose(): void {
      for (const [target, type, listener, capture] of bindings)
        target?.removeEventListener(type, listener, capture);
      menu.clear();
    },
  };
}

export type SubjectActions = {
  active(): boolean;
  subscribe(listener: () => void): () => void;
  dispose(): void;
};

export const sessions = new WeakMap<SubjectActions, ContextMenuControl>();
