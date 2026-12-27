import { Trans } from '@platform/lingui-solid-client/macro';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { useMyId } from '@product/auth-client/use-current-user';
import { usePuzzleModeLabel } from '@product/spaces-client/mode-screens';
import {
  DefineBackButton,
  useGameChoicesName,
} from '@product/spaces-client/spaces-nav-context';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { PuzzleChallengeMode } from './puzzle-challenge';
import { PuzzleChallenge } from './puzzle-challenge-view';
import { useIsPuzzleDriver } from './use-puzzle-space-role';

/** Only the puzzle driver plays. Changing accounts starts a fresh run. */
export function PuzzleChallengeScreen(props: {
  readonly mode: PuzzleChallengeMode;
  readonly onExit: () => void;
}): JSX.Element {
  const myId = useMyId();
  const isDriver = useIsPuzzleDriver();
  const choices = useGameChoicesName();
  const label = usePuzzleModeLabel();
  return (
    <>
      <DefineBackButton onPress={props.onExit} label={choices()} />
      <Show
        when={isDriver() && myId()}
        keyed
        fallback={
          <Empty
            scope="page"
            subject="time-control"
            title={label(props.mode)}
            body={<Trans>Waiting for the host</Trans>}
            dataSet={{ testid: 'puzzle-challenge-waiting-for-host' }}
          />
        }
      >
        {(owner) => (
          <PuzzleChallenge
            mode={props.mode}
            owner={owner}
            onExit={props.onExit}
          />
        )}
      </Show>
    </>
  );
}
