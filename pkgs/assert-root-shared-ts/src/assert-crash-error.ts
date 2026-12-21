import { sanitizeContext } from './sanitize-context';

export class AssertCrashError extends Error {
  readonly context: Record<string, unknown> | undefined;
  readonly isAssertCrash = true as const;
  readonly __assertion_failure = true as const;

  constructor(message: string, context?: Record<string, unknown>) {
    super(message);
    this.name = 'AssertCrashError';
    this.context = sanitizeContext(context);
  }
}
