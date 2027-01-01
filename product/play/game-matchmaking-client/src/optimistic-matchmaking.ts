import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { playMultiplayerMove } from '@product/game-matchmaking-shared/game';
import type {
  MultiplayerGame,
  MultiplayerSide,
} from '@product/game-matchmaking-shared/game-state';
import {
  awaitingSetups,
  setupReadySides,
} from '@product/game-matchmaking-shared/game-state';
import type { PlayStakes } from '@product/game-matchmaking-shared/match-choice';
import {
  multiplayerSides,
  multiplayerVotes,
} from '@product/game-matchmaking-shared/multiplayer-roster';
import { type Accessor, createSignal } from 'solid-js';

export type OptimisticSearchRow = {
  readonly search_id: string;
  readonly match_id?: string | null;
  readonly standing: string;
  readonly time_control: string | null;
  readonly stakes?: string | null;
  readonly joined_at_ms: number | null;
};

export type OptimisticSearch =
  | {
      readonly kind: 'searching';
      readonly token: number;
      readonly requestId: string;
      readonly expectedSearchId?: string | undefined;
      readonly timeControl: string;
      readonly stakes?: PlayStakes | undefined;
      readonly joinedAtMs: number;
      readonly previousGameId: string | null;
      readonly replacedSearchId?: string | null | undefined;
      readonly reconciling?: boolean | undefined;
    }
  | {
      readonly kind: 'stopping';
      readonly token: number;
      readonly stoppedSearchId: string | null;
      readonly unconfirmedFind?: string | undefined;
      readonly reconciling?: boolean | undefined;
    };

export type ActiveSearchSession = {
  readonly unconfirmed?: true;
  readonly requestId: string;
  readonly joinedAtMs: number;
  readonly expectedSearchId: string;
  readonly timeControl: string;
  readonly stakes?: PlayStakes | undefined;
  readonly previousGameId: string | null;
};

export type SearchSessionState = {
  active: ActiveSearchSession | null;
  lastStoppedId: string | null;
  hadActivity: boolean;
};

export type OptimisticGamePatch =
  | {
      readonly kind: 'move';
      readonly token: number;
      readonly gameId: string;
      readonly baseRevision: number;
      readonly next: MultiplayerGame;
    }
  | {
      readonly kind: 'offer-draw';
      readonly token: number;
      readonly gameId: string;
      readonly baseRevision: number;
      readonly actorId: string;
    }
  | {
      readonly kind: 'decline-draw';
      readonly token: number;
      readonly gameId: string;
      readonly baseRevision: number;
      readonly actorId: string;
    }
  | {
      readonly kind: 'offer-rematch';
      readonly token: number;
      readonly gameId: string;
      readonly actorId: string;
    }
  | {
      readonly kind: 'decline-rematch';
      readonly token: number;
      readonly gameId: string;
      readonly actorId: string;
    }
  | {
      readonly kind: 'setup';
      readonly token: number;
      readonly gameId: string;
      readonly side: MultiplayerSide;
    };

function hasNewMatch(
  search: OptimisticSearchRow | null,
  rawGame: MultiplayerGame | null,
  previousGameId: string | null
): boolean {
  return (
    rawGame !== null &&
    rawGame.id !== previousGameId &&
    (rawGame.outcome === 'ongoing' ||
      (search?.standing === 'matched' && search.match_id === rawGame.id))
  );
}

function isStopSettled(
  rawSearch: OptimisticSearchRow | null,
  rawGame: MultiplayerGame | null,
  stop: Extract<OptimisticSearch, { kind: 'stopping' }>
) {
  if (rawSearch?.standing === 'waiting')
    return (
      stop.stoppedSearchId !== null &&
      rawSearch.search_id !== stop.stoppedSearchId
    );
  return (
    !stop.unconfirmedFind ||
    rawGame?.outcome === 'ongoing' ||
    (rawSearch?.standing === 'matched' &&
      rawSearch.search_id === stop.stoppedSearchId)
  );
}

export function isOptimisticSearchSettled(
  rawSearch: OptimisticSearchRow | null,
  rawGame: MultiplayerGame | null,
  optimistic: OptimisticSearch | null
): boolean {
  if (optimistic === null || optimistic.reconciling === true) return false;
  if (optimistic.kind === 'searching') {
    if (
      rawSearch?.standing === 'ended' &&
      rawSearch.search_id === optimistic.expectedSearchId
    )
      return true;
    if (
      rawSearch?.standing === 'waiting' &&
      rawSearch.search_id !== optimistic.replacedSearchId
    ) {
      return true;
    }
    return hasNewMatch(rawSearch, rawGame, optimistic.previousGameId);
  }
  return isStopSettled(rawSearch, rawGame, optimistic);
}

