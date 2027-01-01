import { BrowseGames } from '@product/quick-play-client/browse-games';
import type { QuickPlayGame } from '@product/quick-play-client/quick-play-games';
import type { JSX } from '@solidjs/web';
import { useQuickPlay } from './use-quick-play';

export default function LobbyGames(props: {
  readonly games: readonly QuickPlayGame[];
}): JSX.Element {
  const { play, find, cancel } = useQuickPlay();
  return (
    <BrowseGames
      games={props.games}
      onPlay={play}
      onFind={find}
      onChangeFilter={cancel}
    />
  );
}
