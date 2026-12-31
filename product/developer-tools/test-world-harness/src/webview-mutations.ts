import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import type { MutateResult } from '@platform/sync-engine-shared/mutations-types';
import { waitUntil } from '@platform/ui-testing-shared/wait';
import {
  TEST_MUTATIONS_GLOBAL,
  type TestMutationVerdict,
} from '@product/app-root-shared/test-mutations';
import { isTestMutationVerdict } from './json-shapes';

type Evaluate = { evaluate(script: string): Promise<unknown> };

export type DeviceMutations = {
  readonly send: (
    name: string,
    args: Readonly<Record<string, unknown>>
  ) => Promise<string>;
  readonly verdict: (ticket: string) => Promise<TestMutationVerdict | null>;
};

export type DeviceMutationResult = MutateResult;

export async function sendDeviceMutation(
  device: DeviceMutations,
  name: string,
  args: Readonly<Record<string, unknown>>
): Promise<() => Promise<DeviceMutationResult | null>> {
  const ticket = await device.send(name, args);
  return async () => {
    const verdict = await device.verdict(ticket);
    if (verdict === null) return null;
    if ('error' in verdict) throw new Error(verdict.error);
    return verdict.result;
  };
}

const HOOK = `globalThis[${JSON.stringify(TEST_MUTATIONS_GLOBAL)}]`;

const READY_MS = 20_000;

export function webviewMutations(view: Evaluate): DeviceMutations {
  return {
    send: async (name, args) => {
      await waitUntil(() => view.evaluate(`Boolean(${HOOK})`), {
        now: wallClock.now,
        timers: wallTimers,
        timeoutMs: READY_MS,
        description: 'the device mutation client',
      });
      const ticket = await view.evaluate(
        `${HOOK}.send(${JSON.stringify(name)}, ${JSON.stringify(JSON.stringify(args))})`
      );
      if (typeof ticket !== 'string')
        throw new Error('The device took no mutation');
      return ticket;
    },
    verdict: async (ticket) => {
      const raw = await view.evaluate(
        `${HOOK} ? ${HOOK}.verdict(${JSON.stringify(ticket)}) : null`
      );
      if (typeof raw !== 'string') return null;
      const verdict: unknown = JSON.parse(raw);
      if (!isTestMutationVerdict(verdict))
        throw new Error('The device returned a malformed mutation verdict');
      return verdict;
    },
  };
}
