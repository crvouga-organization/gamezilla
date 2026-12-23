const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const NON_LAYOUT_ATTRIBUTES = new Set([
  'data-tight',
  'tabindex',
  'aria-live',
  'aria-atomic',
  'aria-label',
  'aria-describedby',
  'aria-pressed',
]);

function isInteriorSvgMutation(record: MutationRecord, el: Element): boolean {
  if (el.namespaceURI !== SVG_NAMESPACE) return false;
  if (el.localName !== 'svg') return true;
  return record.type === 'childList' || record.type === 'characterData';
}

function isVisuallyHiddenMutation(
  record: MutationRecord,
  el: Element
): boolean {
  const hidden = el.closest('.sr-only');
  if (hidden === null) return false;
  return !(
    record.type === 'attributes' &&
    record.attributeName === 'class' &&
    el === hidden
  );
}

export function recordAffectsLayout(record: MutationRecord): boolean {
  if (record.type === 'attributes') {
    if (record.attributeName === 'data-board-fits') return true;
    if (
      record.attributeName !== null &&
      NON_LAYOUT_ATTRIBUTES.has(record.attributeName)
    )
      return false;
  }
  const el =
    record.target instanceof Element
      ? record.target
      : record.target.parentElement;
  if (el === null) return true;
  return (
    !isInteriorSvgMutation(record, el) && !isVisuallyHiddenMutation(record, el)
  );
}
