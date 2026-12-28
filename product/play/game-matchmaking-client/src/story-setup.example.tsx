import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import {
  createStoryFleet,
  type FleetState,
  StoryFleetBoard,
} from '@product/game-session-client/game-session-setup-board.example';
import { SetupDecision } from '@product/game-ui-client/game-subject';
import { Show } from 'solid-js';
import type { MatchmakingScreenViewProps } from './matchmaking-screen-view';

export type StorySetup = Exclude<FleetState, 'complete'>;

export function storySetup(state: StorySetup, offline: () => boolean) {
  const fleet = createStoryFleet(state, offline);
  const status = () => {
    if (fleet.watching) return 'Watching players set up.';
    if (fleet.ready()) return 'Ready. Waiting for your opponent.';
    return fleet.complete()
      ? 'All five ships placed.'
      : '4 of 5 placed. Place your destroyer.';
  };
  const setup: MatchmakingScreenViewProps['setup'] = {
    watching: fleet.watching,
    get board() {
      return (
        <StoryFleetBoard
          testId={fleet.watching ? 'multiplayer-board' : 'multiplayer-setup'}
          setup={fleet.draft()}
          locked={fleet.locked()}
          onChange={fleet.arrange}
        />
      );
    },
    get actions() {
      return (
        <Show when={fleet.choosing()}>
          <SetupDecision
            task="commit"
            offline={offline()}
            complete={fleet.complete()}
            randomize={fleet.shuffle}
            choose={async () => fleet.confirm()}
          />
        </Show>
      );
    },
    get status() {
      return (
        <Narrative
          purpose="instruction"
          update="event"
          testId="multiplayer-setup-status"
        >
          {status()}
        </Narrative>
      );
    },
  };
  return { setup, ...fleet };
}
