import { canGenerate } from '@libs/numberlink-shared-ts/numberlink-generate';
import type {
  NumberlinkDefinition,
  WrapMode,
} from '@libs/numberlink-shared-ts/numberlink-types';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Details } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import {
  Choice,
  Selection,
} from '@pkgs/ui-semantic-client-ts/semantic-selection';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

type Cells = 'square' | 'hex';
type Edges = 'none' | WrapMode;
type BoardOptionsProps = {
  board: NumberlinkDefinition;
  disabled: boolean;
  chooseCells: (value: Cells) => void;
  chooseEdges: (value: Edges) => void;
  generate: () => void;
  clear: () => void;
};

function CellChoice(props: {
  board: NumberlinkDefinition;
  disabled: boolean;
  change: (value: Cells) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Choice
      purpose="preference"
      accessibleName={t`Cell shape`}
      options={[
        { key: 'square' as const, label: t`Squares` },
        { key: 'hex' as const, label: t`Hexagons` },
      ]}
      value={props.board.hex ? 'hex' : 'square'}
      disabled={props.disabled}
      change={props.change}
    />
  );
}

function EdgeChoice(props: {
  board: NumberlinkDefinition;
  disabled: boolean;
  change: (value: Edges) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Selection
      purpose="answer"
      label={t`Wrap edges`}
      options={[
        { value: 'none' as const, label: t`None` },
        { value: 'x' as const, label: t`Left and right` },
        { value: 'y' as const, label: t`Top and bottom` },
        { value: 'xy' as const, label: t`All edges (torus)` },
      ]}
      value={props.board.wrap ?? 'none'}
      disabled={props.disabled}
      change={props.change}
    />
  );
}

/**
 * What an author sets once or rarely: the grid's shape, its wrapping edges,
 * a generated starting puzzle and clearing the board. Kept apart from the
 * tools used on every tap.
 */
export function NumberlinkBoardOptions(props: BoardOptionsProps): JSX.Element {
  const { t } = useLingui();
  const shape = () => (props.board.hex ? t`Hexagons` : t`Squares`);
  return (
    <Details
      purpose="configuration"
      title={t`Board options · ${shape()}`}
      toggleTestId="numberlink-options-toggle"
      dataSet={{ testid: 'numberlink-options' }}
    >
      <Section purpose="form">
        <CellChoice
          board={props.board}
          disabled={props.disabled}
          change={props.chooseCells}
        />
        <EdgeChoice
          board={props.board}
          disabled={props.disabled}
          change={props.chooseEdges}
        />
        <Show when={canGenerate(props.board)}>
          <Action
            purpose="alternative"
            label={t`Generate random puzzle`}
            disabled={props.disabled}
            run={props.generate}
          />
        </Show>
        <Action
          scope="turn"
          purpose="alternative"
          task="clear"
          label={t`Clear endpoints`}
          disabled={props.disabled || props.board.pairs.length === 0}
          run={props.clear}
        />
      </Section>
    </Details>
  );
}
