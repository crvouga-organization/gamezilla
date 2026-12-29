import { t } from '@lingui/core/macro';
import type { GameSeatStat } from '@platform/turn-game-shared/game-frame';
import type { BotDifficulty } from '@platform/turn-game-shared/game-rules';
import { seatBotLevels } from '@product/game-session-shared/game-session-options';
import type {
  GameSession,
  GameSessionParticipant,
  GameSessionSide,
} from '@product/game-session-shared/game-session-state';
import {
  GAME_SESSION_SIDES,
  gameSessionAwaitingSetup,
  gameSessionSetupReadySides,
} from '@product/game-session-shared/game-session-state';
import type { GamePlayerState } from '@product/game-ui-client/participants';
import {
  useGamePresentation,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
import { useGameSideLabel } from '@product/turn-game-client/use-game-side-label';
import { type Accessor, createMemo } from 'solid-js';
import type { FrameBoard } from './game-frame-play';
import { useFramePlayerPress } from './game-frame-player-press';
import { frameTable, sameTable } from './game-frame-table';
import type {
  FrameHolder,
  FrameInvitee,
  FramePlaySeat,
  FrameSeat,
  FrameSeatChoices,
  FrameSetupSeat,
  FrameTable,
} from './game-frame-view-types';
import { frameOpenSides, frameReservedSeats } from './game-frame-viewer';
import { useBotLevel } from './game-session-person';
import { sideRecord } from './game-session-side-record';
import {
  frameViewerHeld,
  usePersonName,
  useSeatNames,
  useSideClocks,
} from './game-session-status';
import type { GameSessionScreenModel } from './use-game-session-screen';

export function holderOf(
  participant: GameSessionParticipant,
  level: BotDifficulty | undefined
): FrameHolder {
  switch (participant.kind) {
    case 'person':
    case 'invitation':
      return { kind: participant.kind, person: participant.person };
    case 'bot':
      return { kind: 'bot', level };
    default:
      return { kind: participant.kind };
  }
}

export function frameSeatDeciding(
  game: GameSession,
  side: GameSessionSide,
  model: Pick<
    GameSessionScreenModel,
    'mySide' | 'submitting' | 'connected' | 'waiting' | 'canSubmit'
  >
): boolean {
  if (game.status !== 'active') return false;
  if (model.mySide() === side && frameViewerHeld(model)) return false;

  if (gameSessionAwaitingSetup(game))
    return !gameSessionSetupReadySides(game).includes(side);

  return game.awaiting.length > 0
    ? game.awaiting.includes(side)
    : game.turn === side;
}

function useFrameSeat(model: GameSessionScreenModel) {
  const presentation = useGamePresentation();
  const gameSideLabel = useGameSideLabel();
  const names = useSeatNames(model);
  const clocks = useSideClocks(model);
  const levels = sideRecord((side) => useBotLevel({ model, side }));
  return (game: GameSession, side: GameSessionSide): FrameSeat => ({
    side,
    sideLabel: gameSideLabel(game.fen, side),
    holder: holderOf(game[side], levels[side]()),
    plainName: names[side](),
    participant: { gameId: presentation(game.fen).id, side },
    clock: clocks[side](),
  });
}

export function frameSeatState(
  model: Pick<GameSessionScreenModel, 'awaySince' | 'myId'>,
  out: boolean,
  participant: Pick<GameSessionParticipant, 'kind' | 'person'>
): GamePlayerState | null {
  if (out) return { kind: 'out', label: t`Out` };
  return participant.kind === 'person' &&
    participant.person !== model.myId() &&
    model.awaySince(participant.person) !== null
    ? { kind: 'reconnecting', label: t`Away` }
    : null;
}

type SeatReading = {
  readonly stat: GameSeatStat | null;
  readonly out: boolean;
  readonly facts: readonly string[];
};
type SeatReadings = Readonly<Partial<Record<GameSessionSide, SeatReading>>>;

const NO_READINGS: SeatReadings = {};

function sameReading(a: SeatReading, b: SeatReading): boolean {
  return (
    a.out === b.out &&
    a.stat?.label === b.stat?.label &&
    a.stat?.value === b.stat?.value &&
    a.facts.length === b.facts.length &&
    a.facts.every((fact, index) => fact === b.facts[index])
  );
}

function sameReadings(a: SeatReadings, b: SeatReadings): boolean {
  return GAME_SESSION_SIDES.every((side) => {
    const one = a[side];
    const other = b[side];
    return one === undefined || other === undefined
      ? one === other
      : sameReading(one, other);
  });
}

function useSeatReadings(
  model: GameSessionScreenModel,
  board: FrameBoard
): Accessor<SeatReadings> {
  const presentation = useGamePresentation();
  return createMemo(
    (): SeatReadings => {
      const game = model.current();
      if (game === null) return NO_READINGS;
      const position = board.position();
      const seats = presentation(game.fen).frame.seats;
      return Object.fromEntries(
        game.sides.map((side) => [
          side,
          {
            stat: seats.stat(position, side),
            out: seats.out(position, side),
            facts: seats.facts(position, side, game.committed),
          },
        ])
      );
    },
    { equals: sameReadings }
  );
}

export function useFrameTable(
  model: GameSessionScreenModel,
  board: FrameBoard
): Accessor<FrameTable> {
  const presentation = useGamePresentation();
  const seat = useFrameSeat(model);
  const press = useFramePlayerPress(model.myId);
  const readings = useSeatReadings(model, board);
  const layout = createMemo(
    () => frameTable(model.current()?.sides ?? [], model.mySide()),
    { equals: sameTable }
  );
  const playSeat = (
    game: GameSession,
    side: GameSessionSide
  ): FramePlaySeat => {
    const reading = readings()[side];
    const participant = game[side];
    const awaitingSetup = gameSessionAwaitingSetup(game);
    const setupReady = gameSessionSetupReadySides(game).includes(side);
    return {
      ...seat(game, side),
      stat: reading?.stat ?? null,
      state: frameSeatState(model, reading?.out === true, participant),
      standIn: game.standIns.includes(side),
      privateSetup: awaitingSetup,
      committed: awaitingSetup ? setupReady : game.committed.includes(side),
      choosing: awaitingSetup ? !setupReady : game.awaiting.includes(side),
      facts: reading?.facts ?? [],
      deciding: frameSeatDeciding(game, side, model),
      reclaim:
        game.status === 'active' &&
        game.standIns.includes(side) &&
        participant.person === model.myId() &&
        model.canPlay(),
      onPress:
        participant.kind === 'person' ? press(participant.person) : undefined,
    };
  };
  return createMemo((): FrameTable => {
    const game = model.current();
    const table = layout();
    if (game === null) return { shape: 'none', near: null, others: [] };
    return {
      shape:
        presentation(game.fen).frame.playfield === 'card-table' &&
        table.shape !== 'none'
          ? 'board'
          : table.shape,
      near: table.near === null ? null : playSeat(game, table.near),
      others: table.others.map((side) => playSeat(game, side)),
    };
  });
}

export function frameReservedChoices(
  game: GameSession,
  side: GameSessionSide,
  model: {
    readonly myId: Accessor<string>;
    readonly canInvite: Accessor<boolean>;
    readonly members: Accessor<readonly string[]>;
    readonly inviteeNames: Accessor<ReadonlyMap<string, string>>;
  }
): FrameSeatChoices | null {
  const person = game.tournamentSeats?.[game.sides.indexOf(side)];
  if (
    game[side].kind !== 'open' ||
    !person ||
    person === model.myId() ||
    !model.canInvite() ||
    !model.members().includes(person)
  )
    return null;
  return {
    localPlayers: false,
    bots: false,
    difficulties: [],
    difficulty: undefined,
    invitees: [
      {
        person,
        plainName: model.inviteeNames().get(person) ?? '',
        disabled: false,
      },
    ],
  };
}

function useSeatChoices(model: GameSessionScreenModel) {
  const rules = useTurnGames();
  return (
    game: GameSession,
    side: GameSessionSide
  ): FrameSeatChoices | null => {
    if (!model.canConfigure()) return null;
    if (frameReservedSeats(game))
      return frameReservedChoices(game, side, model);
    const id = rules.forPosition(game.fen).id;
    const levels = model.canBot()
      ? seatBotLevels(game, side, rules)
      : undefined;
    return {
      localPlayers:
        rules.capability(id, 'vs-human')?.localPlayers === true &&
        game[side].kind !== 'person' &&
        game.sides.every(
          (seat) => !game[seat].person || game[seat].person === game.creator
        ),
      bots: levels !== undefined,
      difficulties: levels ?? [],
      difficulty: game.difficulty[side],
      invitees:
        model.canInvite() &&
        !game.sides.some((seat) => game[seat].kind === 'local')
          ? model.members().map((person) => ({
              person,
              plainName: model.inviteeNames().get(person) ?? '',
              disabled: game.sides.some(
                (other) => game[other].person === person
              ),
            }))
          : null,
    };
  };
}

export function useFrameOpponents(
  model: GameSessionScreenModel
): Accessor<readonly FrameInvitee[] | null> {
  return createMemo(() => {
    if (!model.canCreate() || !model.canInviteAtNewTable()) return null;
    const me = model.myId();
    return model
      .members()
      .filter((person) => person !== me)
      .map((person) => ({
        person,
        plainName: model.inviteeNames().get(person) ?? '',
        disabled: false,
      }));
  });
}

export function useFrameSetupSeats(
  model: GameSessionScreenModel
): Accessor<readonly FrameSetupSeat[]> {
  const seat = useFrameSeat(model);
  const choices = useSeatChoices(model);
  const inviterName = usePersonName(() => model.current()?.creator ?? '');
  const setupSeat = (
    game: GameSession,
    side: GameSessionSide,
    openSides: readonly GameSessionSide[]
  ): FrameSetupSeat => {
    const holder = game[side];
    const mine = holder.person === model.myId();
    return {
      ...seat(game, side),
      reserved: frameReservedSeats(game),
      host: holder.kind === 'person' && holder.person === game.creator,
      visiting: model.mySide() === side && !model.canConfigure(),
      own: model.mySide() === side,
      ready:
        holder.kind === 'bot' ||
        holder.kind === 'local' ||
        game.ready.includes(side),
      invitation:
        holder.kind === 'invitation'
          ? {
              mine,
              inviter: game.creator,
              inviterName: inviterName(),
              canAnswer: mine && model.canJoin(),
              canRevoke: model.canInvite(),
            }
          : null,
      canSit: openSides.includes(side),
      canLeave: holder.kind === 'person' && mine && model.canJoin(),
      choices: choices(game, side),
    };
  };
  return createMemo(() => {
    const game = model.current();
    if (game === null) return [];
    const openSides = model.canJoin() ? frameOpenSides(game, model.myId()) : [];
    return game.sides.map((side) => setupSeat(game, side, openSides));
  });
}
