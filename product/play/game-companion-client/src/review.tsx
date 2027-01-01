import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useDocumentShortcuts } from '@platform/ui-client/use-document-shortcuts';
import { Action, Command } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { BoardFit, BoardWait } from '@product/game-ui-client/board-fit';
import { MoveStrip, MoveStripSlot } from '@product/game-ui-client/move-strip';
import { PuzzleScreen } from '@product/game-ui-client/puzzle-screen';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  For,
  Show,
  useContext,
} from 'solid-js';
import { useSeparatePuzzleMoves } from './puzzle-tasks/fitted-row';
import {
  compactPuzzleStepName,
  PUZZLE_NAV_INTENT,
  type PuzzleNavIntent,
  puzzleNavIntentFromKey,
  puzzleSwipeHandlers,
} from './review-policy';

export type PuzzleMoveNavProps = {
  canGoBack: boolean;
  canGoForward: boolean;
  onNavigate: (intent: PuzzleNavIntent) => void;
};

type NavSlot = {
  readonly intent: PuzzleNavIntent;
  readonly label: string;
  readonly short: string;
  readonly disabled: boolean;
};

function useReviewActions(props: () => PuzzleMoveNavProps) {
  const { t } = useLingui();
  return (): readonly NavSlot[] => [
    {
      intent: PUZZLE_NAV_INTENT.start,
      label: t`Jump to start`,
      short: t`Start`,
      disabled: !props().canGoBack,
    },
    {
      intent: PUZZLE_NAV_INTENT.back,
      label: t`Previous move`,
      short: t`Back`,
      disabled: !props().canGoBack,
    },
    {
      intent: PUZZLE_NAV_INTENT.forward,
      label: t`Next move`,
      short: t`Next`,
      disabled: !props().canGoForward,
    },
    {
      intent: PUZZLE_NAV_INTENT.end,
      label: t`Jump to end`,
      short: t`End`,
      disabled: !props().canGoForward,
    },
  ];
}

function NavButton(props: {
  slot: NavSlot;
  reviewing: boolean;
  onNavigate: (intent: PuzzleNavIntent) => void;
}): JSX.Element {
  return (
    <Command
      intent="history"
      label={props.slot.label}
      disabled={props.slot.disabled}
      dataSet={{ testid: `puzzle-feed-move-nav-${props.slot.intent}` }}
      run={() => props.onNavigate(props.slot.intent)}
      reviewing={props.reviewing}
      movement={props.slot.intent}
    />
  );
}

function PuzzleMoveNav(props: {
  side: 'leading' | 'trailing';
  nav: PuzzleMoveNavProps;
}): JSX.Element {
  const actions = useReviewActions(() => props.nav);
  const slots = (): readonly NavSlot[] => {
    const leading = props.side === 'leading';
    return actions().filter((slot) => {
      const isLeading =
        slot.intent === PUZZLE_NAV_INTENT.start ||
        slot.intent === PUZZLE_NAV_INTENT.back;
      return isLeading === leading;
    });
  };
  return (
    <Section purpose="attribute">
      <For each={slots()}>
        {(slot) => (
          <NavButton
            slot={slot}
            reviewing={props.nav.canGoForward}
            onNavigate={props.nav.onNavigate}
          />
        )}
      </For>
    </Section>
  );
}

function ReviewDecisions(props: { nav: PuzzleMoveNavProps }): JSX.Element {
  const actions = useReviewActions(() => props.nav);
  return (
    <For each={actions()}>
      {(slot) => (
        <Action
          scope="command"
          purpose="alternative"
          label={slot.short}
          name={compactPuzzleStepName(slot.intent, slot.short, slot.label)}
          task={slot.intent}
          disabled={slot.disabled}
          run={() => props.nav.onNavigate(slot.intent)}
          dataSet={{ testid: `puzzle-feed-move-nav-${slot.intent}` }}
        />
      )}
    </For>
  );
}

type LineProps = {
  readonly length: number;
  readonly awaiting: boolean;
  readonly children: JSX.Element;
} & (
  | { activity: 'solve'; nav?: never }
  | { activity: 'review'; nav: PuzzleMoveNavProps }
);

const HasStudyControls = createContext<Accessor<boolean>>(() => false);

