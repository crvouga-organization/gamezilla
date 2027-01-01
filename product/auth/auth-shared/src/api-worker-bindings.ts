type RoomNamespace = {
  idFromName(name: string): object;
  get(
    id: object,
    options?: { readonly locationHint?: string }
  ): {
    fetch: (request: Request) => Promise<Response>;
  };
};

export type RateLimiterBinding = {
  limit(options: { readonly key: string }): Promise<{
    readonly success: boolean;
  }>;
};

export type ApiWorkerBindings = {
  SECRETS_ENV?: string;
  API_URL?: string;
  DATABASE_URL?: string;
  FEATURE_FLAG_OVERRIDES?: string;
  ROOM?: RoomNamespace;
  PUBSUB_HUB?: RoomNamespace;
  DOORBELL_LIMITER?: RateLimiterBinding;
  TELEMETRY_LIMITER?: RateLimiterBinding;
  ROOM_LIMITER?: RateLimiterBinding;
};
