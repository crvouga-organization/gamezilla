import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { BrowseGames } from '@product/quick-play-client/browse-games';
import type { QuickPlayGame } from '@product/quick-play-client/quick-play-games';
import type { JSX } from '@solidjs/web';
import { useQuickPlay } from './use-quick-play';

export default function LobbyGames(props: {
  readonly games: readonly QuickPlayGame[];
}): JSX.Element {
  const router = useRouter();
  const { play } = useQuickPlay();
  return (
    <BrowseGames
      games={props.games}
      onPlay={play}
      onDaily={() => router.push('/daily')}
    />
  );
}
