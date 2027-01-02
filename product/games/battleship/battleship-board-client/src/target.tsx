import { t } from '@lingui/core/macro';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import {
  BattleshipConfirmationSlot,
  BattleshipWholeBoard,
} from '@product/game-board-ui-client/battleship-target-layout';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import type { Aids, Vessel, Water } from './waters';
import { Waters } from './waters';

function WholeWaters(props: {
  preferences: Aids;
  label: string;
  testId: string;
  cells: readonly Water[];
  ships?: readonly Vessel[] | undefined;
  activeCell?: string | null | undefined;
  roster?: JSX.Element;
  confirmation?: JSX.Element;
  aim: boolean;
  cancelAim?: (() => void) | undefined;
  onAim: (cell: string) => void;
  onPreview?: ((cell: string | null) => void) | undefined;
  legend?: JSX.Element;
  finished?: boolean | undefined;
  focus?: 'active' | 'resting' | undefined;
}): JSX.Element {
  return (
    <Section purpose="board">
      <BattleshipWholeBoard finished={props.finished} focus={props.focus}>
        <Supplement purpose="description">
          {props.aim ? t`Choose a cell` : t`Shots so far`}
          {props.legend}
        </Supplement>
        <Waters
          activity="target"
          vessels={props.ships}
          activeCell={props.activeCell}
          label={props.label}
          testId={props.testId}
          preferences={props.preferences}
          cells={props.cells}
          cancelAim={props.cancelAim}
          onAim={props.aim ? props.onAim : undefined}
          onPreview={props.aim ? props.onPreview : undefined}
        />
        {props.roster}
        {props.confirmation}
      </BattleshipWholeBoard>
    </Section>
  );
}

type BattleshipTargetGridProps = {
  preferences: Aids;
  label: string;
  testId: string;
  cells: readonly Water[];
  ships?: readonly Vessel[] | undefined;
  activeCell?: string | null | undefined;
  roster?: JSX.Element;
  cancelAim?: (() => void) | undefined;
  onAim: (cell: string) => void;
  onPreview?: ((cell: string | null) => void) | undefined;
  /**
   * The viewer only looks: a watcher, or a player whose turn it is not.
   * A shot being sent is still the viewer's aim, not an inspection.
   * Omitted, it follows the cells: inspecting when none can be aimed at.
   */
  inspect?: boolean;
  /** The key to the marks, read by assistive technology only. */
  legend?: JSX.Element;
  /** The game is over: the board leaves room for the result above it. */
  finished?: boolean | undefined;
  /** Fire and its instruction, under the cells. */
  confirmation?: () => JSX.Element;
  /** Keep the confirmation row's height on whole boards for seated players. */
  reserveConfirmation?: boolean | undefined;
  /** The confirmation says nothing to the eye, so the roster under it shows. */
  quietConfirmation?: boolean | undefined;
  /** During live seated play, marks whether this grid currently holds turn focus. */
  focus?: 'active' | 'resting' | undefined;
};

/**
 * The rival's waters. Every viewport aims directly at the whole 10×10 board
 * with tap-to-aim and a cancellable lock.
 */
export function TargetWaters(props: BattleshipTargetGridProps): JSX.Element {
  const cells = createMemo(() => props.cells);
  const canAim = createMemo(() =>
    props.inspect === undefined
      ? cells().some((cell) => cell.enabled)
      : !props.inspect
  );
  return (
    <Section purpose="board">
      <WholeWaters
        preferences={props.preferences}
        label={props.label}
        testId={props.testId}
        cells={cells()}
        ships={props.ships}
        activeCell={props.activeCell}
        roster={props.roster}
        confirmation={
          <Show
            when={props.reserveConfirmation === true}
            fallback={props.confirmation?.()}
          >
            <BattleshipConfirmationSlot quiet={props.quietConfirmation}>
              {props.confirmation?.()}
            </BattleshipConfirmationSlot>
          </Show>
        }
        aim={canAim()}
        cancelAim={props.cancelAim}
        onAim={props.onAim}
        onPreview={props.onPreview}
        legend={props.legend}
        finished={props.finished}
        focus={props.focus}
      />
    </Section>
  );
}
