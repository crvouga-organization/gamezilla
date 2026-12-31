/// <reference lib="dom" />

import { accessibleName } from '@platform/a11y-shared/accessible-name';
import { roleOf } from '@platform/a11y-shared/roles';

const CONTROLS =
  'button, a, input, textarea, [role="button"], [role="checkbox"], [role="switch"], [role="application"]';
const NAMED_HERE = 'data-named-here';
const LONGEST_NAME = 60;

export const FIELDS = 'input, textarea';

export type Looks = (element: Element) => boolean;

function hasAnOwnName(control: Element): boolean {
  return (
    control.hasAttribute('data-testid') && !control.hasAttribute(NAMED_HERE)
  );
}

function isNamedByItsBox(control: Element): boolean {
  return (
    control.matches(FIELDS) &&
    control.parentElement?.closest('[data-testid]')?.querySelector(FIELDS) ===
      control
  );
}

function spokenName(control: Element): string {
  const role = roleOf(control) ?? control.tagName.toLowerCase();
  return `${role} ${accessibleName(control).slice(0, LONGEST_NAME)}`;
}

function giveName(control: Element, name: string): void {
  if (control.getAttribute('data-testid') === name) return;
  control.setAttribute(NAMED_HERE, '');
  control.setAttribute('data-testid', name);
}

function takeNameFrom(control: Element): void {
  if (!control.hasAttribute(NAMED_HERE)) return;
  control.removeAttribute(NAMED_HERE);
  control.removeAttribute('data-testid');
}

export function nameWhatHasNoName(visible: Looks): void {
  const nameless = new Map(
    [...document.querySelectorAll(CONTROLS)]
      .filter((control) => !hasAnOwnName(control) && visible(control))
      .map((control) => [control, spokenName(control)])
  );
  for (const control of document.querySelectorAll(`[${NAMED_HERE}]`))
    if (!nameless.has(control)) takeNameFrom(control);
  const named = new Map<string, number>();
  for (const [control, name] of nameless) {
    if (isNamedByItsBox(control)) {
      takeNameFrom(control);
      continue;
    }
    const earlier = named.get(name) ?? 0;
    named.set(name, earlier + 1);
    giveName(
      control,
      earlier === 0 ? name : `${name} (${String(earlier + 1)})`
    );
  }
}
