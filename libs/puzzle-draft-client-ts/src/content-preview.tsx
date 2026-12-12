import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Alert } from '@pkgs/ui-root-client-ts/semantic-alert';

import { dynamic, type JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { useContentGame } from './game-context';

export function ContentPreview(props: { definition: string }): JSX.Element {
  const game = useContentGame();
  const Player = dynamic(() => game.client.Player);
  const initial = createMemo(() => {
    const result = game.content.rules.initial(props.definition);
    return result.accepted ? { state: result.state } : null;
  });
  return (
    <Show
      when={game.client.Preview}
      keyed
      fallback={
        <Show
          when={initial()}
          fallback={
            <Alert severity="neutral">
              <Trans>
                Complete the required puzzle details before previewing or
                playtesting.
              </Trans>
            </Alert>
          }
        >
          {(result) => (
            <Player
              definition={props.definition}
              state={result().state}
              disabled
              onAction={() => undefined}
            />
          )}
        </Show>
      }
    >
      {(Preview) => <Preview definition={props.definition} />}
    </Show>
  );
}
