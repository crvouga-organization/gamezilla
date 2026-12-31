/// <reference lib="dom" />

import { present } from '@platform/assert-shared/present';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import { NOTHING_FAILS_UNSEEN } from '@platform/deterministic-scenario-shared/unseen-failures';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import { KNOWN_TO_THE_SERVER } from '@product/journey-scenarios-harness/journey-invariants';
import { Handles } from '@product/test-ids-shared/handles';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { anywhereTarget } from '../src/targets';
import { LEAVES_UNASKED, TAPS_ARE_ANSWERED } from '../src/wander-world';

const PLANTED = 'planted';
const NEIGHBOUR = 'about-terms';
const MENU = [
  Handles.statusCurrentUser,
  Handles.spaceClose,
  Handles.spaceBackToSpaces,
]
  .map((part) => `[data-testid="${part}"]`)
  .join(', ');

type Step = readonly [gesture: string, ...args: (string | number)[]];
type Gesture = CatalogAction<ProductHarness>;

export type Planted = {
  readonly html: string;
  readonly meanwhile?: (s: ProductHarness) => void;
  readonly pressed?: (control: HTMLElement, s: ProductHarness) => void;
  readonly then?: readonly Step[];
};

const ONCE_THE_PAGE_IS_STILL: Step = ['elapse', 5_000];
export const PRESS_IT: readonly Step[] = [
  ONCE_THE_PAGE_IS_STILL,
  ['tap', 'alice', PLANTED],
];

export function button(attributes = ''): string {
  return `<button data-testid="${PLANTED}" ${attributes}>Go</button>`;
}

export function failure(attributes = ''): string {
  return `<div role="alert" ${attributes}>Couldn't save</div>`;
}

export function leaves(s: ProductHarness, mustAsk: () => boolean): void {
  const browser = s.harness.browser('alice');
  browser.askBeforeLeaving(mustAsk);
  void browser.openExternalUrl('https://provider.example.test/');
}

function elementOf(testId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

async function plant(
  s: ProductHarness,
  { html, meanwhile, pressed }: Planted
): Promise<void> {
  const { ui } = present(s.actors.get('alice'), 'alice');
  await ui.get(NEIGHBOUR).expect.visible();
  const neighbour = present(elementOf(NEIGHBOUR), NEIGHBOUR);
  neighbour.insertAdjacentHTML('afterend', html);
  const control = elementOf(PLANTED);
  control?.addEventListener('click', () => pressed?.(control, s));
  meanwhile?.(s);
}

const thenPlanting =
  (planted: Planted) =>
  (gesture: Gesture): Gesture =>
    gesture.name === 'openPage'
      ? {
          ...gesture,
          act: async (s, ...args) => {
            await gesture.act(s, ...args);
            await plant(s, planted);
          },
        }
      : gesture;

export async function walkWith(planted: Planted): Promise<string> {
  const steps: readonly Step[] = [
    ['openPage', 'alice', '/more/about'],
    ...(planted.then ?? []),
  ];
  const scenario: Scenario = {
    target: 'journeys/anywhere',
    fidelity: 'in-process',
    seed: 1,
    input: { state: 1, game: 0 },
    network: null,
    decisions: null,
    steps: steps.map(([action, ...args]) => ({ action, args })),
  };
  const target = anywhereTarget({ alter: thenPlanting(planted) });
  const { failure } = await replayScenario(target, scenario, null);
  if (failure === null) return 'nothing';
  return failure.invariant ?? `${failure.kind}: ${failure.message}`;
}

type Defect = Planted & { readonly name: string; readonly breaks: string };

export const WANDER_DEFECTS: readonly Defect[] = [
  {
    name: 'has a button that does nothing',
    breaks: TAPS_ARE_ANSWERED,
    html: button(),
    then: PRESS_IT,
  },
  {
    name: 'has a dead button without a test id',
    breaks: TAPS_ARE_ANSWERED,
    html: '<button>Go nowhere</button>',
    then: [ONCE_THE_PAGE_IS_STILL, ['tap', 'alice', 'button Go nowhere']],
  },
  {
    name: 'has a dead button beside a clock',
    breaks: TAPS_ARE_ANSWERED,
    html: `${button()}<time data-testid="clock"></time>`,
    meanwhile: ({ session }) => {
      const clock = present(elementOf('clock'), 'a clock');
      session.ports.timers.setInterval(() => {
        clock.textContent = String(session.scheduler.clock.now());
      }, 1_000);
    },
    then: PRESS_IT,
  },
  {
    name: 'has a button that only looks pressed',
    breaks: TAPS_ARE_ANSWERED,
    html: button(),
    pressed: (control) => {
      control.dataset['pressed'] = 'true';
      delete control.dataset['pressed'];
    },
    then: PRESS_IT,
  },
  {
    name: 'shows a missing value',
    breaks: 'app.text-is-readable',
    html: '<p>Rating: undefined</p>',
  },
  {
    name: 'shows a failed calculation',
    breaks: 'app.text-is-readable',
    html: '<p>NaN points</p>',
  },
  {
    name: 'refuses to save without a reason',
    breaks: 'app.failures-are-explained',
    html: button(),
    pressed: (control) =>
      control.insertAdjacentHTML('afterend', failure('data-unexplained')),
    then: PRESS_IT,
  },
  {
    name: 'calls its own way to the provider unfinished work',
    breaks: LEAVES_UNASKED,
    html: button(),
    pressed: (_control, s) => leaves(s, () => true),
    then: PRESS_IT,
  },
  {
    name: 'never stops loading',
    breaks: 'app.loading-ends',
    html: '<div data-component="LoadingState">Loading…</div>',
  },
  {
    name: 'cannot load anything however often a person tries again',
    breaks: 'app.trying-again-helps',
    html: `<div data-failed-read="absent">No games ${button()}</div>`,
  },
  {
    name: 'goes by another name than the one the server has',
    breaks: KNOWN_TO_THE_SERVER.id,
    html: '',
    meanwhile: (s) => {
      const alice = present(s.actors.get('alice'), 'alice');
      s.actors.set('alice', {
        ...alice,
        memberId: () => Promise.resolve('somebody new'),
      });
    },
  },
  {
    name: 'falls back to the fatal error screen',
    breaks: 'app.no-error-screen',
    html: `<div data-testid="${Handles.rootErrorBoundary}">Sorry</div>`,
  },
  {
    name: 'loses its menu',
    breaks: 'app.account-menu-stays-in-reach',
    html: '',
    meanwhile: () => {
      for (const part of document.querySelectorAll(MENU))
        part.setAttribute('hidden', '');
    },
  },
  {
    name: 'searches forever',
    breaks: 'app.search-answers',
    html: `<p data-testid="${Handles.searchLoading}">Searching…</p>`,
  },
  {
    name: 'hides that a press failed',
    breaks: NOTHING_FAILS_UNSEEN.id,
    html: button(),
    pressed: (control) => {
      control.append('!');
      throw new Error('the press failed');
    },
    then: PRESS_IT,
  },
];
