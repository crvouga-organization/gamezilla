import type { CompanionFocus } from './companion-director';

type MarkAttribute = 'data-companion-focus' | 'data-companion-hint';

function selectorValue(value: string) {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

function selectorsOf(focus: CompanionFocus): string {
  return [
    ...(focus.targets ?? []).map(
      (name) => `[data-companion-target~="${selectorValue(name)}"]`
    ),
    ...(focus.cells ?? []).map(
      (cell) => `[data-companion-cell="${selectorValue(cell)}"]`
    ),
  ].join(',');
}

export function markFocus(
  focus: CompanionFocus,
  attribute: MarkAttribute
): () => void {
  const selectors = selectorsOf(focus);
  if (typeof document === 'undefined' || !selectors) return () => undefined;
  let marked: ReadonlySet<Element> = new Set();
  const mark = () => {
    const wanted = new Set(document.querySelectorAll(selectors));
    for (const element of marked)
      if (!wanted.has(element)) element.removeAttribute(attribute);
    for (const element of wanted)
      if (!marked.has(element)) element.setAttribute(attribute, '');
    marked = wanted;
  };
  mark();
  const watcher =
    typeof MutationObserver === 'undefined'
      ? undefined
      : new MutationObserver(mark);
  watcher?.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-companion-cell', 'data-companion-target'],
  });
  return () => {
    watcher?.disconnect();
    for (const element of marked) element.removeAttribute(attribute);
  };
}
