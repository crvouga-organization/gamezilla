import { assert } from '@platform/assert-shared/singleton';
import { wallTimers } from '@platform/clock-shared/wall';
import { polyfillDisposal } from '@platform/polyfill-shared/disposal';
import { createFailureHandler } from '@platform/ui-recovery-client/recovery';

polyfillDisposal();
assert.registerCrashHandler(createFailureHandler(wallTimers));
