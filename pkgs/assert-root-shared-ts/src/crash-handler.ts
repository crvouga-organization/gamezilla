export type CrashHandler = {
  readonly priority: number;
  match(): boolean;
  crash(message: string, context?: Record<string, unknown>): void;
};
