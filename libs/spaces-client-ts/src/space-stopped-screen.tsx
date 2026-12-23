import type { SpaceFeedItem } from '@libs/spaces-shared-ts/space-feed';
import { useReturn } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { JSX } from '@solidjs/web';
import { untrack } from 'solid-js';
import { useGamesRegistry } from './games-registry-context';
import { SpaceStoppedScreenView } from './space-stopped-screen-view';
import { useSpaceDisplayTitle } from './use-space-display-title';
import { useSpaceFeed } from './use-space-feed';
import { useSpaceFeedWords } from './use-space-feed-words';
import { useSpaceHostMembershipDisplay } from './use-space-host-membership-display';
import { useSpacePerson } from './use-space-people';
import { useStoredSpaceLog } from './use-stored-space-log';

export type SpaceStoppedScreenProps = {
  spaceId: string;
};

export function lastChosenGame(items: readonly SpaceFeedItem[]): string | null {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const event = items[index]?.event;
    if (event?.kind === 'game-chosen') return event.game;
  }
  return null;
}

/**
 * Terminal screen after a space stops: wires `SpaceStoppedScreenView` with
 * what this device kept of the space — the game it was on and its activity.
 */
export function SpaceStoppedScreen(
  props: SpaceStoppedScreenProps
): JSX.Element {
  const leave = useReturn('/');
  const title = useSpaceDisplayTitle(() => props.spaceId);
  const host = useSpaceHostMembershipDisplay(() => props.spaceId);
  const hostPerson = useSpacePerson(() => {
    const id = host()?.profileId;
    return id !== undefined && id.length > 0 ? id : null;
  });
  const items = useSpaceFeed(useStoredSpaceLog(untrack(() => props.spaceId)));
  const describe = useSpaceFeedWords(items);
  const games = useGamesRegistry();
  const lastGame = (): string | null => {
    const id = lastChosenGame(items());
    if (id === null) return null;
    return games.find((game) => game.id === id)?.title ?? id;
  };
  return (
    <SpaceStoppedScreenView
      title={title()}
      hostName={hostPerson()?.name ?? ''}
      lastGame={lastGame()}
      items={items()}
      describe={describe}
      onBackToSpaces={leave}
    />
  );
}