function ReviewedMoves(props: LineProps & { showNavigation: boolean }) {
  const swipe = createMemo(() =>
    props.nav ? puzzleSwipeHandlers(props.nav.onNavigate) : undefined
  );
  const recorded = () => props.length > 0;
  return (
    <Section purpose="history" testId="puzzle-feed-moves">
      <Show when={props.showNavigation}>
        <Section purpose="accessory">
          <Narrative purpose="navigation" testId="puzzle-feed-moves-label">
            <Trans>Moves</Trans>
          </Narrative>
          <Show when={recorded() && props.nav}>
            {(navigation) => (
              <Section purpose="attribute">
                <PuzzleMoveNav side="leading" nav={navigation()} />
                <PuzzleMoveNav side="trailing" nav={navigation()} />
              </Section>
            )}
          </Show>
        </Section>
      </Show>
      <MoveStrip
        testId="puzzle-feed-move-history"
        overflow="wrap"
        pointer={recorded() ? swipe() : undefined}
      >
        {props.children}
      </MoveStrip>
    </Section>
  );
}

/** Follow the recorded puzzle line and request moves by their position in it. */
export function PuzzleLine(props: LineProps): JSX.Element {
  const { t } = useLingui();
  const studyControls = useContext(HasStudyControls);
  const separateMoves = useSeparatePuzzleMoves();
  const moves = () => (
    <Show when={props.length > 0}>
      {props.children}
      <Show when={props.awaiting && props.length} keyed>
        {(_ply) => (
          <MoveStripSlot label={t`Your move`} testId="puzzle-feed-move-slot" />
        )}
      </Show>
    </Show>
  );
  return (
    <Show
      when={props.activity === 'solve' || (studyControls() && !separateMoves())}
      fallback={
        <ReviewedMoves {...props} showNavigation={!studyControls()}>
          {moves()}
        </ReviewedMoves>
      }
    >
      <Section purpose="record" testId="puzzle-feed-moves">
        <Section purpose="workspace">
          <MoveStrip testId="puzzle-feed-move-history" overflow="scroll">
            {moves()}
          </MoveStrip>
        </Section>
      </Section>
    </Show>
  );
}

/** Enable position navigation when the study is ready and supports browsing. */
export function StudyPosition(props: {
  readonly companion?: JSX.Element;
  readonly supportsMoveBrowsing: boolean;
  readonly ready: boolean;
  readonly scope: 'statistics' | 'review';
  readonly actions?: JSX.Element;
  readonly navigation: PuzzleMoveNavProps;
  readonly moves: JSX.Element;
  readonly children: JSX.Element;
  readonly testId: string;
}): JSX.Element {
  useDocumentShortcuts({
    enabled: () => props.ready,
    onKeyDown: (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return undefined;
      const intent = puzzleNavIntentFromKey(event.key);
      if (intent === null) return undefined;
      props.navigation.onNavigate(intent);
      return true;
    },
  });
  const swipe = createMemo(() =>
    puzzleSwipeHandlers(props.navigation.onNavigate)
  );
  return (
    <GameReviewStage
      companion={props.companion}
      nested={props.scope === 'statistics'}
      actions={props.actions}
      steps={<ReviewDecisions nav={props.navigation} />}
      testId={props.testId}
      pointer={props.supportsMoveBrowsing ? undefined : swipe()}
      footer={
        <HasStudyControls value={() => props.scope === 'review'}>
          {props.moves}
        </HasStudyControls>
      }
    >
      {() => props.children}
    </GameReviewStage>
  );
}

import { puzzlePlan } from './companion-policy';

type AttemptProps = {
  readonly route: string;
  readonly supportsMoveBrowsing: boolean;
  readonly task: 'attempt' | 'correction' | 'result';
  readonly title: JSX.Element;
  /** What the attempt made of the solver's standing, on the title's line. */
  readonly standing?: JSX.Element;
  readonly context: JSX.Element;
  readonly status?: JSX.Element;
  readonly legend?: JSX.Element;
  readonly actions?: JSX.Element;
  readonly record?: JSX.Element;
  readonly board?: ((available: Accessor<boolean>) => JSX.Element) | undefined;
  readonly testId: string;
};
/** Derive puzzle feedback and available actions from the state of an attempt. */
export function Attempt(props: AttemptProps): JSX.Element {
  const plan = createMemo(() => puzzlePlan(props));
  return (
    <PuzzleScreen
      screenId={props.route}
      boardSizing={plan().measure}
      title={props.title}
      facts={props.standing}
      dataSet={{ testid: 'puzzle-play-layout' }}
      header={props.context}
      info={props.status ?? true}
      legend={props.legend}
      actions={props.actions}
      timeline={props.record}
    >
      <Show
        when={plan().measure === 'width'}
        fallback={
          <BoardFit testId={props.testId}>
            {(size) => props.board?.(() => size() > 0)}
          </BoardFit>
        }
      >
        <Section
          purpose="playArea"
          testId={props.testId}
          reviewing={plan().reveal}
          board={props.board}
        />
      </Show>
    </PuzzleScreen>
  );
}

