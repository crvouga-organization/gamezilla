import { checkModel } from '@platform/formal-tools-server/tlc';
import { RUN_TIMEOUT_MS } from '@platform/formal-tools-server/tool-run';
import { FORMAL_DIR, TLA_DIR, TLC_WORK_DIR } from './paths';

export const NIGHTLY_TLC_TIMEOUT_MS = 30 * 60_000;
export function runTlc(config: string, timeoutMs = RUN_TIMEOUT_MS) {
  return checkModel({
    formalDir: FORMAL_DIR,
    tlaDir: TLA_DIR,
    workDir: TLC_WORK_DIR,
    module: 'reconcile.tla',
    config,
    timeoutMs,
    workers: '1',
  });
}
