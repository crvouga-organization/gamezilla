import { t } from '@lingui/core/macro';
import type { CellGridCell } from '@pkgs/game-board-ui-client-ts/cell-grid-board';
import type { GameFrameAction } from '@pkgs/turn-game-shared-ts/game-frame';
import type { IconComponent } from '@pkgs/ui-root-client-ts/create-icon';
import type { FocusTarget } from '@pkgs/ui-root-client-ts/focus';
import {
  ArrowLeftRightIcon,
  ArrowUpDownIcon,
  CheckIcon,
  ChevronsRightIcon,
  CompassIcon,
} from '@pkgs/ui-root-client-ts/icons';
import { Pressable } from '@pkgs/ui-root-client-ts/pressable';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import { Selection } from '@pkgs/ui-root-client-ts/semantic-selection';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import { type QuoridorTool, quoridorBoundary } from './quoridor-board-cells';

const TOOL_ICONS: Readonly<Record<string, IconComponent>> = {
  move: CompassIcon,
  'wall-h': ArrowLeftRightIcon,
  'wall-v': ArrowUpDownIcon,
  skip: ChevronsRightIcon,
};

function toolIconFor(action: GameFrameAction): IconComponent | undefined {
  return action.icon !== undefined ? TOOL_ICONS[action.icon] : undefined;
}

/** The same tools in every host, directly beside the working board. */
export function QuoridorBoardTools(props: {
  testId: string;
  actions: readonly GameFrameAction[];
  /** Held by whichever tool is pressed, so focus can return to the active tool. */
  focusTarget?: FocusTarget | undefined;
  lead?: JSX.Element | undefined;
}): JSX.Element {
  return (
    <StackHorizontal
      gap="xs"
      wrap
      align="center"
      dataSet={{ testid: `${props.testId}-tools`, 'quoridor-tools': 'true' }}
    >
      {props.lead}
      <For keyed={false} each={props.actions}>
        {(action) => (
          <Action
            scope={action().emphasis === 'primary' ? 'choice' : 'item'}
            purpose={
              action().emphasis === 'primary' ? 'primary' : 'alternative'
            }
            label={action().id === 'mode-move' ? t`Move` : action().label}
            name={action().label}
            icon={toolIconFor(action())}
            disabled={!action().enabled}
            selected={action().pressed}
            dataSet={{ testid: `${props.testId}-${action().id}` }}
            focusTarget={action().pressed ? props.focusTarget : undefined}
            run={action().run}
          />
        )}
      </For>
    </StackHorizontal>
  );
}

export function quoridorTargetOptions(
  testId: string,
  tool: QuoridorTool,
  cells: readonly CellGridCell[]
) {
  return cells
    .filter((cell) => cell.enabled)
    .map((cell) => ({
      value: cell.id,
      label:
        tool === 'move' ? cell.label : quoridorBoundary(`${cell.id}${tool}`),
      searchText: cell.id,
      dataSet: { testid: `${testId}-precise-${cell.id}` },
    }));
}

/** Full-size coordinate choices supplement the whole board's smaller touch cells. */
export function QuoridorTargetPicker(props: {
  testId: string;
  tool: QuoridorTool;
  cells: readonly CellGridCell[];
  selected: string | null;
  onActivate: (cell: string) => void;
  onClose: () => void;
}): JSX.Element {
  return (
    <StackHorizontal
      gap="xs"
      align="center"
      dataSet={{ 'quoridor-coordinates': 'true' }}
    >
      <StackVertical grow shrink>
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
      </StackVertical>
      <Pressable
        shape="round"
        padding="md"
        aria-label={t`Done`}
        onPress={props.onClose}
      >
        <CheckIcon size="md" />
      </Pressable>
    </StackHorizontal>
  );
}
