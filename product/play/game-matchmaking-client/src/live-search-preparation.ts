import { isPlainRecord } from '@platform/message-shared/message';
import type {
  MutateResult,
  MutationArgs,
} from '@platform/sync-engine-shared/mutations-types';
import type { ClientEnv } from '@product/app-env-client/client-env';
import { RESERVE_OPPONENT_SEARCH } from '@product/app-root-shared/live-requests';
import { preparedOpponentSearchMutation as prepared } from '@product/game-matchmaking-shared/prepared-opponent-search';
import { permissionDenial } from '@product/permissions-shared/reasons';

const TIMEOUT_MS = 10_000;

type Messages = Pick<ClientEnv['directMessages'], 'liveRequest'>;

function exactFields(
  value: unknown,
  keys: readonly string[]
): value is Record<string, unknown> {
  return (
    isPlainRecord(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function confirmationBody(response: unknown) {
  if (
    !exactFields(response, ['kind', 'status', 'results']) ||
    response['kind'] !== 'ok' ||
    response['status'] !== 200
  )
    throw new Error('Could not confirm the search request.');
  return response['results'];
}

function confirmation(response: unknown, requestId: string): MutateResult {
  const result = confirmationBody(response);
  if (
    exactFields(result, ['requestId', 'ok']) &&
    result['requestId'] === requestId &&
    result['ok'] === true
  )
    return { ok: true, mutationId: requestId };
  return confirmedFailure(result, requestId);
}

function confirmedFailure(result: unknown, requestId: string): MutateResult {
  const fields = ['requestId', 'ok', 'code', 'message'];
  const hasMeta = exactFields(result, [...fields, 'meta']);
  if (
    !(hasMeta || exactFields(result, fields)) ||
    result['requestId'] !== requestId ||
    result['ok'] !== false ||
    typeof result['code'] !== 'string' ||
    typeof result['message'] !== 'string'
  )
    throw new Error('Could not confirm the search request.');
  const refusal = {
    rule: prepared.name,
    code: result['code'],
    message: result['message'],
  };
  if (!hasMeta) return { ok: false, failures: [refusal] };
  const meta = result['meta'];
  const decision = exactFields(meta, ['decision'])
    ? permissionDenial(refusal.code, meta['decision'])
    : undefined;
  if (decision === undefined)
    throw new Error('Could not confirm the search request.');
  return { ok: false, failures: [{ ...refusal, meta: { decision } }] };
}

export function liveSearchPreparation(messages: Messages | undefined) {
  const port = messages?.liveRequest;
  if (!port?.supports(RESERVE_OPPONENT_SEARCH)) return undefined;
  const current = () =>
    messages?.liveRequest === port && port.supports(RESERVE_OPPONENT_SEARCH);
  return {
    current,
    async send(input: MutationArgs<typeof prepared>, signal?: AbortSignal) {
      if (input.phase !== 'prepare' || signal?.aborted || !current())
        throw new Error('Search interrupted.');
      const reply = await port.send(RESERVE_OPPONENT_SEARCH, input, {
        ...(signal === undefined ? {} : { signal }),
        timeoutMs: TIMEOUT_MS,
      });
      if (signal?.aborted || !current()) throw new Error('Search interrupted.');
      return confirmation(reply, input.requestId);
    },
  };
}
