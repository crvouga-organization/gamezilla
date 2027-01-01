import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { GameCompanionTip } from '@platform/turn-game-shared/game-presentation';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Portrait } from '@platform/ui-semantic-client/semantic-identity';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  Status,
  Supplement,
  useEventTime,
} from '@platform/ui-semantic-client/semantic-status';
import { SessionOptions } from '@platform/ui-semantic-client/semantic-surface';
import type { RecordedMove } from '@product/game-ui-client/game-command';
import { Replay, type ReplayPace } from '@product/game-ui-client/game-subject';
import {
  type GameSeatStat,
  type Participant,
  Player,
  Players,
  Side,
} from '@product/game-ui-client/participants';
import type { JSX } from '@solidjs/web';
import {
  createMemo,
  createSignal,
  For,
  Match,
  Show,
  Switch,
  untrack,
} from 'solid-js';
import { CompanionReviewCommands } from './companion-review-commands';
import {
  type CompanionReview,
  CompanionReviewPanel,
  notableGrade,
  reviewMoments,
} from './companion-review-view';
import { FramePersonAvatar } from './game-frame-people';
import { OwnSeatMark } from './game-frame-seat-tags';
import type { FramePeople } from './game-frame-view-types';
import {
  type GameHistoryOutcome,
  type GameHistoryPlayer,
  HistoryPlayers,
} from './game-history-screen-view';
import { moveName, recordedMoveLabel } from './recorded-move-label';
import {
  clockText,
  LongestTurns,
  type MoveTime,
  ReplayTime,
} from './replay-time';
import { ReplayPrompt } from './session-companion';

export type GameReplayPlayer = GameHistoryPlayer & {
  readonly sideLabel: string;
  readonly participant?: Participant | undefined;
  readonly remainingMs?: number | undefined;
  readonly winner: boolean;
  readonly you: boolean;
};

export type GameReplayMove = {
  readonly time?: MoveTime | undefined;
  readonly label: string;
  readonly sideLabel?: string | undefined;
  readonly participant?: Participant | undefined;
};

type ReplayBookmark = {
  readonly active: boolean;
  readonly ready: boolean;
  readonly failed: boolean;
  readonly loadFailed?: boolean | undefined;
  readonly retry?: (() => void) | undefined;
  readonly toggle: () => void;
};

export type GameReplayScreenViewProps = {
  readonly pace?: ReplayPace | undefined;
  readonly bookmark?: ReplayBookmark | undefined;
  readonly download?: () => JSX.Element;
  readonly profiles?: JSX.Element;
  readonly onExplore?: (() => void) | undefined;
  readonly notation?: string | null | undefined;
  readonly copyNotation?: ((text: string) => Promise<void>) | undefined;
  readonly seatStat?:
    | ((position: string, side: Participant['side']) => GameSeatStat | null)
    | undefined;
  readonly boardTip?: GameCompanionTip | null | undefined;
  readonly onStudy?: (() => void) | undefined;
  /** Everyone who played, in seat order. */
  readonly players: readonly GameReplayPlayer[];
  /** The viewer's result; `null` when they did not play. */
  readonly team?: boolean;
  readonly outcome: GameHistoryOutcome | null;
  /** When it ended, as an ISO instant; `null` when unknown. */
  readonly endedAt: string | null;
  /** The position shown: 0 is the start, `moves.length` the end. */
  readonly ply: number;
  readonly moves: readonly GameReplayMove[];
  /** The word that names bare-number moves once (`Column`); `''` for none. */
  readonly moveHeading: string;
  /** The position shown, for automated observers. */
  readonly position: string;
  /** The game's own board, read-only, at `position`. */
  readonly board: JSX.Element;
  /** The companion's review, for a game that has a companion. */
  readonly review?: CompanionReview | null | undefined;
  /** The review opens on the companion's report (the default). */
  readonly reportOpen?: boolean | undefined;
  readonly people?: FramePeople | undefined;
  /** Show the position after `ply` moves. */
  readonly onSeek: (ply: number) => void;
  readonly backLabel?: string | undefined;
  readonly onBack: () => void;
};

