import { afterAll } from 'bun:test';
import { registerRealStackBooter } from '@product/test-world-harness/real-stack';

import { createMaxFidelityStack } from './real-mode-stack';

const maxFidelity = createMaxFidelityStack();
registerRealStackBooter(maxFidelity.ensure);
afterAll(maxFidelity.stop);
