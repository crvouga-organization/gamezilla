import type { Scenario } from '@pkgs/deterministic-scenario-shared-ts/scenario';
import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';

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
    sources: ['pkgs/exploratory-testing-shared-ts/tests'],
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
