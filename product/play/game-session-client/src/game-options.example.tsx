import type { GameOptionGroup } from '@platform/turn-game-shared/game-frame';
import type { GameRules } from '@platform/turn-game-shared/game-rules';
import { Region } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { createSignal, untrack } from 'solid-js';
import { GameFrameOptions } from './game-frame-options';

export function GameOptionsExample(props: {
  readonly options: readonly GameOptionGroup<JSX.Element>[];
  readonly rules: Pick<GameRules, 'configuration' | 'initial'>;
}): JSX.Element {
  const [position, setPosition] = createSignal(
    untrack(() => props.rules.initial())
  );
  return (
    <Region purpose="preparation">
      <GameFrameOptions
        options={props.options}
        position={position()}
        editable
        apply={async (choice) => {
          const next = props.rules.configuration?.apply(
            position(),
            choice,
            'example:1'
          );
          if (!next) throw new Error('The rules refuse this choice');
          setPosition(next);
        }}
      />
    </Region>
  );
}