function ShownPosition(props: {
  readonly replay: GameReplayScreenViewProps;
}): JSX.Element {
  const last = () => props.replay.moves.length;
  return (
    <Section
      purpose="replaySummary"
      boardState={props.replay.position}
      ply={props.replay.ply}
      testId="game-history-review-move"
    >
      <Narrative purpose="label">
        <Show when={last() > 0} fallback={<Trans>Final position</Trans>}>
          <Show when={props.replay.ply > 0} fallback={<Trans>Start</Trans>}>
            <Trans>
              Move {props.replay.ply} of {last()}
            </Trans>
          </Show>
        </Show>
      </Narrative>
      <Show
        when={last() > 0}
        fallback={
          <Show when={props.replay.outcome}>
            {(outcome) => (
              <Narrative purpose="metadata">
                <ReplayOutcome outcome={outcome()} />
              </Narrative>
            )}
          </Show>
        }
      >
        <Show
          when={props.replay.ply > 0 && props.replay.ply < last()}
          fallback={
            <Narrative purpose="metadata">
              <Show
                when={props.replay.ply > 0}
                fallback={<Trans>No moves yet</Trans>}
              >
                <Show
                  when={props.replay.outcome}
                  fallback={<Trans>Final position</Trans>}
                >
                  {(outcome) => <ReplayOutcome outcome={outcome()} />}
                </Show>
              </Show>
            </Narrative>
          }
        >
          <ShownMove replay={props.replay} />
        </Show>
      </Show>
    </Section>
  );
}

function ShownMove(props: {
  readonly replay: Pick<
    GameReplayScreenViewProps,
    'moves' | 'ply' | 'moveHeading'
  >;
}): JSX.Element {
  const move = () => props.replay.moves[props.replay.ply - 1];
  return (
    <Section purpose="attribute">
      <Show when={move()?.participant}>
        {(look) => <Side player={look()} label={move()?.sideLabel ?? ''} />}
      </Show>
      <Narrative purpose="metadata">
        {recordedMoveLabel(move()?.label ?? '', props.replay.moveHeading)}
      </Narrative>
    </Section>
  );
}

function ReplayOutcome(props: {
  readonly outcome: GameHistoryOutcome;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.outcome === 'won'}>
        <Trans>You won</Trans>
      </Match>
      <Match when={props.outcome === 'lost'}>
        <Trans>You lost</Trans>
      </Match>
      <Match when={props.outcome === 'team'}>
        <Trans>Team result</Trans>
      </Match>
      <Match when={props.outcome === 'draw'}>
        <Trans>A draw</Trans>
      </Match>
      <Match when={props.outcome === 'cancelled'}>
        <Trans>Cancelled</Trans>
      </Match>
    </Switch>
  );
}

function ReplayCompanion(props: {
  readonly openingPly: number;
  readonly onSeek: GameReplayScreenViewProps['onSeek'];
  readonly replay: Pick<
    GameReplayScreenViewProps,
    'review' | 'ply' | 'moves' | 'reportOpen' | 'boardTip'
  >;
}): JSX.Element {
  return (
    <Show
      when={props.replay.review}
      fallback={
        <ReplayPrompt
          ply={props.replay.ply}
          total={props.replay.moves.length}
          tip={props.replay.boardTip}
        />
      }
    >
      {(review) => (
        <CompanionReviewPanel
          review={review()}
          ply={props.replay.ply}
          onSeek={props.onSeek}
          opened={
            props.replay.reportOpen !== false &&
            props.replay.ply === props.openingPly
          }
        />
      )}
    </Show>
  );
}

