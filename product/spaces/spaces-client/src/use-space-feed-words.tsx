import { plural } from '@lingui/core/macro';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  type SpaceFeedItem,
  spaceFeedPeople,
} from '@product/spaces-shared/space-feed';
import type { SpaceEvent } from '@product/ui-records-client/history';
import type { Accessor } from 'solid-js';
import { useGamesRegistry } from './games-registry-context';
import { useSpaceNames } from './use-space-people';

export type SpaceFeedLine = {
  readonly text: string;
  readonly event: SpaceEvent;
};
function line(text: string, event: SpaceEvent): SpaceFeedLine {
  return { text, event };
}

type Who = (id: string | null) => string;
type Words = (item: SpaceFeedItem) => SpaceFeedLine | null;

function usePeopleWords(who: Who): Words {
  const { t } = useLingui();
  return ({ event }) => {
    switch (event.kind) {
      case 'joined': {
        const name = who(event.personId);
        return line(t`${name} joined`, 'arrived');
      }
      case 'left': {
        const name = who(event.personId);
        return line(t`${name} left`, 'left');
      }
      case 'removed': {
        const name = who(event.personId);
        const by = who(event.byId);
        return line(t`${by} removed ${name}`, 'removed');
      }
      case 'away': {
        const name = who(event.personId);
        return line(t`${name} stepped away`, 'away');
      }
      case 'back': {
        const name = who(event.personId);
        return line(t`${name} is back`, 'back');
      }
      default:
        return null;
    }
  };
}

function useSpaceChangeWords(
  who: Who,
  gameName: (id: string) => string
): Words {
  const { t } = useLingui();
  return ({ event, actorId }) => {
    const by = who(actorId);
    switch (event.kind) {
      case 'renamed': {
        const title = event.title;
        return line(t`${by} renamed the space to ${title}`, 'renamed');
      }
      case 'ended':
        return line(t`The space stopped`, 'stopped');
      case 'game-chosen': {
        if (event.game === null)
          return line(t`${by} cleared the game`, 'cleared');
        const game = gameName(event.game);
        return line(t`${by} chose ${game}`, 'chose');
      }
      default:
        return null;
    }
  };
}

type Invitation = Extract<
  SpaceFeedItem['event'],
  { kind: 'game-invited' | 'game-invitation-declined' }
>;

function useInvitationWords(who: Who): (event: Invitation) => SpaceFeedLine {
  const { t } = useLingui();
  return (event) => {
    const name = who(event.personId);
    if (event.kind === 'game-invitation-declined')
      return line(t`${name} declined the invitation`, 'declined-invitation');
    const by = who(event.byId);
    return line(t`${by} invited ${name} to the game`, 'invited');
  };
}

type Readiness = Extract<SpaceFeedItem['event'], { kind: 'game-ready' }>;

function useReadinessWords(who: Who): (event: Readiness) => SpaceFeedLine {
  const { t } = useLingui();
  return (event) => {
    const name = who(event.personId);
    return event.ready
      ? line(t`${name} is ready`, 'ready')
      : line(t`${name} is not ready`, 'unready');
  };
}

function useGameSetupWords(who: Who): Words {
  const { t } = useLingui();
  const invitation = useInvitationWords(who);
  const readiness = useReadinessWords(who);
  return ({ event }) => {
    switch (event.kind) {
      case 'game-created': {
        const name = who(event.personId);
        return line(
          event.bot
            ? t`${name} set up a game against a bot`
            : t`${name} set up a game`,
          event.bot ? 'bot-game' : 'created'
        );
      }
      case 'game-invited':
      case 'game-invitation-declined':
        return invitation(event);
      case 'game-seated': {
        const name = who(event.personId);
        return line(t`${name} took a seat`, 'seated');
      }
      case 'game-ready':
        return readiness(event);
      case 'game-started':
        return line(t`The game started`, 'started');
      default:
        return null;
    }
  };
}

