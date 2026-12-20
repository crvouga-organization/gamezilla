import { useMyId } from '@libs/auth-client-ts/use-current-user';
import {
  type SpaceFeedItem,
  spaceFeedPeople,
} from '@libs/spaces-shared-ts/space-feed';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { SpaceEvent } from '@pkgs/ui-records-client-ts/history';
import { type Accessor, createMemo } from 'solid-js';
import { useGamesRegistry } from './games-registry-context';
import { useSpacePeople } from './use-space-people';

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

function useGameSetupWords(who: Who): Words {
  const { t } = useLingui();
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
      case 'game-invited': {
        const name = who(event.personId);
        const by = who(event.byId);
        return line(t`${by} invited ${name} to the game`, 'invited');
      }
      case 'game-seated': {
        const name = who(event.personId);
        return line(t`${name} took a seat`, 'seated');
      }
      case 'game-ready': {
        const name = who(event.personId);
        return line(
          event.ready ? t`${name} is ready` : t`${name} is not ready`,
          event.ready ? 'ready' : 'unready'
        );
      }
      case 'game-started':
        return line(t`The game started`, 'started');
      default:
        return null;
    }
  };
}

function useGamePlayWords(who: Who): Words {
  const { t } = useLingui();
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
      case 'game-draw-offered': {
        const name = who(event.personId);
        return line(t`${name} offered a draw`, 'offered-draw');
      }
      case 'game-ended': {
        const winner = event.winnerIds[0];
        if (event.draw) return line(t`The game ended in a draw`, 'draw');
        if (winner === undefined || event.winnerIds.length > 1)
          return line(t`The game ended`, 'finished');
        const name = who(winner);
        return line(t`${name} won the game`, 'won');
      }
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
  const ids = createMemo(() => [
    ...new Set(items().flatMap((item) => spaceFeedPeople(item))),
  ]);
  const people = useSpacePeople(ids);
  const names = createMemo(
    () => new Map(people().map((person) => [person.id, person.name]))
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
