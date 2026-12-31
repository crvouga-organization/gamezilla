import { assert } from '@platform/assert-shared/singleton';
import type {
  SystemDefinition,
  SystemInvariant,
} from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type {
  FidelityGaps,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import { createRuntime } from '@platform/test-runtime-shared/create-runtime';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineProperty } from '@platform/test-runtime-shared/define-property';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type {
  Capability,
  Session,
} from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';

export type Trouble =
  | 'cannot-open'
  | 'jams'
  | 'hides-a-broken-contract'
  | 'breaks-a-contract'
  | 'stops-after-a-hidden-broken-contract'
  | 'picks-nobody'
  | 'leaves-the-light-on'
  | 'cannot-close'
  | 'squeaks-when-closing'
  | 'drops-long-letters';

export type Mailbox = {
  readonly session: Session;
  readonly trouble: Trouble | null;
  readonly delivered: string[];
  posted: number;
  open: boolean;
  lightOn: boolean;
};

const PEOPLE = ['ann', 'bob'] as const;

function pushThrough(pages: number): void {
  assert.ok(pages <= 5, 'a letter fits through the slot');
}

function hideTheJam(pages: number): void {
  try {
    pushThrough(pages);
  } catch {
    return;
  }
}

function sufferFrom(trouble: Trouble | null, pages: number): void {
  const isStuck = pages > 5;
  if (trouble === 'jams' && isStuck) throw new RangeError('it is jammed');
  if (trouble === 'breaks-a-contract') pushThrough(pages);
  if (trouble === 'hides-a-broken-contract') hideTheJam(pages);
  if (trouble === 'stops-after-a-hidden-broken-contract') {
    hideTheJam(pages);
    if (isStuck) throw new RangeError('no letter comes out');
  }
}

export const post = defineAction<Mailbox, [string, number]>({
  name: 'post',
  enabled: ({ open }) => open,
  sample:
    ({ trouble }) =>
    (rng) => {
      if (trouble === 'picks-nobody') throw new Error('there is nobody');
      return [
        PEOPLE[Math.floor(rng.next() * PEOPLE.length)] ?? 'ann',
        1 + Math.floor(rng.next() * 9),
      ];
    },
  act: (mailbox, person, pages) => {
    const { session, trouble } = mailbox;
    sufferFrom(trouble, pages);
    mailbox.posted += 1;
    if (trouble === 'drops-long-letters' && pages > 7) return;
    session.network.send('office', person, `${person}:${String(pages)}`);
  },
});

export const shut = defineAction<Mailbox>({
  name: 'shut',
  enabled: ({ open }) => open,
  weight: 0.2,
  act: (mailbox) => {
    mailbox.open = false;
  },
});

const nothingInvented = defineProperty({
  name: 'nothingInvented',
  check: ({ delivered, posted }: Mailbox) => {
    if (new Set(delivered).size > posted) throw new Error('mail from nowhere');
  },
});

const COMMON = {
  domain: 'realtime',
  scope: 'one mailbox',
  severity: 'high',
  evidence: 'what was posted and what arrived',
  basis: 'the fixture itself',
  needs: [],
  trust: 'provisional',
} as const;

export const INVARIANTS: readonly SystemInvariant<Mailbox>[] = [
  {
    ...COMMON,
    id: 'mailbox.nothing-invented',
    property: 'nothingInvented',
    contract: 'Only posted letters arrive.',
    timing: 'step',
    guarantee: 'safety',
  },
  {
    ...COMMON,
    id: 'mailbox.everything-arrives',
    contract: 'Every posted letter arrives in the end.',
    timing: 'settled',
    guarantee: 'eventual',
    check: ({ surface: { delivered, posted } }) => {
      if (delivered.length < posted)
        throw new Error(`${String(posted - delivered.length)} letters missing`);
    },
  },
  {
    ...COMMON,
    id: 'mailbox.light-goes-out',
    contract: 'The light is off once the mailbox is gone.',
    timing: 'closed',
    guarantee: 'resource',
    check: ({ surface: { lightOn } }) => {
      if (lightOn) throw new Error('the light stayed on');
    },
  },
];

function openMailbox(session: Session, trouble: Trouble | null): Mailbox {
  if (trouble === 'cannot-open') throw new Error('the lid is stuck');
  const mailbox: Mailbox = {
    session,
    trouble,
    delivered: [],
    posted: 0,
    open: true,
    lightOn: true,
  };
  session.onDispose(() => {
    if (trouble === 'cannot-close') throw new Error('the lid will not shut');
    mailbox.lightOn = trouble === 'leaves-the-light-on';
    if (trouble === 'squeaks-when-closing') throw new RangeError('it squeaks');
  });
  session.network.register('office', () => undefined);
  for (const person of PEOPLE)
    session.network.register(person, (letter) => {
      mailbox.delivered.push(String(letter));
    });
  return mailbox;
}

export const mailboxSystem = (trouble: Trouble | null) =>
  defineSystem<Mailbox>({
    name: 'mailbox',
    create: (session) => openMailbox(session, trouble),
    observe: ({ delivered, open }) => ({ delivered, open }),
    runtimes: [
      defineRuntime({
        name: 'virtual',
        default: true,
        create: () => virtualTimeRuntime(),
      }),
      defineRuntime({
        name: 'limited',
        create: () =>
          createRuntime({
            caps: [],
            open: async (seed) => ({
              ...(await virtualTimeRuntime().open(seed)),
              caps: new Set<Capability>(),
            }),
          }),
      }),
    ],
    actions: [post, shut],
    properties: [nothingInvented],
  });

export function mailboxDefinition(
  trouble: Trouble | null,
  whileSettling: () => Promise<void>
): SystemDefinition<Mailbox> {
  return {
    id: `test/mailbox@${trouble ?? 'sound'}`,
    title: 'A mailbox',
    domain: 'realtime',
    sources: ['platform/testing/deterministic-scenario-shared/tests'],
    mechanisms: ['model-based'],
    simulation: 'Nothing outside this fixture exists.',
    system: mailboxSystem(trouble),
    overlapping: ['post'],
    accepts: ({ action, args: [, pages] }) =>
      action !== 'post' || (typeof pages === 'number' && pages > 0),
    invariants: INVARIANTS,
    settle: async ({ run }) => {
      await whileSettling();
      await run.advanceTime(1_000);
    },
    elapse: { minMs: 1, maxMs: 100 },
    maxSteps: 10,
  };
}

export function mailboxTarget(
  trouble: Trouble | null,
  whileSettling: () => Promise<void> = () => Promise.resolve()
): ScenarioTarget {
  return systemTarget(mailboxDefinition(trouble, whileSettling));
}

export const STREET_GAPS: FidelityGaps = {
  actions: { shut: 'only the postman has a key' },
  observations: { 'mailbox.light-goes-out': 'the light is inside' },
  noise: { RangeError: 'a busy street jams the lid' },
  network: 'the post is real',
  time: 'a day lasts a day',
};

export function mailboxInTheStreet(trouble: Trouble | null): ScenarioTarget {
  return systemTarget({
    ...mailboxDefinition(trouble, () => Promise.resolve()),
    runtimes: { 'in-process': 'virtual', localhost: 'virtual' },
    gaps: { localhost: STREET_GAPS },
  });
}
