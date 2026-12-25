import { Trans } from '@platform/lingui-solid-client/macro';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { createMemo, dynamicComponent, Show } from 'solid-js';
import { useContentGame } from './game-context';

export function ContentPreview(props: { definition: string }): JSX.Element {
  const game = useContentGame();
  const Player = dynamicComponent(() => game.client.Player);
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
