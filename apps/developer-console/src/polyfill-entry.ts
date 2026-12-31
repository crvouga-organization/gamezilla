// @io-wall-ok build

import { setHotAssertsEnabled } from '@platform/assert-shared/hot-asserts';
import { assert } from '@platform/assert-shared/singleton';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { polyfillBuffer } from '@platform/polyfill-shared/buffer';
import { polyfillDisposal } from '@platform/polyfill-shared/disposal';
import { createFailureHandler } from '@platform/ui-recovery-client/recovery';

const forceHotAsserts = import.meta.env.VITE_FORCE_HOT_ASSERTS;
if (forceHotAsserts === '1' || forceHotAsserts === 'true') {
  setHotAssertsEnabled(true);
} else if (forceHotAsserts === '0' || forceHotAsserts === 'false') {
  setHotAssertsEnabled(false);
}

polyfillBuffer();
polyfillDisposal();
assert.registerCrashHandler(createFailureHandler(wallTimers));
