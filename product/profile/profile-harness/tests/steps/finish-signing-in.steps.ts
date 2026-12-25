import { slowAccountReady } from '@product/test-world-harness/auth-actions';
import { Given } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { otherDevice } from '@product/test-world-harness/platform';

const SECOND_MS = 1_000;

Given(
  "signing in takes {int} seconds to finish on {actor}'s other device",
  async (w, seconds: number, actor: Actor) => {
    await w.s.apply(slowAccountReady, otherDevice(actor), seconds * SECOND_MS);
  }
);