export function applyOptimisticSearch(
  rawSearch: OptimisticSearchRow | null,
  rawGame: MultiplayerGame | null,
  optimistic: OptimisticSearch | null
): OptimisticSearchRow | null {
  if (optimistic === null) return rawSearch;
  if (isOptimisticSearchSettled(rawSearch, rawGame, optimistic)) {
    return optimistic.kind === 'searching' &&
      rawSearch?.standing !== 'waiting' &&
      rawGame?.outcome === 'ongoing'
      ? null
      : rawSearch;
  }
  if (optimistic.kind === 'stopping') return null;
  if (hasNewMatch(rawSearch, rawGame, optimistic.previousGameId)) return null;
  return {
    search_id: `pending:${optimistic.requestId}`,
    standing: 'waiting',
    time_control: optimistic.timeControl,
    stakes: optimistic.stakes ?? null,
    joined_at_ms: optimistic.joinedAtMs,
  };
}

function hasActorVote(
  game: MultiplayerGame,
  offerBy: string | null,
  votes: string | null | undefined,
  actorId: string
): boolean {
  if (multiplayerSides(game).length > 2) {
    return Boolean(offerBy) && multiplayerVotes(game, votes).includes(actorId);
  }
  return offerBy === actorId;
}

function isDrawPatchSettled(
  rawGame: MultiplayerGame,
  patch: Extract<OptimisticGamePatch, { kind: 'offer-draw' | 'decline-draw' }>
): boolean {
  if (rawGame.outcome !== 'ongoing' || rawGame.revision > patch.baseRevision)
    return true;
  if (patch.kind === 'decline-draw') return !rawGame.draw_offer_by;
  return hasActorVote(
    rawGame,
    rawGame.draw_offer_by,
    rawGame.draw_votes,
    patch.actorId
  );
}

function isRematchPatchSettled(
  rawGame: MultiplayerGame,
  patch: Extract<
    OptimisticGamePatch,
    { kind: 'offer-rematch' | 'decline-rematch' }
  >
): boolean {
  if (patch.kind === 'decline-rematch') return !rawGame.rematch_offer_by;
  return hasActorVote(
    rawGame,
    rawGame.rematch_offer_by,
    rawGame.rematch_votes,
    patch.actorId
  );
}

function isPatchSettledForGame(
  rawGame: MultiplayerGame,
  patch: OptimisticGamePatch
): boolean {
  switch (patch.kind) {
    case 'move':
      return (
        rawGame.revision > patch.baseRevision || rawGame.outcome !== 'ongoing'
      );
    case 'offer-draw':
    case 'decline-draw':
      return isDrawPatchSettled(rawGame, patch);
    case 'offer-rematch':
    case 'decline-rematch':
      return isRematchPatchSettled(rawGame, patch);
    case 'setup':
      return (
        rawGame.outcome !== 'ongoing' ||
        setupReadySides(rawGame).includes(patch.side)
      );
  }
}

export function isOptimisticGameSettled(
  rawGame: MultiplayerGame | null,
  patch: OptimisticGamePatch | null
): boolean {
  if (patch === null) return false;
  if (rawGame === null || rawGame.id !== patch.gameId) return true;
  return isPatchSettledForGame(rawGame, patch);
}

function withOfferVote(
  game: MultiplayerGame,
  field: 'draw' | 'rematch',
  actorId: string
): MultiplayerGame {
  const offerKey = field === 'draw' ? 'draw_offer_by' : 'rematch_offer_by';
  const votesKey = field === 'draw' ? 'draw_votes' : 'rematch_votes';
  if (multiplayerSides(game).length > 2) {
    const prior = game[offerKey] ? multiplayerVotes(game, game[votesKey]) : [];
    const votes = [...new Set([...prior, actorId])];
    return {
      ...game,
      [offerKey]: game[offerKey] || actorId,
      [votesKey]: JSON.stringify(votes),
    };
  }
  return { ...game, [offerKey]: actorId };
}

function withSetupReady(
  game: MultiplayerGame,
  side: MultiplayerSide
): MultiplayerGame {
  const ready = setupReadySides(game);
  if (ready.includes(side)) return game;
  const next = [...ready, side];
  if (next.length >= multiplayerSides(game).length) return game;
  return { ...game, setup_ready: next.join(',') };
}

export function applyOptimisticGame(
  rawGame: MultiplayerGame | null,
  patch: OptimisticGamePatch | null
): MultiplayerGame | null {
  if (rawGame === null || patch === null) return rawGame;
  if (isOptimisticGameSettled(rawGame, patch)) return rawGame;
  if (patch.kind === 'move') return patch.next;
  if (patch.kind === 'offer-draw')
    return withOfferVote(rawGame, 'draw', patch.actorId);
  if (patch.kind === 'decline-draw')
    return { ...rawGame, draw_offer_by: '', draw_votes: null };
  if (patch.kind === 'offer-rematch')
    return withOfferVote(rawGame, 'rematch', patch.actorId);
  if (patch.kind === 'decline-rematch')
    return { ...rawGame, rematch_offer_by: '', rematch_votes: null };
  return withSetupReady(rawGame, patch.side);
}

