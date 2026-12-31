import { t } from '@lingui/core/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { SHARED_GAME_SCREEN } from './shared-game-screens';

/** Game-specific actions beside the shared list of finished games. */
export function GameHistoryHomeScreenView(props: {
  readonly onOpen: ((screen: string) => void) | undefined;
  readonly imports?:
    | { readonly label: string; readonly open: () => void }
    | undefined;
}): JSX.Element {
  return (
    <>
      <Show when={props.onOpen} keyed>
        {(open) => (
          <Action
            scope="item"
            purpose="support"
            label={t`Puzzle stats`}
            run={() => open(SHARED_GAME_SCREEN.puzzleStats)}
            dataSet={{
              testid: Handles.gameChoice(SHARED_GAME_SCREEN.puzzleStats),
            }}
          />
        )}
      </Show>
      <Show when={props.imports} keyed>
        {(imports) => (
          <Action
            scope="item"
            purpose="support"
            label={imports.label}
            run={imports.open}
          />
        )}
      </Show>
    </>
  );
}
