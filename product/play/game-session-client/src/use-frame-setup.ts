import { expiredArenaPairingAt } from '@product/game-session-shared/arena-fixture';
import { declinedGameInvitations } from '@product/game-session-shared/game-session-feed';
import { useSpaceFeed } from '@product/spaces-client/use-space-feed';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import {
  useGamePresentation,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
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
    if (frame.options.length === 0 && !clock) return null;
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
              blocked: false,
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
  const endsAt = useSpaceRoomSelector((state) =>
    expiredArenaPairingAt(state, current())
  );
  const expired = useArenaExpired(endsAt);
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

function useDeclinedInvitations(
  model: GameSessionScreenModel,
  role: ReturnType<typeof useFrameViewer>['role']
): Accessor<FrameSetup['declined']> {
  const feed = useSpaceFeed();
  return createMemo(() => {
    const game = model.current();
    if (
      role() !== 'host' ||
      game?.status !== 'configuring' ||
      !game.sides.some((side) => game[side].kind === 'open')
    )
      return [];
    const present = model.members();
    return declinedGameInvitations(feed().map((item) => item.event))
      .filter((person) => present.includes(person))
      .map((person) => ({
        person,
        plainName: model.inviteeNames().get(person) ?? '',
      }));
  });
}

export function useFrameSetup(
  model: GameSessionScreenModel
): Accessor<FrameSetup | null> {
  const viewer = useFrameViewer(model);
  const declined = useDeclinedInvitations(model, viewer.role);
  const seats = useFrameSetupSeats(model);
  const expiredSetup = useExpiredArenaSetup(model.current, seats);
  const options = useFrameOptions(model);
  const start = useFrameStart(model, viewer.role);
  function activeSetup(): FrameSetup | null {
    const game = model.current();
    const begin = start();
    if (game === null || begin === null) return null;
    return {
      viewerNotice: frameViewerNotice(
        viewer.role(),
        viewer.openSides().length,
        !!game.tournamentSeats,
        game.sides.filter((side) => game[side].kind === 'invitation').length
      ),
      declined: declined(),
      takeSeat:
        viewer.role() === 'member' ? (viewer.openSides()[0] ?? null) : null,
      seats: seats(),
      options: options(),
      start: begin,
    };
  }
  let previous: FrameSetup | null = null;
  return createMemo(() => {
    if (!model.startingFromEntry()) previous = expiredSetup() ?? activeSetup();
    return previous;
  });
}
