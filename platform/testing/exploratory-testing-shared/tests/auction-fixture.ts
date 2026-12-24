import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';

type Auction = {
  readonly session: Session;
  readonly bids: number[];
  readonly lots: number;
  closed: boolean;
  lateBids: number;
};

export type AuctionDefect = 'takes-late-bids' | 'remembers-other-runs';

const bid = defineAction<Auction, [string, number]>({
  name: 'bid',
  sample: () => (rng) => [
    rng.next() < 0.5 ? 'ann' : 'bob',
    1 + Math.floor(rng.next() * 9),
  ],
  act: ({ session }, person, amount) => {
    session.network.send(person, 'house', amount);
  },
});

const close = defineAction<Auction>({
  name: 'close',
  act: ({ session }) => {
    session.network.send('clerk', 'house', 'close');
  },
});

function auctionSystem(defect: AuctionDefect | null) {
  const history = { runs: 0 };
  return defineSystem<Auction>({
    name: 'auction',
    create: (session) => {
      history.runs += 1;
      const auction: Auction = {
        session,
        bids: [],
        lots: defect === 'remembers-other-runs' ? history.runs : 1,
        closed: false,
        lateBids: 0,
      };
      session.network.register('house', (message) => {
        if (message === 'close') auction.closed = true;
        else if (!auction.closed) auction.bids.push(Number(message));
        else if (defect === 'takes-late-bids') auction.lateBids += 1;
      });
      return auction;
    },
    observe: ({ bids, closed, lots }) => ({ bids, closed, lots }),
    runtimes: [
      defineRuntime({
        name: 'virtual',
        default: true,
        create: () => virtualTimeRuntime(),
      }),
    ],
    actions: [bid, close],
  });
}

export function auctionTarget(defect: AuctionDefect | null): ScenarioTarget {
  return systemTarget<Auction>({
    id: `test/auction@${defect ?? 'sound'}`,
    title: 'An auction',
    domain: 'realtime',
    sources: ['platform/testing/exploratory-testing-shared/tests'],
    mechanisms: ['concurrency'],
    simulation: 'Nothing outside this fixture exists.',
    system: auctionSystem(defect),
    overlapping: ['bid', 'close'],
    invariants: [
      {
        id: 'auction.closes',
        contract: 'A closed auction takes no more bids.',
        domain: 'realtime',
        guarantee: 'safety',
        scope: 'one auction',
        timing: 'step',
        severity: 'high',
        evidence: 'the bids taken after closing',
        basis: 'the fixture itself',
        needs: [],
        trust: 'provisional',
        check: ({ surface: { lateBids } }) => {
          if (lateBids > 0) throw new Error('a late bid was taken');
        },
      },
    ],
    maxSteps: 6,
  });
}

export const BID_WHILE_CLOSING: Scenario = {
  target: 'test/auction',
  fidelity: 'in-process',
  seed: 1,
  input: null,
  network: null,
  steps: [
    {
      action: 'together',
      args: [
        [
          { action: 'bid', args: ['ann', 5] },
          { action: 'bid', args: ['bob', 6] },
          { action: 'close', args: [] },
        ],
      ],
    },
  ],
  decisions: { schedule: { rest: 'first', picks: [] } },
};
