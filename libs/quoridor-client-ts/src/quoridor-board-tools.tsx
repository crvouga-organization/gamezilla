import { t } from '@lingui/core/macro';
import {
  QuoridorInteraction,
  type Square,
  squareDescription,
} from '@pkgs/quoridor-board-client-ts/position';
import type { GameFrameAction } from '@pkgs/turn-game-shared-ts/game-frame';
import type {
  ActionTask,
  Continuation,
} from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Action, Activate } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Selection } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import { type QuoridorTool, quoridorBoundary } from './quoridor-board-cells';

function taskFor(action: GameFrameAction): ActionTask {
  if (action.intent === 'pass') return 'skip';
  if (action.intent === 'take-control') return 'play';
  return action.intent;
}

/** The same tools in every host, directly beside the working board. */
export function QuoridorBoardTools(props: {
  testId: string;
  actions: readonly GameFrameAction[];
  /** Held by whichever tool is pressed, so focus can return to the active tool. */
  continuation?: Continuation | undefined;
  lead?: JSX.Element | undefined;
}): JSX.Element {
  return (
    <QuoridorInteraction task="choices" testId={props.testId + '-tools'}>
      {props.lead}
      <For keyed={false} each={props.actions}>
        {(action) => (
          <Action
            scope={action().intent === 'pass' ? 'choice' : 'item'}
            purpose={action().intent === 'pass' ? 'primary' : 'alternative'}
            label={action().intent === 'move' ? t`Move` : action().label}
            name={action().label}
            task={taskFor(action())}
            disabled={!action().enabled}
            selected={action().selected}
            dataSet={{ testid: `${props.testId}-${action().id}` }}
            continuation={action().selected ? props.continuation : undefined}
            run={action().run}
          />
        )}
      </For>
    </QuoridorInteraction>
  );
}

export function quoridorTargetOptions(
  testId: string,
  tool: QuoridorTool,
  cells: readonly Square[]
) {
  return cells
    .filter((cell) => cell.enabled)
    .map((cell) => ({
      value: cell.id,
      label:
        tool === 'move'
          ? squareDescription(cell)
          : quoridorBoundary(`${cell.id}${tool}`),
      searchText: cell.id,
      dataSet: { testid: `${testId}-precise-${cell.id}` },
    }));
}

/** Full-size coordinate choices supplement the whole board's smaller touch cells. */
export function QuoridorTargetPicker(props: {
  testId: string;
  tool: QuoridorTool;
  cells: readonly Square[];
  selected: string | null;
  onActivate: (cell: string) => void;
  onClose: () => void;
}): JSX.Element {
  return (
    <QuoridorInteraction task="target">
      <Section purpose="field">
        <Selection
          purpose="coordinate"
          accessibleName={
            props.tool === 'move'
              ? t`Move to a coordinate`
              : props.tool === 'h'
                ? t`Wall starts above a square`
                : t`Wall starts to the right of a square`
          }
          placeholder={
            props.tool === 'move'
              ? t`Choose destination`
              : t`Choose wall anchor`
          }
          question={
            props.tool === 'move'
              ? t`Choose destination`
              : t`Choose wall anchor`
          }
          value={props.selected ?? ''}
          lookup={props.tool !== 'move'}
          inputDataSet={{ testid: `${props.testId}-precise-target` }}
          options={quoridorTargetOptions(props.testId, props.tool, props.cells)}
          change={props.onActivate}
        />
      </Section>
      <Activate
        intent="finish-coordinates"
        name={t`Done`}
        run={props.onClose}
      />
    </QuoridorInteraction>
  );
}
