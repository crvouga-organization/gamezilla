import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { LINKED_MULTIPLAYER_PARAM } from '@libs/game-matchmaking-shared-ts/multiplayer-link';
import { spaceGameHref } from '@libs/spaces-client-ts/space-routes';
import { useHostedSpaceId } from '@libs/spaces-client-ts/use-hosted-space-id';
import { useStartSpace } from '@libs/spaces-client-ts/use-start-space';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  untrack,
} from 'solid-js';
import {
  type MultiplayerLinkAttempt,
  type MultiplayerLinkOpening,
  type MultiplayerLinkTarget,
  startMultiplayerLinkAttempt,
} from './multiplayer-link-attempt';

export type MultiplayerLinkOpeningState = {
  readonly opening: Accessor<MultiplayerLinkOpening>;
  readonly retry: () => void;
};

export function useMultiplayerLinkOpening(
  gameId: string
): MultiplayerLinkOpeningState {
  const myId = useMyId();
  const router = useRouter();
  const timers = useTimers();
  const startSpace = useStartSpace();
  const hosted = useHostedSpaceId(myId);
  const [opening, setOpening] = createSignal<MultiplayerLinkOpening>({
    kind: 'opening',
  });
  const [attempt, setAttempt] = createSignal(0);

  const resolveTarget = async (): Promise<MultiplayerLinkTarget> => {
    const hostedId = untrack(hosted.id);
    if (hostedId !== null) return { kind: 'space', spaceId: hostedId };
    const created = await startSpace();
    return created.kind === 'limited'
      ? { kind: 'spaceLimited', decision: created.decision }
      : { kind: 'space', spaceId: created.spaceId };
  };

  const localReady = createMemo<boolean>(
    (was) => was === true || hosted.ready()
  );
  let current: MultiplayerLinkAttempt | null = null;
  let answered = false;
  createEffect(localReady, (ready) => {
    answered = ready;
    if (ready) current?.ready();
  });
  createEffect(attempt, () => {
    const started = startMultiplayerLinkAttempt({
      timers,
      resolveTarget,
      openSpace: (spaceId) =>
        router.replace(
          spaceGameHref(spaceId, gameId, { [LINKED_MULTIPLAYER_PARAM]: '1' })
        ),
      settle: setOpening,
    });
    current = started;
    if (answered) started.ready();
    return started.cancel;
  });
  return { opening, retry: () => setAttempt((n) => n + 1) };
}
