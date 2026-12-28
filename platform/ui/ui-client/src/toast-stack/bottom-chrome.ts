import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';
import { useAppFrameDockedPill } from '../app-frame-chrome/index';

type BottomChromeKind = 'bar' | 'commands' | 'commands-tools' | undefined;

type BottomChromeState = {
  readonly chrome: BottomChromeKind;
  readonly bottomActions: boolean;
  readonly formActions: HTMLElement | undefined;
};

const EMPTY_BOTTOM_CHROME: BottomChromeState = {
  chrome: undefined,
  bottomActions: false,
  formActions: undefined,
};

function sameBottomChrome(a: BottomChromeState, b: BottomChromeState): boolean {
  return (
    a.chrome === b.chrome &&
    a.bottomActions === b.bottomActions &&
    a.formActions === b.formActions
  );
}

const MAX_VISIBILITY_DEPTH = 64;

function isElementVisible(el: HTMLElement): boolean {
  if (el.closest('[hidden]') !== null) return false;
  const view = el.ownerDocument.defaultView;
  if (view === null || typeof view.getComputedStyle !== 'function') return true;
  let node: HTMLElement | null = el;
  for (let depth = 0; depth < MAX_VISIBILITY_DEPTH; depth += 1) {
    if (node === null) return true;
    const style = view.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    node = node.parentElement;
  }
  return true;
}

function visibleElement(
  root: ParentNode,
  selector: string
): HTMLElement | undefined {
  for (const el of root.querySelectorAll<HTMLElement>(selector)) {
    if (isElementVisible(el)) return el;
  }
  return undefined;
}

function hasVisibleMatch(root: ParentNode, selector: string): boolean {
  return visibleElement(root, selector) !== undefined;
}

function bottomChromeKind(root: ParentNode): BottomChromeKind {
  if (
    hasVisibleMatch(
      root,
      '[data-component="BottomTabBar"], [data-component="AppTabBar"], [data-component="ScreenFooter"]'
    )
  )
    return 'bar';
  if (
    hasVisibleMatch(
      root,
      '[data-game-slot="controls"] [data-component="GameCommandBar"], [data-view-actions] [data-component="GameCommandBar"]'
    )
  )
    return hasVisibleMatch(root, '[data-game-tools]')
      ? 'commands-tools'
      : 'commands';
  return undefined;
}

function detectBottomChrome(root: ParentNode): BottomChromeState {
  return {
    chrome: bottomChromeKind(root),
    formActions: visibleElement(
      root,
      '[data-component="ScreenFooter"] [data-component="FormActionsFooter"]'
    ),
    bottomActions: hasVisibleMatch(
      root,
      '[data-bottom-actions], [data-view-actions]'
    ),
  };
}

const BOTTOM_CHROME_SELECTOR =
  '[data-component="BottomTabBar"], [data-component="AppTabBar"], [data-component="ScreenFooter"], [data-component="FormActionsFooter"], [data-component="GameCommandBar"], [data-game-tools], [data-bottom-actions], [data-view-actions], [data-component="LiveSpacePill"][data-placement="dock"]';

function nodeTouchesBottomChrome(node: Node): boolean {
  return (
    node instanceof Element &&
    (node.matches(BOTTOM_CHROME_SELECTOR) ||
      node.querySelector(BOTTOM_CHROME_SELECTOR) !== null)
  );
}

function affectsBottomChrome(records: readonly MutationRecord[]): boolean {
  return records.some((record) => {
    if (
      record.target instanceof Element &&
      record.target.closest('[data-toast-host], [data-game-board]') !== null
    )
      return false;
    if (record.type === 'attributes')
      return (
        record.attributeName === 'data-bottom-actions' ||
        nodeTouchesBottomChrome(record.target)
      );
    return (
      Array.from(record.addedNodes).some(nodeTouchesBottomChrome) ||
      Array.from(record.removedNodes).some(nodeTouchesBottomChrome)
    );
  });
}

function observeFormClearance(
  stack: HTMLElement | undefined,
  actions: HTMLElement | undefined
): (() => void) | undefined {
  const host = stack?.parentElement;
  const view = actions?.ownerDocument.defaultView;
  if (!stack || !actions || !host || !view) return undefined;
  const measure = (): void => {
    const buttons = actions.getBoundingClientRect();
    const alerts = host.getBoundingClientRect();
    const beside = alerts.right <= buttons.left || alerts.left >= buttons.right;
    if (beside || alerts.top >= buttons.bottom || buttons.top < alerts.height) {
      stack.style.removeProperty('--toast-form-clearance');
      return;
    }
    stack.style.setProperty(
      '--toast-form-clearance',
      String(buttons.top - alerts.bottom) + 'px'
    );
  };
  measure();
  const observer =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(measure);
  observer?.observe(host);
  observer?.observe(actions);
  if (actions.parentElement) observer?.observe(actions.parentElement);
  view.addEventListener('resize', measure);
  view.addEventListener('scroll', measure, true);
  return () => {
    observer?.disconnect();
    view.removeEventListener('resize', measure);
    view.removeEventListener('scroll', measure, true);
    stack.style.removeProperty('--toast-form-clearance');
  };
}

export function useBottomChrome(
  anchor: Accessor<'top' | 'dialog' | 'bottom'>,
  containedPortalHost: Accessor<HTMLElement | undefined>,
  stack: Accessor<HTMLElement | undefined>
) {
  const dockedPill = useAppFrameDockedPill();
  const scope = (): ParentNode =>
    containedPortalHost()?.parentElement ?? document;
  const [revision, setRevision] = createSignal(0);
  const bump = (): void => {
    setRevision((n) => n + 1);
  };
  createEffect(
    () => (anchor() === 'bottom' ? scope() : undefined),
    (target) => {
      if (target === undefined) return undefined;
      bump();
      if (typeof MutationObserver === 'undefined') return undefined;
      const observed: Node = target instanceof Document ? target.body : target;
      const observer = new MutationObserver((records) => {
        if (affectsBottomChrome(records)) bump();
      });
      observer.observe(observed, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden', 'style', 'class', 'data-bottom-actions'],
      });
      return () => observer.disconnect();
    }
  );
  const chrome = createMemo(
    () => {
      revision();
      return anchor() === 'bottom'
        ? detectBottomChrome(scope())
        : EMPTY_BOTTOM_CHROME;
    },
    { equals: sameBottomChrome }
  );
  createEffect(
    () => ({ stack: stack(), actions: chrome().formActions }),
    (current) => observeFormClearance(current.stack, current.actions)
  );
  const hasDockedPill = (): boolean => {
    if (dockedPill()) return true;
    if (anchor() !== 'bottom') return false;
    revision();
    return hasVisibleMatch(
      scope(),
      '[data-component="LiveSpacePill"][data-placement="dock"]'
    );
  };
  return { chrome, hasDockedPill };
}
