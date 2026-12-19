import { TournamentsAttr } from '@libs/game-session-shared-ts/space-tournament';
import { useSpaceRoomSelector } from '@libs/spaces-client-ts/use-space-room-selector';
import {
  useGamePresentation,
  useTurnGames,
} from '@pkgs/turn-game-client-ts/turn-games-context';
import { type Accessor, createMemo } from 'solid-js';
import { frameViewerNotice } from './game-frame-setup-copy';
import { frameStartReason } from './game-frame-start-reason';
import type {
  FrameOptions,
  FrameSetup,
  FrameStart,
} from './game-frame-view-types';
import { useFrameViewer } from './game-frame-viewer';
import { useArenaExpired } from './tournament-arena';
import { useFrameSetupSeats } from './use-frame-seats';
import type { GameSessionScreenModel } from './use-game-session-screen';

function useFrameOptions(
  model: GameSessionScreenModel
): Accessor<FrameOptions | null> {
  const presentation = useGamePresentation();
  const rules = useTurnGames();
  return createMemo(() => {
    const game = model.current();
    if (game === null) return null;
    const frame = presentation(game.fen).frame;
    const players = frame.players;
    const several = players.min < players.max;
    const clock =
      !game.tournamentClock &&
      rules.turnsForPosition(game.fen) !== undefined &&
      model.canConfigure();
    if (frame.options.length === 0 && !several && !clock) return null;
    return {
      players: several
        ? { count: game.sides.length, min: players.min, max: players.max }
        : null,
      groups: frame.options,
      position: game.fen,
      editable: !game.tournamentRules && model.canConfigure(),
      clock: clock
        ? {
            minutes: game.minutes,
            increment: game.increment,
            fixedSeats: game.tournamentPairing !== undefined,
          }
        : null,
    };
  });
}

function useFrameStart(
  model: GameSessionScreenModel,
  role: ReturnType<typeof useFrameViewer>['role']
): Accessor<FrameStart | null> {
  const games = useTurnGames();
  return createMemo(() => {
    const game = model.current();
    if (game === null) return null;
    const side = model.mySide();
    return {
      reason:
        game.tournamentPairing &&
        games.forPosition(game.fen).cooperative?.(game.fen)
          ? { kind: 'competitive-variant' }
          : frameStartReason(game),
      hostStarts: role() === 'seated' && !model.canStart(),
      readiness:
        side !== null && model.canJoin()
          ? {
              ready: game.ready.includes(side),
              blocked:
                model.privateSetup.has() && !model.privateSetup.complete(),
            }
          : null,
      canStart: model.canStart(),
    };
  });
}

export function useExpiredArenaSetup(
  current: GameSessionScreenModel['current'],
  seats: Accessor<FrameSetup['seats']>
): Accessor<FrameSetup | null> {
  const tournaments = useSpaceRoomSelector(TournamentsAttr.from);
  const entry = createMemo(() => {
    const game = current();
    if (game?.status !== 'configuring' || !game.tournamentPairing) return;
    return tournaments().find((event) => event.id === game.tournamentPairing);
  });
  const expired = useArenaExpired(() => entry()?.endsAt);
  return createMemo(() => {
    if (!expired()) return null;
    return {
      viewerNotice: null,
      takeSeat: null,
      seats: seats().map((seat) => ({
        ...seat,
        canSit: false,
        canLeave: false,
        choices: null,
        invitation: null,
      })),
      privateSetup: null,
      options: null,
      start: {
        reason: { kind: 'arena-expired' },
        hostStarts: false,
        readiness: null,
        canStart: false,
      },
    };
  });
}

export function useFrameSetup(
  model: GameSessionScreenModel
): Accessor<FrameSetup | null> {
  const viewer = useFrameViewer(model);
  const seats = useFrameSetupSeats(model);
  const expiredSetup = useExpiredArenaSetup(model.current, seats);
  const options = useFrameOptions(model);
  const start = useFrameStart(model, viewer.role);
  function activeSetup(): FrameSetup | null {
    const game = model.current();
    const begin = start();
    if (game === null || begin === null) return null;
    const side = model.mySide();
    const ready = side !== null && game.ready.includes(side);
    return {
      viewerNotice: frameViewerNotice(
        viewer.role(),
        viewer.openSides().length,
        !!game.tournamentSeats
      ),
      takeSeat:
        viewer.role() === 'member' ? (viewer.openSides()[0] ?? null) : null,
      seats: seats(),
      privateSetup:
        model.privateSetup.has() && side !== null
          ? {
              complete: model.privateSetup.complete(),
              locked: ready || !model.connected(),
            }
          : null,
      options: options(),
      start: begin,
    };
  }
  return createMemo(() =>
    model.startingFromEntry() ? null : (expiredSetup() ?? activeSetup())
  );
}
