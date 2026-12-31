import type { GameOptionGroup } from '@platform/turn-game-shared/game-frame';
import { GameRule } from '@product/game-ui-client/game-command';

import type { JSX } from '@solidjs/web';
import { For, Match, Switch } from 'solid-js';

export type GameFrameOptionsProps = {
  readonly options: readonly GameOptionGroup<JSX.Element>[];
  readonly position: string;
  readonly editable: boolean;
  /** Applies a configuration choice; rejects when it is refused. */
  readonly apply: (choice: string) => Promise<void>;
};

export function GameFrameOptions(props: GameFrameOptionsProps): JSX.Element {
  return (
    <For each={props.options}>
      {(option) => (
        <Switch>
          <Match when={option.kind === 'choice' ? option : undefined}>
            {(choice) => (
              <GameRule
                kind="choice"
                id={choice().id}
                label={choice().label()}
                value={choice().read(props.position)}
                gamePosition={props.position}
                options={choice().options}
                summary={choice().summary}
                save={
                  props.editable
                    ? (value) => props.apply(choice().encode(value))
                    : undefined
                }
              />
            )}
          </Match>
          <Match when={option.kind === 'count' ? option : undefined}>
            {(count) => (
              <GameRule
                kind="count"
                id={count().id}
                label={count().label()}
                value={count().read(props.position)}
                min={count().min}
                max={count().max}
                save={
                  props.editable
                    ? (value) => props.apply(count().encode(value))
                    : undefined
                }
              />
            )}
          </Match>
        </Switch>
      )}
    </For>
  );
}
