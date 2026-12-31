import { checkModel } from '@platform/formal-tools-server/tlc';
import { FORMAL_DIR, TLA_DIR, TLC_WORK_DIR } from './paths';

export function runTlc(module: string, config: string) {
  return checkModel({
    formalDir: FORMAL_DIR,
    tlaDir: TLA_DIR,
    workDir: TLC_WORK_DIR,
    module,
    config,
    workers: 'auto',
  });
}
