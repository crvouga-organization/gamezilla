import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { SessionOptions } from '@platform/ui-semantic-client/semantic-surface';
import {
  CommandSpace,
  CommandStageHeight,
  useCommandSpace,
} from '@product/game-ui-client/game-action-bar';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show, useContext } from 'solid-js';
import {
  type BarCommandId,
  fitBarCommands,
  rowSlotsAlone,
  rowSlotsBesidePrimary,
} from '../companion-policy';
import type { PuzzleMoveNavProps } from '../review';
import {
  compactPuzzleStepName,
  PUZZLE_NAV_INTENT,
  type PuzzleNavIntent,
} from '../review-policy';

export type Placement = 'bar' | 'menu';

export type RenderCommand = (
  id: BarCommandId,
  placement: Placement,
  done: () => void
) => JSX.Element;

const NOTHING_TO_CLOSE = (): void => undefined;

const SHORT_RAIL_SLOTS = 4;

function useShortRail() {
  const width = useContext(CommandSpace);
  const height = useContext(CommandStageHeight);
  return () => width() >= 550 && height() > 0 && height() < 440;
}

export function useSeparatePuzzleMoves() {
  const space = useCommandSpace();
  const shortRail = useShortRail();
  return () => space.separated() && !shortRail();
}

/**
 * The command row of a puzzle bar. It draws as many commands as fit beside
 * the promoted primary and puts the rest, least used first, behind one
 * labelled "More" menu, so a phone never hides a command behind a sideways
 * scroll.
 */
export function FittedRow(props: {
  ids: readonly BarCommandId[];
  primary: boolean;
  render: RenderCommand;
}): JSX.Element {
  const { t } = useLingui();
  const width = useContext(CommandSpace);
  const shortRail = useShortRail();
  const fit = createMemo(() =>
    fitBarCommands(
      props.ids,
      shortRail()
        ? SHORT_RAIL_SLOTS
        : props.primary
          ? rowSlotsBesidePrimary(width())
          : rowSlotsAlone(width())
    )
  );
  return (
    <>
      <For each={fit().direct}>
        {(id) => props.render(id, 'bar', NOTHING_TO_CLOSE)}
      </For>
      <Show when={fit().more.length > 0}>
        <SessionOptions
          name={t`More`}
          resumeLabel={t`Back to the puzzle`}
          choices={(close) => (
            <For each={fit().more}>
              {(id) => props.render(id, 'menu', close)}
            </For>
          )}
        />
      </Show>
    </>
  );
}

const STEP_INTENTS: readonly PuzzleNavIntent[] =
  Object.values(PUZZLE_NAV_INTENT);

export const STEP_IDS: readonly BarCommandId[] = STEP_INTENTS;

function intentOf(id: BarCommandId): PuzzleNavIntent | undefined {
  return STEP_INTENTS.find((intent) => intent === id);
}

function useStepWords() {
  const { t } = useLingui();
  return (intent: PuzzleNavIntent) =>
    ({
      [PUZZLE_NAV_INTENT.start]: { short: t`Start`, long: t`Jump to start` },
      [PUZZLE_NAV_INTENT.back]: { short: t`Back`, long: t`Previous move` },
      [PUZZLE_NAV_INTENT.forward]: { short: t`Next`, long: t`Next move` },
      [PUZZLE_NAV_INTENT.end]: { short: t`End`, long: t`Jump to end` },
    })[intent];
}

/** One step through the played line: Start, Back, Next or End. */
export function StepCommand(props: {
  id: BarCommandId;
  placement: Placement;
  nav: PuzzleMoveNavProps;
  done: () => void;
}): JSX.Element {
  const words = useStepWords();
  return (
    <Show when={intentOf(props.id)} keyed>
      {(intent) => (
        <Action
          scope="command"
          purpose="alternative"
          label={
            props.placement === 'bar' ? words(intent).short : words(intent).long
          }
          name={
            props.placement === 'bar'
              ? compactPuzzleStepName(
                  intent,
                  words(intent).short,
                  words(intent).long
                )
              : words(intent).long
          }
          task={intent}
          disabled={
            intent === PUZZLE_NAV_INTENT.start ||
            intent === PUZZLE_NAV_INTENT.back
              ? !props.nav.canGoBack
              : !props.nav.canGoForward
          }
          run={() => {
            props.done();
            props.nav.onNavigate(intent);
          }}
          dataSet={{ testid: `puzzle-feed-move-nav-${intent}` }}
        />
      )}
    </Show>
  );
}

/** Back to the move being played, while the board shows an earlier one. */
export function LatestCommand(props: {
  nav: PuzzleMoveNavProps;
  done: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      scope="command"
      purpose="alternative"
      label={<Trans>Latest</Trans>}
      name={t`Back to the latest move`}
      task="latest"
      run={() => {
        props.done();
        props.nav.onNavigate(PUZZLE_NAV_INTENT.end);
      }}
      dataSet={{ testid: 'puzzle-feed-return-live' }}
    />
  );
}

/** Copy a link to this puzzle. */
export function ShareCommand(props: {
  placement: Placement;
  onShare: () => void;
  done: () => void;
}): JSX.Element {
  return (
    <Action
      scope="command"
      purpose="alternative"
      label={
        <Show
          when={props.placement === 'bar'}
          fallback={<Trans>Share puzzle link</Trans>}
        >
          <Trans>Share</Trans>
        </Show>
      }
      task="share"
      run={() => {
        props.done();
        props.onShare();
      }}
      dataSet={{ testid: 'puzzle-feed-share-link' }}
    />
  );
}
