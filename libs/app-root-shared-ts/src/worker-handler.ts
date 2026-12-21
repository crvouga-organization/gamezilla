export type ExecutionContext = {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
};

export type ScheduledController = {
  readonly scheduledTime: number;
  readonly cron: string;
  readonly noRetry: boolean;
};

export type ExportedHandler<Env = unknown> = {
  fetch?(
    request: Request,
    env: Env,
    ctx: ExecutionContext
  ): Response | Promise<Response>;
  scheduled?(
    controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext
  ): void | Promise<void>;
};
