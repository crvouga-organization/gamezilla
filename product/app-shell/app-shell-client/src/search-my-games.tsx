import { useFriends } from '@product/friends-client/use-friends';
import { historyCatalog } from '@product/game-plugins-client/history-catalog';
import { PersonalGames } from '@product/game-session-client/personal-games';
import { createMemo } from 'solid-js';

export default function SearchMyGames(props: { onBack: () => void }) {
  const { friends } = useFriends();
  const ids = createMemo(
    () => new Set(friends().map((friend) => friend.userId))
  );
  return (
    <PersonalGames
      catalog={historyCatalog}
      friends={ids()}
      onBack={props.onBack}
    />
  );
}