type GameEnded = Extract<SpaceFeedItem['event'], { kind: 'game-ended' }>;

const EARLY_REASONS: readonly string[] = ['participant withdrew', 'timeout'];

function useGameEndedWords(who: Who): (event: GameEnded) => SpaceFeedLine {
  const { t } = useLingui();
  const early = (event: GameEnded): string => {
    if (event.endedBy === undefined)
      return t`The game ended early. Nobody won.`;
    const name = who(event.endedBy.personId);
    switch (event.endedBy.how) {
      case 'resigned':
        return t`${name} resigned. Nobody won the game.`;
      case 'timeout':
        return t`${name} ran out of time. Nobody won the game.`;
      case 'left':
        return t`${name} left the game. Nobody won.`;
      case 'removed':
        return t`${name} was removed from the game. Nobody won.`;
    }
  };
  return (event) => {
    if (event.draw && EARLY_REASONS.includes(event.reason))
      return line(early(event), 'finished');
    const winner = event.winnerIds[0];
    if (event.draw) return line(t`The game ended in a draw`, 'draw');
    if (winner === undefined || event.winnerIds.length > 1)
      return line(t`The game ended`, 'finished');
    const name = who(winner);
    return line(t`${name} won the game`, 'won');
  };
}

function useGameOfferWords(who: Who): Words {
  const { t } = useLingui();
  return ({ event }) => {
    switch (event.kind) {
      case 'game-draw-offered': {
        const name = who(event.personId);
        return line(t`${name} offered a draw`, 'offered-draw');
      }
      case 'game-rematch-offered': {
        const name = who(event.personId);
        return line(t`${name} offered a rematch`, 'offered-rematch');
      }
      case 'game-rematch-declined': {
        const name = who(event.personId);
        return line(t`${name} declined the rematch`, 'declined-rematch');
      }
      default:
        return null;
    }
  };
}

function useGamePlayWords(who: Who): Words {
  const { t } = useLingui();
  const ended = useGameEndedWords(who);
  const mover = (person: string | null, local = false) => {
    if (person !== null) return who(person);
    return local ? t`A local player` : t`A bot`;
  };
  return ({ event }) => {
    switch (event.kind) {
      case 'game-move': {
        const name = mover(event.personId, event.local);
        const move = event.move;
        return line(t`${name} played ${move}`, 'moved');
      }
      case 'game-takeback':
        return line(
          plural(event.moves, {
            one: 'The last move was taken back',
            other: 'The last # moves were taken back',
          }),
          'takeback'
        );
      case 'game-ended':
        return ended(event);
      case 'game-cancelled':
        return line(t`The game was cancelled`, 'cancelled');
      default:
        return null;
    }
  };
}

export function useSpaceFeedWordsFor(
  who: Who,
  gameName: (id: string) => string
): (item: SpaceFeedItem) => SpaceFeedLine {
  const { t } = useLingui();
  const tellings = [
    usePeopleWords(who),
    useSpaceChangeWords(who, gameName),
    useGameSetupWords(who),
    useGamePlayWords(who),
    useGameOfferWords(who),
  ];
  return (item) => {
    for (const telling of tellings) {
      const told = telling(item);
      if (told !== null) return told;
    }
    return line(t`Something happened`, 'unknown');
  };
}

export function useSpaceFeedWords(
  items: Accessor<readonly SpaceFeedItem[]>
): (item: SpaceFeedItem) => SpaceFeedLine {
  const { t } = useLingui();
  const myId = useMyId();
  const games = useGamesRegistry();
  const names = useSpaceNames(() =>
    items().flatMap((item) => spaceFeedPeople(item))
  );
  const who = (id: string | null): string => {
    if (id === null) return t`Someone`;
    if (id === myId()) return t`You`;
    return names().get(id) ?? t`Someone`;
  };
  const gameName = (id: string): string =>
    games.find((game) => game.id === id)?.title ?? id;
  return useSpaceFeedWordsFor(who, gameName);
}
