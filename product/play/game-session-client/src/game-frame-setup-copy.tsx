import { plural, t } from '@lingui/core/macro';
import type { FrameStartReason } from './game-frame-start-reason';
import type { FrameViewerRole } from './game-frame-viewer';

export function frameViewerNotice(
  role: FrameViewerRole,
  openSeats: number,
  paired = false,
  invitedSeats = 0
): string | null {
  switch (role) {
    case 'host':
    case 'seated':
      return null;
    case 'member':
      if (paired)
        return t`Your tournament seat is reserved. Take it to join the game.`;
      return t`Sit in an open seat to play, or stay to watch.`;
    case 'watcher':
      if (paired)
        return t`Seats are reserved for the paired players. You can watch.`;
      if (openSeats === 0 && invitedSeats > 0)
        return t`You'll watch unless a seat opens.`;
      return openSeats === 0
        ? t`All seats are taken. You'll watch.`
        : t`You're watching this game.`;
  }
}

export function frameStartLine(reason: FrameStartReason | null): string | null {
  if (reason === null) return null;
  switch (reason.kind) {
    case 'arena-expired':
      return t`The Arena has ended. The host can go back, then archive the tournament.`;
    case 'competitive-variant':
      return t`Choose a competitive scoring mode for this tournament.`;
    case 'missing-host':
      return t`The host needs a seat to play on one device.`;
    case 'reserved-seats':
      return t`Waiting for the assigned players to retake their seats. The host can go back and pair again.`;
    case 'open-seats':
      return plural(reason.count, {
        one: '# seat is still open.',
        other: '# seats are still open.',
      });
    case 'incomplete':
      return plural(reason.count, {
        one: '# closed seat needs a player or a bot.',
        other: '# closed seats need a player or a bot.',
      });
    case 'invitations':
      return plural(reason.count, {
        one: 'Waiting for the invited player to accept.',
        other: 'Waiting for # invited players to accept.',
      });
    case 'unready':
      return plural(reason.count, {
        one: 'Waiting for # person to be ready.',
        other: 'Waiting for # people to be ready.',
      });
  }
}
