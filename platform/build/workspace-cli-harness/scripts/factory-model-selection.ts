// @io-wall-ok clock filesystem process
import {
  type FactoryPolicyInput,
  type ItemSample,
  isRecord,
  type ModelSelectionInput,
  type ProviderSample,
  parseFactoryPolicyInput,
  parseModelSelectionInput,
  type QuotaErrorSample,
  type ThreadSample,
} from './factory-model-input';

export type {
  FactoryPolicyInput,
  ItemSample,
  ModelSelectionInput,
  ProviderSample,
  QuotaErrorSample,
  ThreadSample,
} from './factory-model-input';
export {
  parseFactoryPolicyInput,
  parseModelSelectionInput,
} from './factory-model-input';

export type ModelSelection =
  | {
      readonly decision: 'launch';
      readonly instanceId: string;
      readonly model: string;
    }
  | { readonly decision: 'none' };

export type QuotaCheckTarget = {
  readonly environmentId: string;
  readonly threadId: string;
  readonly providerInstanceId: string;
};

export type ItemPolicyDecision = {
  readonly countedFailures: number;
  readonly skip: boolean;
  readonly excludeInstanceId?: string;
  readonly newestCountedThread?: {
    readonly environmentId: string;
    readonly threadId: string;
  };
  readonly modelByWorker: Readonly<Record<string, ModelSelection>>;
};

export type FactoryPolicyOutput = {
  readonly blockedByWorker: Readonly<Record<string, readonly string[]>>;
  readonly quotaCheckNeeded: readonly QuotaCheckTarget[];
  readonly workers: Readonly<
    Record<
      string,
      { readonly eligible: boolean; readonly modelSelection: ModelSelection }
    >
  >;
  readonly items: Readonly<Record<string, ItemPolicyDecision>>;
};

type Preference = {
  readonly family: string;
  readonly preferredInstanceIds: readonly string[];
  readonly modelPattern: RegExp;
  readonly modelTiers: readonly RegExp[];
};

const BLOCK_WINDOW_MS = 90 * 60_000;
const RETRY_WINDOW_MS = 6 * 60 * 60_000;
const MIN_WORK_ITEMS = 15;
const MAX_ITEM_RETRIES = 3;

export const MODEL_PREFERENCES: readonly Preference[] = [
  {
    family: 'grok',
    preferredInstanceIds: ['grok_2'],
    modelPattern: /^grok-/i,
    modelTiers: [/build-fast$/i, /build$/i],
  },
  {
    family: 'claude',
    preferredInstanceIds: ['claude_bjvouga'],
    modelPattern: /^claude-sonnet-/i,
    modelTiers: [],
  },
  {
    family: 'antigravity',
    preferredInstanceIds: ['antigravity_2'],
    modelPattern: /^gemini-.*-neon$/i,
    modelTiers: [],
  },
];

const DENIED_INSTANCE_ID = /^(?:codex|claudeAgent)(?:_|$)/;
const RESET_PATTERN =
  /resets?\s+in\s+(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+)\s*s)?/i;

function matchesFamily(provider: ProviderSample, family: string): boolean {
  const needle = family.toLowerCase();
  return (
    provider.displayName.toLowerCase().includes(needle) ||
    provider.instanceId.toLowerCase().includes(needle)
  );
}

function isEnabledCandidate(provider: ProviderSample): boolean {
  if (!provider.canRunChildTask) return false;
  if (
    provider.constraints.some((constraint) =>
      constraint.toLowerCase().includes('disabl')
    )
  ) {
    return false;
  }
  return !DENIED_INSTANCE_ID.test(provider.instanceId);
}

function isAvailable(
  provider: ProviderSample,
  input: ModelSelectionInput
): boolean {
  if (!isEnabledCandidate(provider)) return false;
  if (input.blocked.includes(provider.instanceId)) return false;
  return (
    input.excludeInstanceId === undefined ||
    provider.instanceId !== input.excludeInstanceId
  );
}

