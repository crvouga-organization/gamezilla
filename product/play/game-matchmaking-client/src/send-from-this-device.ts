import { isPlainRecord } from '@platform/message-shared/message';
import type { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import type {
  MutateResult,
  Mutation,
} from '@platform/sync-engine-shared/mutations-types';
import {
  multiplayerSpaceControl,
  takeMultiplayerDeviceControlMutation,
} from '@product/game-matchmaking-shared/multiplayer-device-control';
import { preparedOpponentSearchMutation } from '@product/game-matchmaking-shared/prepared-opponent-search';
import {
  confirmedStandaloneStopArgs,
  stopFindingOpponentMutation,
  takeControlAndStopOpponentSearchMutation,
} from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';

type MutationClient = Pick<ReturnType<typeof useMutationClient>, 'mutate'>;

const ANOTHER_DEVICE_CONTROLS = 'MULTIPLAYER_DEVICE_CONTROL_CHANGED';

export function isControlledElsewhere(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === ANOTHER_DEVICE_CONTROLS
  );
}

function standaloneControlOf(args: unknown) {
  if (!isPlainRecord(args) || args['spaceId'] !== undefined) return undefined;
  return multiplayerSpaceControl.safeParse(args['spaceControl']).data;
}

function mayTakeControl(
  mutation: Mutation<unknown>,
  result: MutateResult,
  retryWhile?: AbortSignal
) {
  return (
    !result.ok &&
    !retryWhile?.aborted &&
    !mutation.startedByApp &&
    !('withdrawal' in mutation && mutation.withdrawal) &&
    mutation.name !== takeControlAndStopOpponentSearchMutation.name &&
    isControlledElsewhere(result.failures[0])
  );
}

export function sendFromThisDevice<A>(
  client: MutationClient,
  mutation: Mutation<A>,
  args: A,
  retryWhile?: AbortSignal
): Promise<MutateResult> {
  return sendWithDeviceControl(client, mutation, args, { signal: retryWhile });
}

export async function sendWithDeviceControl<A>(
  client: MutationClient,
  mutation: Mutation<A>,
  args: A,
  attempt: {
    readonly signal?: AbortSignal | undefined;
    readonly check?: () => void;
    readonly send?:
      | ((input: A, signal?: AbortSignal) => Promise<MutateResult>)
      | undefined;
  }
): Promise<MutateResult> {
  const { signal: retryWhile, check } = attempt;
  const send = () => {
    check?.();
    return attempt.send === undefined
      ? client.mutate(mutation, args, retryWhile)
      : attempt.send(args, retryWhile);
  };
  if (mutation.name === preparedOpponentSearchMutation.name) return send();
  const stopping = mutation.name === stopFindingOpponentMutation.name;
  const target = stopping
    ? confirmedStandaloneStopArgs.safeParse(args).data
    : undefined;
  const result = await send();
  if (!mayTakeControl(mutation, result, retryWhile)) return result;
  check?.();
  if (stopping) {
    return target === undefined
      ? result
      : client.mutate(
          takeControlAndStopOpponentSearchMutation,
          target,
          retryWhile
        );
  }
  const control = standaloneControlOf(args);
  if (control === undefined) return result;
  const taken = await client.mutate(
    takeMultiplayerDeviceControlMutation,
    control,
    retryWhile
  );
  return taken.ok && !retryWhile?.aborted ? send() : result;
}
