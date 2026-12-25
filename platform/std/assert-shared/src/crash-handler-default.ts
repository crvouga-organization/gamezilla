import { AssertCrashError } from './assert-crash-error';
import type { CrashHandler } from './crash-handler';

export class FallbackCrashHandler implements CrashHandler {
  readonly priority = Number.MAX_SAFE_INTEGER;

  match(): boolean {
    return true;
  }

  crash(message: string, context?: Record<string, unknown>): never {
    throw new AssertCrashError(message, context);
  }
}
