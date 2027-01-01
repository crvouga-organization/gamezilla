import { isPlainRecord } from '@platform/message-shared/message';
import type {
  MutateResult,
  MutationArgs,
} from '@platform/sync-engine-shared/mutations-types';
import { raceUntilAborted } from '@platform/sync-engine-snapshots-client/race-until-aborted';
import type { ClientEnv } from '@product/app-env-client/client-env';
import { preparedOpponentSearchMutation as prepared } from '@product/game-matchmaking-shared/prepared-opponent-search';

const RESERVE = 'reserveOpponentSearchV1';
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
  if (
    !exactFields(result, ['requestId', 'ok', 'code', 'message']) ||
    result['requestId'] !== requestId ||
    result['ok'] !== false ||
    typeof result['code'] !== 'string' ||
    typeof result['message'] !== 'string'
  )
    throw new Error('Could not confirm the search request.');
  return {
    ok: false,
    failures: [
      { rule: prepared.name, code: result['code'], message: result['message'] },
    ],
  };
}

export function liveSearchPreparation(messages: Messages | undefined) {
  const port = messages?.liveRequest;
  if (!port?.supports(RESERVE)) return undefined;
  const current = () =>
    messages?.liveRequest === port && port.supports(RESERVE);
  return {
    current,
    async send(input: MutationArgs<typeof prepared>, signal?: AbortSignal) {
      if (input.phase !== 'prepare' || signal?.aborted || !current())
        throw new Error('Search interrupted.');
      const reply = await raceUntilAborted(
        port.send(RESERVE, input, {
          ...(signal === undefined ? {} : { signal }),
          timeoutMs: TIMEOUT_MS,
        }),
        signal ?? null
      );
      if (signal?.aborted || !current()) throw new Error('Search interrupted.');
      return confirmation(reply, input.requestId);
    },
  };
}
