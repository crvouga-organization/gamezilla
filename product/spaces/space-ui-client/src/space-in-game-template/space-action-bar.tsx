import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Button } from '@platform/ui-client/button';
import {
  ListIcon,
  Maximize2Icon,
  Minimize2Icon,
  RefreshCwIcon,
} from '@platform/ui-client/icons';
import { OverflowMenuButton } from '@platform/ui-client/overflow-menu-button';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createContext, createSignal, For, Show, useContext } from 'solid-js';
import type { SpaceGameAction } from '../space-types';
import { spaceDataSet } from '../space-types';
import styles from './space-in-game-template.module.css';

const SPACE_ACTION_BAR_MAX = 3;

export function spaceActionBarSplit(actions: readonly SpaceGameAction[]): {
  shown: readonly SpaceGameAction[];
  more: readonly SpaceGameAction[];
} {
  if (actions.length <= SPACE_ACTION_BAR_MAX)
    return { shown: actions, more: [] };
  const keep = SPACE_ACTION_BAR_MAX - 1;
  return { shown: actions.slice(0, keep), more: actions.slice(keep) };
}

function ActionButton(props: { action: SpaceGameAction }): JSX.Element {
  const primary = () => props.action.emphasis === 'primary';
  const destructive = () => props.action.tone === 'destructive';
  return (
    <Button
      title={props.action.label}
      intent={primary() ? 'primary' : destructive() ? 'danger' : 'neutral'}
      variant={primary() ? 'solid' : 'outline'}
      size="lg"
      fullWidth
      disabled={props.action.disabled}
      onClick={() => props.action.onPress()}
      dataSet={spaceDataSet({ action: props.action.id }, props.action.testId)}
    />
  );
}

function MoreButton(props: {
  actions: readonly SpaceGameAction[];
  testId: string | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <OverflowMenuButton
      label={t`More`}
      aria-label={t`More actions`}
      placement="top-end"
      dataSet={spaceDataSet({ action: 'more' }, props.testId)}
      actions={props.actions.map((action) => ({
        id: action.id,
        label: action.label,
        tone: action.tone,
        disabled: action.disabled,
        onClick: action.onPress,
        dataSet: spaceDataSet({ action: action.id }, action.testId),
      }))}
    />
  );
}

export type SpaceActionBarProps = {
  actions: readonly SpaceGameAction[];
  waiting?: string | undefined;
  /** More's `data-testid`, when the actions overflow. */
  moreTestId?: string | undefined;
};

/**
 * `SpaceActionBar` -- the bottom of an in-game stage, by the thumbs: one to
 * three controls for this exact moment (at most one primary, destructive
 * ones in the destructive tone), or one line saying what the viewer is
 * waiting for. Past three actions the third control is More, which opens
 * the rest in an anchored menu. Always present at one height, so the board never
 * resizes.
 */
export function SpaceActionBar(props: SpaceActionBarProps): JSX.Element {
  const { t } = useLingui();
  const split = () => spaceActionBarSplit(props.actions);
  return (
    <div
      class={styles['bar']}
      data-bar=""
      role="group"
      aria-label={t`Game actions`}
      {...dataAttrs({ component: 'SpaceActionBar' })}
    >
      <Show
        when={split().shown.length > 0}
        fallback={
          <p class={`text textCaption ${styles['waiting']}`} role="status">
            {props.waiting ?? t`Waiting for the game`}
          </p>
        }
      >
        <For each={split().shown}>
          {(action) => <ActionButton action={action} />}
        </For>
        <Show when={split().more.length > 0}>
          <MoreButton actions={split().more} testId={props.moreTestId} />
        </Show>
      </Show>
    </div>
  );
}

export function createBoardView() {
  const [flipped, setFlipped] = createSignal(false);
  const [moves, setMoves] = createSignal<{ readonly open: () => void } | null>(
    null
  );
  const reviews = createStageClaims();
  return {
    flipped,
    flip: () => setFlipped((value) => !value),
    moves,
    reviewing: reviews.active,
    review: {
      offer(open: () => void) {
        const offered = { open };
        setMoves(offered);
        return () => {
          setMoves((current) => (current === offered ? null : current));
        };
      },
      begin: reviews.register,
    },
  };
}

export const BoardView = createContext<ReturnType<
  typeof createBoardView
> | null>(null);

export function useBoardView() {
  return useContext(BoardView);
}

export function BoardViewActions(props: {
  readonly canFlip?: boolean | undefined;
  readonly focus?: boolean | undefined;
  readonly moves?: boolean | undefined;
  readonly size?: 'sm' | undefined;
}): JSX.Element {
  const view = useBoardView();
  const [focused, setFocused] = createSignal(false);
  const { t } = useLingui();
  return (
    <Show when={view} keyed>
      {(current) => (
        <>
          <Show when={props.canFlip}>
            <Button
              title={t`Flip board`}
              icon={RefreshCwIcon}
              size={props.size}
              intent="neutral"
              variant={props.size === 'sm' ? 'ghost' : 'outline'}
              aria-pressed={current.flipped()}
              onClick={current.flip}
              dataSet={{ testid: 'space-flip-board', action: 'flip-board' }}
            />
          </Show>
          <Show when={props.focus}>
            <Button
              title={focused() ? t`Show details` : t`Focus board`}
              icon={focused() ? Minimize2Icon : Maximize2Icon}
              size={props.size}
              intent="neutral"
              variant={props.size === 'sm' ? 'ghost' : 'outline'}
              aria-pressed={focused()}
              onClick={() => setFocused((value) => !value)}
              dataSet={{ testid: 'space-focus-board', action: 'focus-board' }}
            />
          </Show>
          <Show when={props.moves && current.moves()}>
            {(moves) => (
              <Button
                title={t`Moves`}
                icon={ListIcon}
                size={props.size}
                intent="neutral"
                variant={props.size === 'sm' ? 'ghost' : 'outline'}
                onClick={() => moves().open()}
                dataSet={{ testid: 'space-board-moves', action: 'board-moves' }}
              />
            )}
          </Show>
        </>
      )}
    </Show>
  );
}

export const LiveBoards = createContext<ReturnType<
  typeof createStageClaims
> | null>(null);

export function createStageClaims() {
  const [count, setCount] = createSignal(0);
  return {
    active: () => count() > 0,
    register() {
      setCount((n) => n + 1);
      return () => {
        setCount((n) => n - 1);
      };
    },
  };
}

export function useLiveBoardControls(active: () => boolean) {
  const boards = useContext(LiveBoards);
  if (boards)
    createSteadyEffect(active, (enabled) =>
      enabled ? boards.register() : undefined
    );
}