function versionSegments(model: string): readonly number[] {
  return (model.match(/\d+/g) ?? []).map(Number);
}

function compareVersions(a: readonly number[], b: readonly number[]): number {
  const len = Math.max(a.length, b.length);
  for (let index = 0; index < len; index += 1) {
    const diff = (b[index] ?? 0) - (a[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function modelTierRank(model: string, tiers: readonly RegExp[]): number {
  const index = tiers.findIndex((pattern) => pattern.test(model));
  return index === -1 ? tiers.length : index;
}

function pickBestModel(
  models: readonly string[],
  preference: Preference
): string | undefined {
  const matching = models.filter((model) =>
    preference.modelPattern.test(model)
  );
  return [...matching].sort(
    (a, b) =>
      compareVersions(versionSegments(a), versionSegments(b)) ||
      modelTierRank(a, preference.modelTiers) -
        modelTierRank(b, preference.modelTiers) ||
      (a < b ? -1 : a > b ? 1 : 0)
  )[0];
}

function rankInstances(
  candidates: readonly ProviderSample[],
  preference: Preference
): readonly ProviderSample[] {
  const preferredRank = (provider: ProviderSample): number => {
    const rank = preference.preferredInstanceIds.indexOf(provider.instanceId);
    return rank === -1 ? preference.preferredInstanceIds.length : rank;
  };
  return [...candidates].sort(
    (a, b) =>
      preferredRank(a) - preferredRank(b) ||
      (a.instanceId < b.instanceId ? -1 : a.instanceId > b.instanceId ? 1 : 0)
  );
}

export function selectFactoryModel(input: ModelSelectionInput): ModelSelection {
  for (const preference of MODEL_PREFERENCES) {
    const candidates = rankInstances(
      input.providers.filter(
        (provider) =>
          matchesFamily(provider, preference.family) &&
          isAvailable(provider, input)
      ),
      preference
    );
    for (const provider of candidates) {
      const model = pickBestModel(provider.models, preference);
      if (model !== undefined) {
        return { decision: 'launch', instanceId: provider.instanceId, model };
      }
    }
  }
  return { decision: 'none' };
}

function isUnfitThread(thread: ThreadSample): boolean {
  return thread.title.includes('· unfit ·');
}

function isQueuedThread(thread: ThreadSample): boolean {
  return thread.title.includes('· queued ·');
}

export function parseResetDurationMs(text: string): number | null {
  const match = RESET_PATTERN.exec(text);
  if (match === null) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = match[2] ? Number(match[2]) : 0;
  const seconds = match[3] ? Number(match[3]) : 0;
  if (!match[1] && !match[2] && !match[3]) return null;
  return ((hours * 60 + minutes) * 60 + seconds) * 1000;
}

function isClearedByRecovery(
  failure: ThreadSample,
  threads: readonly ThreadSample[]
): boolean {
  if (isUnfitThread(failure) || failure.providerInstanceId === null)
    return false;
  return threads.some(
    (other) =>
      other.providerInstanceId === failure.providerInstanceId &&
      other.createdAtMs > failure.updatedAtMs &&
      other.status !== 'failed' &&
      !isUnfitThread(other) &&
      other.itemCount >= MIN_WORK_ITEMS
  );
}

function isClearedByQuotaReset(
  failure: ThreadSample,
  quotaErrors: readonly QuotaErrorSample[],
  nowMs: number
): boolean {
  if (isUnfitThread(failure) || failure.providerInstanceId === null)
    return false;
  const maxExpiry = failure.updatedAtMs + BLOCK_WINDOW_MS;
  return quotaErrors.some((sample) => {
    if (sample.providerInstanceId !== failure.providerInstanceId) return false;
    const duration = parseResetDurationMs(sample.errorText);
    if (duration === null) return false;
    const resetAt = Math.min(sample.errorAtMs + duration, maxExpiry);
    return resetAt >= failure.createdAtMs && nowMs >= resetAt;
  });
}

function isGlobalBlock(thread: ThreadSample): boolean {
  return (
    isUnfitThread(thread) ||
    (thread.status === 'failed' &&
      !thread.hasPullRequest &&
      thread.itemCount < MIN_WORK_ITEMS)
  );
}

function activeBlockingThreads(
  input: FactoryPolicyInput
): readonly ThreadSample[] {
  return input.threads.filter((thread) => {
    if (thread.providerInstanceId === null) return false;
    if (input.nowMs - thread.updatedAtMs > BLOCK_WINDOW_MS) return false;
    if (!isUnfitThread(thread) && thread.status !== 'failed') return false;
    if (isClearedByRecovery(thread, input.threads)) return false;
    return !isClearedByQuotaReset(thread, input.quotaErrors, input.nowMs);
  });
}

function blockedForWorker(
  environmentId: string,
  blockers: readonly ThreadSample[],
  sweepBlocked: readonly string[]
): readonly string[] {
  const ids = new Set<string>(sweepBlocked);
  for (const thread of blockers) {
    if (thread.providerInstanceId === null) continue;
    if (isGlobalBlock(thread) || thread.environmentId === environmentId) {
      ids.add(thread.providerInstanceId);
    }
  }
  return [...ids].sort();
}

function candidateInstanceIds(providers: readonly ProviderSample[]): string[] {
  const ids = new Set<string>();
  for (const preference of MODEL_PREFERENCES) {
    for (const provider of providers) {
      if (
        isEnabledCandidate(provider) &&
        matchesFamily(provider, preference.family) &&
        pickBestModel(provider.models, preference) !== undefined
      ) {
        ids.add(provider.instanceId);
      }
    }
  }
  return [...ids].sort();
}

function newestQuotaTarget(
  environmentId: string,
  providerInstanceId: string,
  blockers: readonly ThreadSample[]
): QuotaCheckTarget | null {
  const relevant = blockers.filter(
    (thread) =>
      thread.providerInstanceId === providerInstanceId &&
      (isGlobalBlock(thread) || thread.environmentId === environmentId)
  );
  if (relevant.length === 0 || relevant.some(isUnfitThread)) return null;
  const newest = [...relevant].sort((a, b) => b.updatedAtMs - a.updatedAtMs)[0];
  if (newest === undefined) return null;
  return {
    environmentId: newest.environmentId,
    threadId: newest.threadId,
    providerInstanceId,
  };
}

function collectQuotaChecks(
  input: FactoryPolicyInput,
  blockers: readonly ThreadSample[],
  selections: Readonly<Record<string, ModelSelection>>
): readonly QuotaCheckTarget[] {
  const checked = new Set(
    input.quotaErrors.map((entry) => entry.providerInstanceId)
  );
  const sweep = new Set(input.sweepBlocked);
  const seen = new Set<string>();
  const targets: QuotaCheckTarget[] = [];
  for (const worker of input.workers) {
    if (selections[worker.environmentId]?.decision === 'launch') continue;
    for (const providerId of candidateInstanceIds(worker.providers)) {
      if (checked.has(providerId) || sweep.has(providerId)) continue;
      const target = newestQuotaTarget(
        worker.environmentId,
        providerId,
        blockers
      );
      const key = target ? `${target.environmentId}:${target.threadId}` : '';
      if (target !== null && !seen.has(key)) {
        seen.add(key);
        targets.push(target);
      }
    }
  }
  return targets;
}

function mentionsItem(title: string, number: number): boolean {
  const target = String(number);
  for (const match of title.matchAll(/#(\d+)/g)) {
    const start = match.index ?? 0;
    const before = start > 0 ? (title[start - 1] ?? '') : '';
    if (match[1] === target && !/\d/.test(before)) return true;
  }
  return false;
}

function countsAsCompletedGiveUp(
  thread: ThreadSample,
  item: ItemSample
): boolean {
  return (
    thread.status === 'completed' &&
    thread.itemCount >= MIN_WORK_ITEMS &&
    !item.sloRepairMerged &&
    !item.hasActiveThread &&
    !item.hasMergingPr
  );
}

function threadCountsForItem(
  thread: ThreadSample,
  item: ItemSample,
  nowMs: number
): boolean {
  if (!mentionsItem(thread.title, item.number)) return false;
  if (nowMs - thread.updatedAtMs > RETRY_WINDOW_MS) return false;
  if (isQueuedThread(thread) || isUnfitThread(thread)) return false;
  if (thread.status === 'failed') {
    return thread.hasPullRequest || thread.itemCount >= MIN_WORK_ITEMS;
  }
  return countsAsCompletedGiveUp(thread, item);
}

function evaluateItem(
  item: ItemSample,
  input: FactoryPolicyInput,
  blockedByWorker: Readonly<Record<string, readonly string[]>>
): ItemPolicyDecision {
  const counted = input.threads
    .filter((thread) => threadCountsForItem(thread, item, input.nowMs))
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  const newest = counted[0];
  const skip = counted.length >= MAX_ITEM_RETRIES;
  const excludeInstanceId =
    counted.length >= 1 && newest?.providerInstanceId
      ? newest.providerInstanceId
      : undefined;
  const modelByWorker: Record<string, ModelSelection> = {};
  for (const worker of input.workers) {
    modelByWorker[worker.environmentId] = skip
      ? { decision: 'none' }
      : selectFactoryModel({
          providers: worker.providers,
          blocked: blockedByWorker[worker.environmentId] ?? [],
          ...(excludeInstanceId === undefined ? {} : { excludeInstanceId }),
        });
  }
  return {
    countedFailures: counted.length,
    skip,
    ...(excludeInstanceId === undefined ? {} : { excludeInstanceId }),
    ...(newest === undefined
      ? {}
      : {
          newestCountedThread: {
            environmentId: newest.environmentId,
            threadId: newest.threadId,
          },
        }),
    modelByWorker,
  };
}

export function evaluateFactoryPolicy(
  input: FactoryPolicyInput
): FactoryPolicyOutput {
  const blockers = activeBlockingThreads(input);
  const blockedByWorker: Record<string, readonly string[]> = {};
  const selections: Record<string, ModelSelection> = {};
  const workers: Record<
    string,
    { readonly eligible: boolean; readonly modelSelection: ModelSelection }
  > = {};
  for (const worker of input.workers) {
    const blocked = blockedForWorker(
      worker.environmentId,
      blockers,
      input.sweepBlocked
    );
    blockedByWorker[worker.environmentId] = blocked;
    const selection = selectFactoryModel({
      providers: worker.providers,
      blocked,
    });
    selections[worker.environmentId] = selection;
    workers[worker.environmentId] = {
      eligible: selection.decision === 'launch',
      modelSelection: selection,
    };
  }
  const items: Record<string, ItemPolicyDecision> = {};
  for (const item of input.items) {
    items[String(item.number)] = evaluateItem(item, input, blockedByWorker);
  }
  return {
    blockedByWorker,
    quotaCheckNeeded: collectQuotaChecks(input, blockers, selections),
    workers,
    items,
  };
}

if (import.meta.main) {
  if (process.argv[2] !== '--stdin' || process.stdin.isTTY) {
    throw new Error('Expected --stdin with a piped model selection sample');
  }
  const raw: unknown = await Bun.stdin.json();
  const result =
    isRecord(raw) && Array.isArray(raw['workers'])
      ? evaluateFactoryPolicy(parseFactoryPolicyInput(raw, Date.now()))
      : selectFactoryModel(parseModelSelectionInput(raw));
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
