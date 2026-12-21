import { PreparationStep } from '@pkgs/game-ui-client-ts/game-menu-screen';
import { PlayConditions } from '@pkgs/game-ui-client-ts/game-subject';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  MultiplayerLobbyPlace,
  type MultiplayerPlaceFrame,
} from './multiplayer-place-frame';
import {
  MultiplayerSearchOutlook,
  type MultiplayerSearchView,
  type MultiplayerSearchYou,
  MultiplayerStopSearch,
  MultiplayerWaiting,
} from './multiplayer-waiting';

/**
 * A search under way: what will be played (in the search's own one-line
 * card: ranked, rated), then the wait drawn where the board will be
 * (`Searching…`, what is sought, how long) over the person's seat with
 * the clock they chose, what happens when someone is found, and the one
 * command, stopping it, held at the foot of the screen. An opponent found changes the stage, and the game's board
 * takes this place once setup is complete.
 */
export function MultiplayerSearchingView(
  props: MultiplayerPlaceFrame & {
    readonly search: MultiplayerSearchView;
    readonly devicePending?: boolean;
    readonly onStop: () => Promise<void>;
    /** Who is searching, for the seat under the waiting board. */
    readonly you?: MultiplayerSearchYou | undefined;
    /** No connection: the search card says it waits and resumes. */
    readonly offline?: boolean | undefined;
  }
): JSX.Element {
  return (
    <MultiplayerLobbyPlace
      stage={props.stage}
      clock={props.clock}
      target={props.target}
      notices={props.notices}
      dock={
        <Show when={!props.search.watching}>
          <PreparationStep task="stop-search">
            <MultiplayerStopSearch
              disabled={props.offline === true || props.devicePending === true}
              onStop={props.onStop}
            />
          </PreparationStep>
        </Show>
      }
    >
      <PlayConditions
        play="ranked"
        phase="searching"
        timed={props.search.timeControl !== null}
        name={props.search.gameName}
      />
      <MultiplayerWaiting
        search={props.search}
        you={props.search.watching ? undefined : props.you}
        offline={props.offline}
      />
      <Show when={!props.offline && !props.search.watching}>
        <MultiplayerSearchOutlook players={props.search.players} />
      </Show>
    </MultiplayerLobbyPlace>
  );
}
