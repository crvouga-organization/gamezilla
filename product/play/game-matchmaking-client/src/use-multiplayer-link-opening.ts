import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useMyId } from '@product/auth-client/use-current-user';
import { LINKED_MULTIPLAYER_PARAM } from '@product/game-matchmaking-shared/multiplayer-link';
import { spaceGameHref } from '@product/spaces-client/space-routes';
import { useHostedSpaceId } from '@product/spaces-client/use-hosted-space-id';
import { useStartSpace } from '@product/spaces-client/use-start-space';
import { type Accessor, createMemo, createSignal, untrack } from 'solid-js';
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
  createSteadyEffect(localReady, (ready) => {
    answered = ready;
    if (ready) current?.ready();
  });
  createSteadyEffect(attempt, () => {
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
