import type {
  MutationBatchResponse as MutationUploadResult,
  MutationRequestItem as MutationUploadRow,
} from '@platform/sync-engine-shared/v2';
import {
  MAX_MUTATIONS_BODY_BYTES,
  type MutationRequestItem,
  type MutationVerdict,
  PAYLOAD_TOO_LARGE,
} from '@platform/sync-engine-shared/v2';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && !Array.isArray(value);
}

function isValidTopicPushSeqs(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isPlainRecord(value)) return false;
  for (const [topic, pushSeq] of Object.entries(value)) {
    if (
      topic.length === 0 ||
      typeof pushSeq !== 'string' ||
      pushSeq.length === 0
    )
      return false;
  }
  return true;
}

function isAcceptedVerdict(verdict: unknown, pending: Set<string>): boolean {
  if (!isPlainRecord(verdict)) return false;
  const { mutationId, status, code, message, meta } = verdict;
  if (typeof mutationId !== 'string' || !pending.delete(mutationId))
    return false;
  if (status === 'applied') return true;
  return (
    status === 'rejected' &&
    typeof code === 'string' &&
    typeof message === 'string' &&
    (meta === undefined || isPlainRecord(meta))
  );
}

export function validMutationResponse(
  value: unknown,
  mutations: readonly MutationUploadRow[]
): value is MutationUploadResult {
  if (!isPlainRecord(value)) return false;
  const { ok, serverTimeMs, ackSeq, verdicts, topicPushSeqs } = value;
  if (
    ok !== true ||
    !Number.isFinite(serverTimeMs) ||
    typeof ackSeq !== 'number' ||
    !Number.isSafeInteger(ackSeq) ||
    ackSeq < 0 ||
    !Array.isArray(verdicts) ||
    verdicts.length !== mutations.length ||
    !isValidTopicPushSeqs(topicPushSeqs)
  )
    return false;
  const pending = new Set(mutations.map((row) => row.id));
  const list: readonly unknown[] = verdicts;
  return list.every((verdict) => isAcceptedVerdict(verdict, pending));
}

const encoder = new TextEncoder();
const byteLength = (text: string) => encoder.encode(text).byteLength;

export function fitUploadBatch(
  rows: readonly MutationRequestItem[],
  maxBytes: number = MAX_MUTATIONS_BODY_BYTES
): readonly MutationRequestItem[] {
  let bytes = byteLength(JSON.stringify({ mutations: [] }));
  let count = 0;
  for (const row of rows) {
    bytes += byteLength(JSON.stringify(row)) + (count > 0 ? 1 : 0);
    if (bytes > maxBytes) break;
    count += 1;
  }
  return rows.slice(0, count);
}

export function oversizedVerdict(
  mutationId: string,
  maxBytes: number = MAX_MUTATIONS_BODY_BYTES
): Extract<MutationVerdict, { status: 'rejected' }> {
  return {
    mutationId,
    status: 'rejected',
    code: PAYLOAD_TOO_LARGE,
    message: `This change is larger than the ${maxBytes}-byte upload limit`,
  };
}
