import { useCan } from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import type { useSpacePeople } from '@libs/spaces-client-ts/use-space-people';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { For, Show } from 'solid-js';
import type { GameReplayPlayer } from './game-replay-screen-view';

export function ReplayProfiles(props: {
  players: readonly GameReplayPlayer[];
  people: ReturnType<ReturnType<typeof useSpacePeople>>;
}) {
  const allowed = useCan(PERMISSION.friendsUse);
  const router = useRouter();
  const human = (player: GameReplayPlayer) =>
    !player.you &&
    !player.local &&
    !player.bot &&
    !!player.person &&
    !player.person.startsWith('deleted:') &&
    props.people.some((p) => p.id === player.person && !p.bot);
  return (
    <Show when={allowed()}>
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
              router.push(`/profile/user/${encodeURIComponent(player.person)}`)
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
