import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { useSpacePeople } from '@product/spaces-client/use-space-people';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { For, Show } from 'solid-js';
import type { GameReplayPlayer } from './game-replay-screen-view';

type Players = {
  players: readonly GameReplayPlayer[];
  people: ReturnType<ReturnType<typeof useSpacePeople>>;
};

export function ReplayProfiles(props: Players) {
  const allowed = useCan(PERMISSION.friendsUse);
  const router = useRouter();
  return (
    <ReplayProfileLinks
      players={props.players}
      people={props.people}
      allowed={allowed()}
      open={(path) => router.push(path)}
    />
  );
}

export function ReplayProfileLinks(
  props: Players & {
    allowed: boolean;
    open: (path: string) => void;
  }
) {
  const human = (player: GameReplayPlayer) =>
    !player.you &&
    !player.local &&
    !player.bot &&
    !!player.person &&
    !player.person.startsWith('deleted:') &&
    props.people.some(
      (p) => p.id === player.person && !p.bot && p.name.trim().length > 0
    );
  return (
    <Show when={props.allowed}>
      <For each={props.players.filter(human)}>
        {(player) => (
          <Action
            purpose="alternative"
            label={
              <Trans>
                View profile · {player.plainName} ({player.sideLabel})
              </Trans>
            }
            run={() =>
              props.open(`/profile/user/${encodeURIComponent(player.person)}`)
            }
            dataSet={{
              testid: 'game-history-profile-' + player.participant?.side,
            }}
          />
        )}
      </For>
    </Show>
  );
}
