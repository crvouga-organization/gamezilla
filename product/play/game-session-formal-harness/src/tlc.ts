import { checkModel } from '@platform/formal-tools-server/tlc';
import { FORMAL_DIR, TLA_DIR, TLC_WORK_DIR } from './paths';

export const TLC_TIMEOUT_MS = 900_000;
export function runTlc(config: string, workers: '1' | 'auto' = '1') {
  return checkModel({
    formalDir: FORMAL_DIR,
    tlaDir: TLA_DIR,
    workDir: TLC_WORK_DIR,
    module: 'session.tla',
    config,
    timeoutMs: TLC_TIMEOUT_MS,
    workers,
  });
}
