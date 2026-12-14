import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { wallTimers } from '@pkgs/clock-shared-ts/wall';
import { polyfillDisposal } from '@pkgs/polyfill-shared-ts/disposal';
import { createFailureHandler } from '@pkgs/ui-recovery-client-ts/recovery';

polyfillDisposal();
assert.registerCrashHandler(createFailureHandler(wallTimers));
