export type ProviderSample = {
  readonly instanceId: string;
  readonly displayName: string;
  readonly canRunChildTask: boolean;
  readonly constraints: readonly string[];
  readonly models: readonly string[];
};

export type ModelSelectionInput = {
  readonly providers: readonly ProviderSample[];
  readonly blocked: readonly string[];
  readonly excludeInstanceId?: string;
};

export type WorkerProviders = {
  readonly environmentId: string;
  readonly providers: readonly ProviderSample[];
};

export type ThreadSample = {
  readonly environmentId: string;
  readonly threadId: string;
  readonly title: string;
  readonly status: string;
  readonly providerInstanceId: string | null;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly itemCount: number;
  readonly hasPullRequest: boolean;
};

export type QuotaErrorSample = {
  readonly providerInstanceId: string;
  readonly errorAtMs: number;
  readonly errorText: string;
};

export type ItemSample = {
  readonly number: number;
  readonly hasActiveThread: boolean;
  readonly hasMergingPr: boolean;
  readonly sloRepairMerged: boolean;
};

export type FactoryPolicyInput = {
  readonly nowMs: number;
  readonly workers: readonly WorkerProviders[];
  readonly threads: readonly ThreadSample[];
  readonly items: readonly ItemSample[];
  readonly sweepBlocked: readonly string[];
  readonly quotaErrors: readonly QuotaErrorSample[];
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isStringArray(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) && value.every((entry) => typeof entry === 'string')
  );
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value) {
    throw new Error(`expected non-empty string for ${label}`);
  }
  return value;
}

function requireText(value: unknown, label: string): string {
  if (typeof value !== 'string')
    throw new Error(`expected string for ${label}`);
  return value;
}

function requireCount(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`expected non-negative integer for ${label}`);
  }
  return value;
}

function requireArray(value: unknown, label: string): readonly unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  return value;
}

function parseOptionalString(value: unknown, label: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string')
    throw new Error(`expected string for ${label}`);
  return value;
}

function parseTimestamp(value: unknown, field: string): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return ms;
  }
  throw new Error(`invalid timestamp for ${field}`);
}

function parseModels(value: unknown): readonly string[] {
  if (!Array.isArray(value))
    throw new Error('provider models must be an array');
  return value.map((entry) => {
    if (typeof entry === 'string') return entry;
    if (isRecord(entry) && typeof entry['id'] === 'string') return entry['id'];
    throw new Error('malformed model entry in provider');
  });
}

function parseProvider(entry: unknown): ProviderSample {
  if (!isRecord(entry)) throw new Error('malformed provider sample');
  const rawId = entry['providerInstanceId'] ?? entry['instanceId'];
  const constraints = entry['constraints'] ?? [];
  const canRunChildTask = entry['canRunChildTask'] ?? true;
  if (
    typeof rawId !== 'string' ||
    !rawId ||
    typeof canRunChildTask !== 'boolean' ||
    !isStringArray(constraints)
  ) {
    throw new Error('malformed provider in model selection input');
  }
  const displayName =
    typeof entry['displayName'] === 'string' ? entry['displayName'] : rawId;
  return {
    instanceId: rawId,
    displayName,
    canRunChildTask,
    constraints,
    models: parseModels(entry['models']),
  };
}

export function parseModelSelectionInput(value: unknown): ModelSelectionInput {
  if (!isRecord(value) || !Array.isArray(value['providers'])) {
    throw new Error('model selection input needs a providers array');
  }
  const blocked: unknown = value['blocked'] ?? [];
  if (!isStringArray(blocked)) {
    throw new Error('model selection input blocked must be a string array');
  }
  const excludeInstanceId: unknown = value['excludeInstanceId'];
  if (
    excludeInstanceId !== undefined &&
    typeof excludeInstanceId !== 'string'
  ) {
    throw new Error('model selection input excludeInstanceId must be a string');
  }
  return {
    providers: value['providers'].map(parseProvider),
    blocked,
    ...(excludeInstanceId === undefined ? {} : { excludeInstanceId }),
  };
}

function hasLinkedPr(entry: Record<string, unknown>): boolean {
  const count = entry['pullRequestCount'];
  if (typeof count === 'number' && count > 0) return true;
  const prs = entry['pullRequests'];
  return Array.isArray(prs) && prs.length > 0;
}

function parseThread(entry: unknown): ThreadSample {
  if (!isRecord(entry)) throw new Error('malformed thread sample');
  return {
    environmentId: requireString(
      entry['environmentId'],
      'thread.environmentId'
    ),
    threadId: requireString(
      entry['threadId'] ?? entry['id'],
      'thread.threadId'
    ),
    title: requireText(entry['title'], 'thread.title'),
    status: requireString(entry['status'], 'thread.status'),
    providerInstanceId: parseOptionalString(
      entry['providerInstanceId'],
      'thread.providerInstanceId'
    ),
    createdAtMs: parseTimestamp(entry['createdAt'], 'thread.createdAt'),
    updatedAtMs: parseTimestamp(entry['updatedAt'], 'thread.updatedAt'),
    itemCount: requireCount(entry['itemCount'], 'thread.itemCount'),
    hasPullRequest: hasLinkedPr(entry),
  };
}

function parseQuotaError(entry: unknown): QuotaErrorSample {
  if (!isRecord(entry)) throw new Error('malformed quota error sample');
  return {
    providerInstanceId: requireString(
      entry['providerInstanceId'],
      'quotaError.providerInstanceId'
    ),
    errorAtMs: parseTimestamp(entry['errorAt'], 'quotaError.errorAt'),
    errorText: requireText(entry['errorText'], 'quotaError.errorText'),
  };
}

function parseItem(entry: unknown): ItemSample {
  if (!isRecord(entry)) throw new Error('malformed item in factory policy');
  const number = requireCount(entry['number'], 'item.number');
  if (number < 1) throw new Error('item number must be a positive integer');
  return {
    number,
    hasActiveThread: entry['hasActiveThread'] === true,
    hasMergingPr: entry['hasMergingPr'] === true,
    sloRepairMerged: entry['sloRepairMerged'] === true,
  };
}

function parseWorker(entry: unknown): WorkerProviders {
  if (!isRecord(entry) || !Array.isArray(entry['providers'])) {
    throw new Error('malformed worker in factory policy input');
  }
  return {
    environmentId: requireString(
      entry['environmentId'],
      'worker.environmentId'
    ),
    providers: entry['providers'].map(parseProvider),
  };
}

export function parseFactoryPolicyInput(
  value: unknown,
  defaultNowMs: number
): FactoryPolicyInput {
  if (!isRecord(value) || !Array.isArray(value['workers'])) {
    throw new Error('factory policy input needs a workers array');
  }
  const sweepBlocked: unknown = value['sweepBlocked'] ?? [];
  if (!isStringArray(sweepBlocked)) {
    throw new Error('sweepBlocked must be a string array');
  }
  const nowMs =
    value['nowMs'] === undefined
      ? defaultNowMs
      : parseTimestamp(value['nowMs'], 'nowMs');
  return {
    nowMs,
    workers: value['workers'].map(parseWorker),
    threads: requireArray(value['threads'], 'threads').map(parseThread),
    items: requireArray(value['items'], 'items').map(parseItem),
    sweepBlocked,
    quotaErrors: requireArray(value['quotaErrors'], 'quotaErrors').map(
      parseQuotaError
    ),
  };
}