function ReplayAvatar(props: {
  readonly player: GameReplayPlayer;
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  return (
    <Switch fallback={<Portrait purpose="seat" subject="person" />}>
      <Match when={props.player.bot}>
        <Portrait purpose="seat" subject="bot" />
      </Match>
      <Match when={props.player.person !== ''}>
        <FramePersonAvatar
          person={props.player.person}
          plainName={props.player.plainName}
          purpose="seat"
          people={props.people}
        />
      </Match>
    </Switch>
  );
}

function finalClock(remainingMs: number | undefined): string | undefined {
  if (remainingMs === undefined) return undefined;
  return clockText(remainingMs);
}

type ReplaySeatProps = {
  readonly replay: Pick<
    GameReplayScreenViewProps,
    'ply' | 'moves' | 'players' | 'people'
  >;
  readonly player: GameReplayPlayer;
  readonly score: GameSeatStat | null | undefined;
};
function ReplaySeat(props: ReplaySeatProps): JSX.Element {
  const final = () => props.replay.ply === props.replay.moves.length;
  const won = () =>
    props.player.winner && props.replay.players.some((p) => !p.winner);
  const clock = () => finalClock(props.player.remainingMs);
  return (
    <Player
      scope="history"
      name={props.player.plainName}
      identification={
        <HistoryPlayers
          players={[props.player]}
          played={false}
          people={props.replay.people}
        />
      }
      portrait={
        <ReplayAvatar player={props.player} people={props.replay.people} />
      }
      identity={props.player.participant}
      score={props.score}
      sideName={props.player.sideLabel}
      relationship={
        <Show when={props.player.you}>
          <OwnSeatMark />
        </Show>
      }
      facts={
        <Show when={final() && (clock() || won())}>
          <Section purpose="attribute">
            <Show when={clock()}>
              {(left) => (
                <>
                  <Supplement purpose="description">
                    <Trans>Time left</Trans>{' '}
                  </Supplement>
                  <Phrase
                    purpose="measurement"
                    testId="game-history-review-clock"
                  >
                    {left()}
                  </Phrase>
                </>
              )}
            </Show>
            <Show when={won()}>
              <Status meaning="success" label={<Trans>Winner</Trans>} />
            </Show>
          </Section>
        </Show>
      }
    />
  );
}

function ReplayPlayers(props: {
  readonly replay: GameReplayScreenViewProps;
}): JSX.Element {
  const shown = createMemo(() => [
    ...props.replay.players.filter((player) => player.you),
    ...props.replay.players.filter((player) => !player.you),
  ]);
  const scores = createMemo(() =>
    shown().map(({ participant }) =>
      participant
        ? (props.replay.seatStat?.(props.replay.position, participant.side) ??
          null)
        : null
    )
  );
  return (
    <Show
      when={
        scores().some((score) => score !== null) ||
        shown().length !== 2 ||
        !shown()[0]?.you ||
        !shown()[1]?.bot ||
        shown().some((player) => player.remainingMs !== undefined)
      }
    >
      <Players scope="history">
        <For each={shown()}>
          {(player, index) => (
            <ReplaySeat
              replay={props.replay}
              player={player}
              score={scores()[index()]}
            />
          )}
        </For>
      </Players>
    </Show>
  );
}

function ReplaySubtitle(props: {
  readonly replay: Pick<
    GameReplayScreenViewProps,
    'endedAt' | 'outcome' | 'moves' | 'ply' | 'players'
  >;
}): JSX.Element {
  const watched = () =>
    props.replay.outcome === null &&
    !props.replay.players.some((player) => player.you);
  const result = () =>
    props.replay.ply === props.replay.moves.length
      ? props.replay.outcome
      : null;
  const ago = createMemo(() => {
    const endedAt = props.replay.endedAt;
    return endedAt === null ? undefined : useEventTime(() => endedAt);
  });
  return (
    <>
      {props.replay.moves.length > 0 ? t`Replay` : t`Result`}
      <Show when={watched()}>
        {' · '}
        <Trans>Watched</Trans>
      </Show>
      <Show when={result()}>
        {(outcome) => (
          <>
            {' '}
            · <ReplayOutcome outcome={outcome()} />
          </>
        )}
      </Show>
      <Show when={ago()} keyed>
        {(label) => <> · {label()}</>}
      </Show>
    </>
  );
}

function createRecord(props: GameReplayScreenViewProps) {
  return {
    get length() {
      return props.moves.length;
    },
    at(index: number): RecordedMove | undefined {
      const move = props.moves.at(index);
      if (!move) return undefined;
      const ply = index + 1;
      return {
        ply,
        label: move.label,
        participant: move.participant,
        grade: notableGrade(props.review?.verdicts[index]),
        accessibleName: moveName(
          ply,
          move.label,
          props.moveHeading,
          move.sideLabel
        ),
        testId: `game-history-review-move-${String(ply)}`,
      };
    },
  };
}

/** Review a completed game, seek to a recorded turn, and inspect the companion’s analysis. */
export function GameReplayScreenView(
  props: GameReplayScreenViewProps
): JSX.Element {
  const opponents = createMemo(() =>
    props.outcome === null
      ? props.players
      : props.players.filter((player) => !player.you)
  );
  const moves = createRecord(props);
  const openingPly = untrack(() => props.ply);
  return (
    <Replay
      pace={props.pace}
      board={props.board}
      moves={moves}
      moments={reviewMoments(props.review)}
      moveHeading={props.moveHeading}
      ply={props.ply}
      onSeek={props.onSeek}
      title={
        <HistoryPlayers
          players={opponents()}
          played={props.outcome !== null}
          team={props.team}
          people={props.people}
        />
      }
      description={<ReplaySubtitle replay={props} />}
      actions={<ReplayMenu replay={props} />}
      players={<ReplayPlayers replay={props} />}
      progress={<ShownPosition replay={props} />}
      hasReview={props.review != null}
      guidance={(seek) => (
        <>
          <ReplayTime moves={props.moves} ply={props.ply} />
          <ReplayCompanion
            replay={props}
            openingPly={openingPly}
            onSeek={seek}
          />
        </>
      )}
      analysis={(seek) => (
        <>
          <LongestTurns moves={props.moves} ply={props.ply} seek={seek} />
          <CompanionReviewCommands
            review={props.review}
            ply={props.ply}
            onSeek={seek}
          />
        </>
      )}
    />
  );
}

function ReplayMenu(props: {
  readonly replay: GameReplayScreenViewProps;
}): JSX.Element {
  const hasMoves = () => props.replay.moves.length > 0;
  return (
    <SessionOptions
      compact
      name={hasMoves() ? t`Replay menu` : t`Result menu`}
      resumeLabel={hasMoves() ? t`Back to replay` : t`Back to result`}
      choices={() => (
        <>
          <Show when={props.replay.bookmark}>
            {(bookmark) => <ReplayBookmarkButton bookmark={bookmark()} />}
          </Show>
          <Show when={props.replay.copyNotation && props.replay.notation} keyed>
            {(notation) => (
              <CopyNotation
                notation={notation}
                copy={props.replay.copyNotation}
              />
            )}
          </Show>
          {props.replay.download?.()}
          <Show when={props.replay.onExplore}>
            <Action
              purpose="alternative"
              label={t`Find this position`}
              run={() => props.replay.onExplore?.()}
              dataSet={{ testid: 'game-history-find-position' }}
            />
          </Show>
          <ReplayPracticeButton replay={props.replay} />
          {props.replay.profiles}
          <Action
            purpose="alternative"
            label={props.replay.backLabel ?? t`All games`}
            task="return"
            run={() => props.replay.onBack()}
            dataSet={{ testid: 'game-history-review-back-to-list' }}
          />
        </>
      )}
    />
  );
}

function ReplayBookmarkButton(props: {
  readonly bookmark: ReplayBookmark;
}): JSX.Element {
  return (
    <>
      <Action
        purpose="alternative"
        label={
          props.bookmark.loadFailed
            ? t`Retry loading saved games`
            : props.bookmark.active
              ? t`Remove from saved`
              : t`Save game`
        }
        disabled={
          !props.bookmark.ready ||
          (props.bookmark.loadFailed && !props.bookmark.retry)
        }
        run={() => {
          if (props.bookmark.loadFailed) props.bookmark.retry?.();
          else props.bookmark.toggle();
        }}
        dataSet={{ testid: 'game-history-bookmark' }}
      />
      <Narrative purpose="metadata" update="event">
        <Switch fallback={<Trans>Bookmark this game on this device.</Trans>}>
          <Match when={props.bookmark.loadFailed}>
            <Trans>Couldn’t load saved games on this device.</Trans>
          </Match>
          <Match when={props.bookmark.failed}>
            <Trans>
              Couldn’t update saved games on this device. Try again.
            </Trans>
          </Match>
          <Match when={props.bookmark.active}>
            <Trans>Saved on this device.</Trans>
          </Match>
        </Switch>
      </Narrative>
    </>
  );
}

function ReplayPracticeButton(props: {
  readonly replay: Pick<GameReplayScreenViewProps, 'onStudy' | 'moves'>;
}): JSX.Element {
  return (
    <Show when={props.replay.onStudy && props.replay.moves.length > 0}>
      <Action
        purpose="alternative"
        label={<Trans>Practice</Trans>}
        run={() => props.replay.onStudy?.()}
        dataSet={{ testid: 'game-history-practice' }}
      />
    </Show>
  );
}

function CopyNotation(props: {
  readonly notation: string;
  readonly copy: GameReplayScreenViewProps['copyNotation'];
}): JSX.Element {
  const [state, setState] = createSignal<
    'ready' | 'pending' | 'copied' | 'failed'
  >('ready');
  async function copy() {
    if (!props.copy || state() === 'pending') return;
    setState('pending');
    try {
      await props.copy(props.notation);
      setState('copied');
    } catch {
      setState('failed');
    }
  }
  return (
    <Action
      purpose="alternative"
      disabled={state() === 'pending'}
      label={
        <Switch fallback={<Trans>Copy notation</Trans>}>
          <Match when={state() === 'copied'}>
            <Trans>Notation copied</Trans>
          </Match>
          <Match when={state() === 'failed'}>
            <Trans>Copy failed. Retry</Trans>
          </Match>
        </Switch>
      }
      run={() => void copy()}
      dataSet={{ testid: 'game-history-copy-notation' }}
    />
  );
}
