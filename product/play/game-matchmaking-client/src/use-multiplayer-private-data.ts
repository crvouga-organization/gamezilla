import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { useRandom } from '@platform/uuid-client/solid';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  awaitingSetups,
  setupReadySides,
} from '@product/game-matchmaking-shared/game-state';
import { multiplayerSideOf } from '@product/game-matchmaking-shared/multiplayer-roster';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo, createSignal } from 'solid-js';

type ArrangedSetup = {
  readonly gameId: string;
  readonly setup: string;
};

function useArrangedSetup(game: Accessor<MultiplayerGame | null>) {
  const [arranged, setArranged] = createSignal<ArrangedSetup | null>(null);
  const draft = createMemo((): string => {
    const choice = arranged();
    return choice !== null && choice.gameId === game()?.id ? choice.setup : '';
  });
  const arrangeFor = (setup: string | undefined): void => {
    const id = game()?.id;
    if (id !== undefined && setup !== undefined)
      setArranged({ gameId: id, setup });
  };
  return { draft, arrangeFor };
}

function choosingSetup(
  current: MultiplayerGame | null,
  mine: GameSide | null,
  ownLoading: boolean
): boolean {
  return (
    !ownLoading &&
    current !== null &&
    mine !== null &&
    awaitingSetups(current) &&
    !setupReadySides(current).includes(mine)
  );
}

function useAcceptedSetup(
  game: Accessor<MultiplayerGame | null>,
  myId: Accessor<string>
) {
  const [accepted, setAccepted] = createSignal<
    ArrangedSetup & { ownerId: string }
  >();
  const choose = async (
    setup: string,
    send: (value: string) => Promise<void>
  ) => {
    const gameId = game()?.id;
    const ownerId = myId();
    await send(setup);
    if (gameId !== undefined && gameId === game()?.id && ownerId === myId())
      setAccepted({ gameId, ownerId, setup });
  };
  const confirmed = () => {
    const choice = accepted();
    const current = game();
    if (
      !choice ||
      !current ||
      choice.gameId !== current.id ||
      choice.ownerId !== myId()
    )
      return null;
    const side = multiplayerSideOf(current, choice.ownerId);
    return side !== null && setupReadySides(current).includes(side)
      ? choice.setup
      : null;
  };
  return { choose, confirmed };
}

export function useMultiplayerPrivateSetup(
  game: Accessor<MultiplayerGame | null>,
  myId: Accessor<string>
) {
  const rules = useTurnGames();
  const random = useRandom();
  const own = createQuery(
    () => sql<{ setup: string }>`SELECT setup FROM chess_multiplayer_setups
    WHERE game_id = ${game()?.id ?? ''} AND owner_id = ${myId()} AND deleted_at IS NULL`
  );
  const setupRules = createMemo(() => {
    const current = game();
    return current === null ? undefined : rules.forPosition(current.fen).setup;
  });
  const side = createMemo(() => {
    const current = game();
    if (current === null) return null;
    return multiplayerSideOf(current, myId());
  });
  const { draft, arrangeFor } = useArrangedSetup(game);
  const { choose, confirmed } = useAcceptedSetup(game, myId);
  const ownSetup = (): string | null =>
    own.isLoading() ? null : (own.rows()[0]?.setup ?? confirmed());
  return {
    has: (): boolean => setupRules() !== undefined,
    side,
    own: ownSetup,
    choose,
    isLoading: own.isLoading,
    draft,
    choosing: (): boolean => choosingSetup(game(), side(), own.isLoading()),
    ready: (which: GameSide): boolean => {
      const current = game();
      return current !== null && setupReadySides(current).includes(which);
    },
    arrange: (setup: string): void => arrangeFor(setup),
    complete: (): boolean => setupRules()?.accept(draft(), game()?.fen) != null,
    random: (): void => arrangeFor(setupRules()?.random(random, game()?.fen)),
  };
}

export type MultiplayerPrivateSetup = ReturnType<
  typeof useMultiplayerPrivateSetup
>;

export function useMultiplayerHand(
  game: Accessor<MultiplayerGame | null>,
  myId: Accessor<string>
): {
  readonly hand: Accessor<string | null>;
  readonly isLoading: Accessor<boolean>;
} {
  const own = createQuery(
    () => sql<{ hand: string }>`SELECT hand FROM chess_multiplayer_hands
    WHERE game_id = ${game()?.id ?? ''} AND owner_id = ${myId()} AND deleted_at IS NULL`
  );
  return {
    hand: () => (own.isLoading() ? null : (own.rows()[0]?.hand ?? null)),
    isLoading: own.isLoading,
  };
}
