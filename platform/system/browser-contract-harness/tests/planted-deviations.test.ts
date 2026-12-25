import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Tampering } from '@pkgs/browser-model-harness-ts/browser';
import type { BrowserKind } from '@pkgs/browser-model-harness-ts/browser-kinds';
import { answersOf } from '../src/contract';
import { CONTRACT_CASES } from '../src/contract-cases';
import {
  bundleContractScripts,
  withSimulatedBrowser,
} from '../src/simulated-browser';

const scripts = await bundleContractScripts();

type Deviation = {
  readonly name: string;
  readonly noticedBy: string;
  readonly tampering?: Partial<Tampering>;
  readonly otherwise?: Partial<BrowserKind>;
};

const DEVIATIONS: readonly Deviation[] = [
  {
    name: 'two handles on one file',
    noticedBy: 'files/one-handle-at-a-time',
    tampering: { sharesFiles: true },
  },
  {
    name: 'a worker that cannot be ended',
    noticedBy: 'files/an-ended-worker-lets-go',
    tampering: { endsWorkers: false },
  },
  {
    name: 'timers that cannot be stopped',
    noticedBy: 'lifecycle/turns-in-order',
    tampering: { stopsTimers: false },
  },
  {
    name: 'messages that arrive twice',
    noticedBy: 'channels/everybody-else-hears',
    tampering: { betweenTabs: (data) => [data, data] },
  },
  {
    name: 'messages that are lost',
    noticedBy: 'channels/a-goodbye-arrives',
    tampering: { betweenTabs: () => [] },
  },
  {
    name: 'values that are on disk at once',
    noticedBy: 'storage/a-killed-browser-may-forget-the-newest',
    otherwise: { savesAreasAfterMs: 0 },
  },
  {
    name: 'a port that says goodbye',
    noticedBy: 'workers/nobody-hears-a-port-end-on-close',
    otherwise: { announcesClosing: true },
  },
  {
    name: 'a page that is left and lost',
    noticedBy: 'lifecycle/going-back-loads-or-restores',
    otherwise: { keepsPages: false },
  },
  {
    name: 'a kept page without its locks',
    noticedBy: 'locks/given-back-on-leave',
    otherwise: { keepsLocksOfKeptPages: false },
  },
  {
    name: 'a freeze that nobody hears of',
    noticedBy: 'lifecycle/a-frozen-tab-stops',
    otherwise: { announcesFreezing: false },
  },
  {
    name: 'no private files',
    noticedBy: 'files/reads-and-writes-at-a-place',
    otherwise: { hasOriginFiles: false },
  },
];

test.each(DEVIATIONS.map((deviation) => [deviation.name, deviation] as const))(
  'the contract notices %s',
  async (_, { noticedBy, tampering, otherwise }) => {
    const contract = present(
      CONTRACT_CASES.find(({ id }) => id === noticedBy),
      noticedBy
    );
    const seen = await withSimulatedBrowser(
      {
        engine: 'chromium',
        scripts,
        ...(tampering && { tampering }),
        ...(otherwise && { otherwise }),
      },
      contract.play
    ).catch((error: unknown) => String(error));
    expect(answersOf(contract, 'chromium')).not.toContainEqual(seen);
  }
);
