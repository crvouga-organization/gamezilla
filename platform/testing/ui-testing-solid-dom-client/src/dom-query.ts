import { ACTOR_ATTR } from '@platform/ui-client/testing/actors';
import { ancestorChain } from './dom-bounds';
import { isDomVisible } from './dom-visibility';

export { ACTOR_ATTR };

function escapeAttrValue(value: string): string {
  return value.replace(/["\\]/g, '\\$&');
}

function testIdSelector(testId: string): string {
  return `[data-testid="${escapeAttrValue(testId)}"]`;
}

function belongsToOtherActor(
  element: Element,
  container: Element | null
): boolean {
  const owner = element.closest(`[${ACTOR_ATTR}]`);
  if (owner === null) return false;
  return owner !== container;
}

function isPortalOf(container: Element | null): (element: Element) => boolean {
  return (element) =>
    !container?.contains(element) && !belongsToOtherActor(element, container);
}

function preferred(
  scoped: readonly Element[],
  portals: () => readonly Element[]
): Element | null {
  const own = scoped.find(isDomVisible);
  if (own !== undefined) return own;
  const others = portals();
  return others.find(isDomVisible) ?? scoped[0] ?? others[0] ?? null;
}

export function queryActorTestId(
  document: Document,
  container: Element | null,
  testId: string
): Element | null {
  const selector = testIdSelector(testId);
  return preferred(
    Array.from(container?.querySelectorAll(selector) ?? []),
    () =>
      Array.from(document.querySelectorAll(selector)).filter(
        isPortalOf(container)
      )
  );
}

export function actorTestIds(
  document: Document,
  container: Element | null
): (testId: string) => Element | null {
  const named = new Map<string | null, Element[]>();
  for (const element of document.querySelectorAll('[data-testid]')) {
    const testId = element.getAttribute('data-testid');
    const sameName = named.get(testId);
    if (sameName === undefined) named.set(testId, [element]);
    else sameName.push(element);
  }
  const isScoped = (element: Element) =>
    element !== container && container?.contains(element) === true;
  return (testId) => {
    const matches = named.get(testId) ?? [];
    return preferred(matches.filter(isScoped), () =>
      matches.filter(isPortalOf(container))
    );
  };
}

export function queryWithinTestId(
  parent: Element,
  testId: string
): Element | null {
  const matches = parent.querySelectorAll(testIdSelector(testId));
  return Array.from(matches).find(isDomVisible) ?? matches[0] ?? null;
}

export function elementTestIdPath(
  element: Element,
  container: Element | null
): readonly string[] {
  const path: string[] = [];
  for (const current of ancestorChain(element, container)) {
    const id = current.getAttribute('data-testid');
    if (id !== null && id !== '') path.unshift(id);
  }
  return path;
}

export function queryActorTestIdPath(
  document: Document,
  container: Element | null,
  path: readonly string[]
): Element | null {
  const first = path[0];
  if (first === undefined) return null;
  let current = queryActorTestId(document, container, first);
  for (const id of path.slice(1)) {
    if (current === null) return null;
    current = queryWithinTestId(current, id);
  }
  return current;
}

export function asElement(node: unknown): Element {
  if (node instanceof Element) return node;
  throw new TypeError('solid-dom: host node is not a DOM Element');
}
