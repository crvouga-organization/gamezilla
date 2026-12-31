import { expect, test } from 'bun:test';
import type { Planted } from './wander-defects';
import {
  button,
  failure,
  leaves,
  PRESS_IT,
  WANDER_DEFECTS,
  walkWith,
} from './wander-defects';

test.each(WANDER_DEFECTS.map((defect) => [defect.name, defect] as const))(
  'a page that %s is caught',
  async (_name, { breaks, ...planted }) => {
    expect(await walkWith(planted)).toBe(breaks);
  }
);

test.each<[string, Planted]>([
  [
    'a button that changes the page',
    {
      html: button(),
      pressed: (control) => control.append('!'),
      then: PRESS_IT,
    },
  ],
  [
    'a button that answers for a moment only',
    {
      html: button(),
      pressed: (control) => {
        control.append('!');
        control.lastChild?.remove();
      },
      then: PRESS_IT,
    },
  ],
  [
    'a choice that is already made',
    { html: button('aria-pressed="true"'), then: PRESS_IT },
  ],
  [
    'an empty cell of a board',
    { html: button('data-companion-cell="e4"'), then: PRESS_IT },
  ],
  [
    'a failure with its reason',
    {
      html: button(),
      pressed: (control) => control.insertAdjacentHTML('afterend', failure()),
      then: PRESS_IT,
    },
  ],
  [
    'a button that leaves for a provider with its work done',
    {
      html: button(),
      pressed: (_control, s) => leaves(s, () => false),
      then: PRESS_IT,
    },
  ],
  [
    'a button that leaves while something else is under way',
    {
      html: button(),
      meanwhile: (s) => s.harness.browser('alice').askBeforeLeaving(() => true),
      pressed: (_control, s) => leaves(s, () => true),
      then: PRESS_IT,
    },
  ],
  [
    'a failure that is gone after another try',
    {
      html: `<div data-failed-read="absent">No games ${button()}</div>`,
      pressed: (control) => control.parentElement?.remove(),
    },
  ],
  ['a missing value in source text', { html: '<pre>undefined</pre>' }],
  ['a missing value nobody can see', { html: '<p hidden>undefined</p>' }],
])('%s breaks no rule', async (_name, planted) => {
  expect(await walkWith(planted)).toBe('nothing');
});