export function computeOptimisticMove(
  game: MultiplayerGame,
  input: {
    readonly actorId: string;
    readonly uci: string;
    readonly nowMs: number;
  },
  rules: TurnGames
): MultiplayerGame | null {
  const turns = rules.turnsForPosition(game.fen);
  if (turns === undefined || turns.hands !== undefined) return null;
  if (rules.forPosition(game.fen).setup !== undefined) return null;
  if (awaitingSetups(game)) return null;
  try {
    const moved = playMultiplayerMove(
      game,
      {
        actorId: input.actorId,
        revision: game.revision,
        uci: input.uci,
        nowMs: input.nowMs,
      },
      rules
    ).game;
    return moved.outcome === 'ongoing'
      ? moved
      : { ...moved, outcome: 'ongoing', reason: null, turn: '' };
  } catch {
    return null;
  }
}

type SearchReconcileUpdate = {
  readonly expectedSearchId?: string | undefined;
  readonly replacedSearchId?: string | null;
  readonly stoppedSearchId?: string | null;
};

export type OptimisticMatchmaking = {
  readonly search: Accessor<OptimisticSearch | null>;
  readonly game: Accessor<OptimisticGamePatch | null>;
  readonly searchSession: SearchSessionState;
  readonly currentSearchToken: () => number;
  readonly startSearch: (input: {
    readonly requestId: string;
    readonly timeControl: string;
    readonly stakes?: PlayStakes | undefined;
    readonly joinedAtMs: number;
    readonly previousGameId: string | null;
    readonly replacedSearchId?: string | null;
    readonly reconciling?: boolean;
  }) => number;
  readonly stopSearch: (
    stoppedSearchId: string | null,
    options?: {
      readonly reconciling?: boolean;
      readonly unconfirmedFind?: string;
    }
  ) => number;
  readonly finishSearchReconcile: (
    token: number,
    update?: SearchReconcileUpdate
  ) => void;
  readonly clearSearch: (token: number) => void;
  readonly settleSearch: (token?: number) => void;
  readonly applyGame: (
    patch:
      | Omit<Extract<OptimisticGamePatch, { kind: 'move' }>, 'token'>
      | Omit<
          Extract<OptimisticGamePatch, { kind: 'offer-draw' | 'decline-draw' }>,
          'token'
        >
      | Omit<
          Extract<
            OptimisticGamePatch,
            { kind: 'offer-rematch' | 'decline-rematch' }
          >,
          'token'
        >
      | Omit<Extract<OptimisticGamePatch, { kind: 'setup' }>, 'token'>
  ) => number;
  readonly clearGame: (token: number) => void;
  readonly settleGame: () => void;
};

function reconciledSearch(
  current: OptimisticSearch | null,
  token: number,
  active: ActiveSearchSession | null,
  update?: SearchReconcileUpdate
): OptimisticSearch | null {
  if (current === null || current.token !== token) return current;
  if (current.kind === 'searching') {
    return {
      ...current,
      reconciling: false,
      expectedSearchId: active?.expectedSearchId,
      replacedSearchId:
        update?.replacedSearchId !== undefined
          ? update.replacedSearchId
          : current.replacedSearchId,
    };
  }
  return {
    ...current,
    reconciling: false,
    stoppedSearchId:
      update?.stoppedSearchId !== undefined
        ? update.stoppedSearchId
        : current.stoppedSearchId,
  };
}

export function createOptimisticMatchmaking(): OptimisticMatchmaking {
  const [search, setSearch] = createSignal<OptimisticSearch | null>(null);
  const [game, setGame] = createSignal<OptimisticGamePatch | null>(null);
  const searchSession: SearchSessionState = {
    active: null,
    lastStoppedId: null,
    hadActivity: false,
  };
  let searchSeq = 0;
  let gameSeq = 0;
  return {
    search,
    game,
    searchSession,
    currentSearchToken: () => searchSeq,
    startSearch: (input) => {
      const token = ++searchSeq;
      setSearch({ kind: 'searching', token, ...input });
      return token;
    },
    stopSearch: (stoppedSearchId, options) => {
      const token = ++searchSeq;
      setSearch({
        kind: 'stopping',
        token,
        stoppedSearchId,
        reconciling: options?.reconciling,
        unconfirmedFind: options?.unconfirmedFind,
      });
      return token;
    },
    finishSearchReconcile: (token, update) => {
      setSearch((current) =>
        reconciledSearch(current, token, searchSession.active, update)
      );
    },
    clearSearch: (token) => {
      setSearch((current) => (current?.token === token ? null : current));
    },
    settleSearch: (token) => {
      setSearch((current) => {
        if (current === null) return null;
        if (token !== undefined && current.token !== token) return current;
        if (current.kind === 'searching' && current.reconciling !== true) {
          searchSession.active = null;
        }
        return null;
      });
    },
    applyGame: (patch) => {
      const token = ++gameSeq;
      setGame({ ...patch, token });
      return token;
    },
    clearGame: (token) => {
      setGame((current) => (current?.token === token ? null : current));
    },
    settleGame: () => setGame(null),
  };
}