/** Reveal a recorded puzzle position when the position is known. */
export function AttemptPosition(props: {
  known: boolean;
  children: JSX.Element;
}): JSX.Element {
  return (
    <Show when={props.known} fallback={<BoardWait />}>
      {props.children}
    </Show>
  );
}

import { Sparkline } from '@platform/ui-client/sparkline';
import { Heading } from '@platform/ui-semantic-client/semantic-content';
import {
  GameReviewScreen,
  GameReviewStage,
} from '@product/game-ui-client/game-review-screen';
import { GameScreen } from '@product/game-ui-client/game-screen';
import { Match, Switch } from 'solid-js';

function signed(change: number): string {
  return change > 0 ? `+${change}` : String(change);
}

function Extremes(props: { readonly series: readonly number[] }): JSX.Element {
  return (
    <Section purpose="range">
      <Narrative purpose="range">
        <Trans>Lowest {Math.min(...props.series)}</Trans>
      </Narrative>
      <Narrative purpose="range">
        <Trans>Highest {Math.max(...props.series)}</Trans>
      </Narrative>
    </Section>
  );
}

/** Show the current rating alongside the supplied chronological rating history. */
export function RatingHistory(props: {
  values: readonly number[];
  rating: string;
  ratingTestId?: string | undefined;
  chartTestId?: string | undefined;
  label?: JSX.Element;
  showChange?: boolean;
}): JSX.Element {
  const series = () => props.values;
  const drawn = createMemo(() => (series().length > 1 ? series() : undefined));
  const change = (): number => (series().at(-1) ?? 0) - (series()[0] ?? 0);
  return (
    <Section purpose="report">
      <Section purpose="comparison">
        <Section purpose="sequence">
          <Narrative purpose="annotation">
            {props.label ?? <Trans>Puzzle rating</Trans>}
          </Narrative>
          <Heading purpose="rating" testId={props.ratingTestId}>
            {props.rating}
          </Heading>
        </Section>
        <Show when={props.showChange !== false && drawn()}>
          <Narrative purpose="result" movement={{ delta: change() }}>
            {signed(change())}
          </Narrative>
        </Show>
      </Section>
      <Show when={drawn()}>
        {(values) => (
          <>
            <Sparkline
              values={values()}
              size="lg"
              filled
              testId={props.chartTestId}
            />
            <Extremes series={values()} />
          </>
        )}
      </Show>
    </Section>
  );
}

function ReviewTitle(props: {
  outcome: 'solved' | 'failed' | 'abandoned' | null | undefined;
}): JSX.Element {
  return (
    <Switch fallback={<Trans>Puzzle Review</Trans>}>
      <Match when={props.outcome === 'solved'}>
        <Trans>Solved</Trans>
      </Match>
      <Match when={props.outcome === 'failed'}>
        <Trans>Failed</Trans>
      </Match>
      <Match when={props.outcome === 'abandoned'}>
        <Trans>Abandoned</Trans>
      </Match>
    </Switch>
  );
}

const HELD_LINE = '\u00a0';

function ReviewSubtitle(props: { rating: number }): JSX.Element {
  return (
    <Show when={props.rating > 0} fallback={HELD_LINE}>
      <Trans>Puzzle rated {props.rating}</Trans>
    </Show>
  );
}

/** Summarize performance or review an individual attempt and its outcome. */
export function AttemptHistory(props: {
  scope: 'statistics' | 'review';
  available: boolean;
  rating: number;
  outcome: 'solved' | 'failed' | 'abandoned' | null | undefined;
  children: JSX.Element;
}) {
  return (
    <Show
      when={props.scope === 'review' && props.available}
      fallback={
        <GameReviewScreen
          screenId="puzzle-review"
          nested={props.scope === 'statistics'}
          title={<ReviewTitle outcome={props.outcome} />}
          subtitle={<ReviewSubtitle rating={props.rating} />}
        >
          {props.children}
        </GameReviewScreen>
      }
    >
      <GameScreen
        screenId="puzzle-review"
        title={<ReviewTitle outcome={props.outcome} />}
        facts={<ReviewSubtitle rating={props.rating} />}
      >
        {props.children}
      </GameScreen>
    </Show>
  );
}
