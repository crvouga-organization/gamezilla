import { t } from '@lingui/core/macro';
import type { RecordedMove } from '@pkgs/game-ui-client-ts/game-command';
import { Replay } from '@pkgs/game-ui-client-ts/game-subject';
import {
  type Participant,
  Player,
  Players,
  Side,
} from '@pkgs/game-ui-client-ts/participants';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { GameCompanionTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Portrait } from '@pkgs/ui-semantic-client-ts/semantic-identity';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import {
  Status,
  useEventTime,
} from '@pkgs/ui-semantic-client-ts/semantic-status';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Match, Show, Switch } from 'solid-js';
import { CompanionReviewCommands } from './companion-review-commands';
import {
  type CompanionReview,
  CompanionReviewPanel,
  notableGrade,
} from './companion-review-view';
import { FramePersonAvatar } from './game-frame-people';
import { OwnSeatMark } from './game-frame-seat-tags';
import type { FramePeople } from './game-frame-view-types';
import {
  type GameHistoryOutcome,
  type GameHistoryPlayer,
  HistoryPlayers,
} from './game-history-screen-view';
import { ReplayPrompt } from './session-companion';

export type GameReplayPlayer = GameHistoryPlayer & {
  readonly sideLabel: string;
  readonly participant?: Participant | undefined;
  readonly winner: boolean;
  readonly you: boolean;
};

export type GameReplayMove = {
  readonly label: string;
  readonly sideLabel?: string | undefined;
  readonly participant?: Participant | undefined;
};

export type GameReplayScreenViewProps = {
  readonly scored?: boolean | undefined;
  readonly boardTip?: GameCompanionTip | null | undefined;
  readonly onStudy?: (() => void) | undefined;
  /** Everyone who played, in seat order. */
  readonly players: readonly GameReplayPlayer[];
  /** The viewer's result; `null` when they did not play. */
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
  /** Back to the list of finished games. */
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
        <Show when={last() > 0} fallback={<Trans>No moves were played</Trans>}>
          <Show when={props.replay.ply > 0} fallback={<Trans>Start</Trans>}>
            <Trans>
              Move {props.replay.ply} of {last()}
            </Trans>
          </Show>
        </Show>
      </Narrative>
      <Show when={last() > 0}>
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
        <Show when={props.replay.moveHeading !== ''}>
          {props.replay.moveHeading}{' '}
        </Show>
        {move()?.label}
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
  readonly replay: Pick<
    GameReplayScreenViewProps,
    'review' | 'ply' | 'moves' | 'onSeek' | 'reportOpen' | 'boardTip'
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
          onSeek={props.replay.onSeek}
          opened={props.replay.reportOpen !== false}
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

function ReplaySeat(
  props: {
    readonly replay: Pick<
      GameReplayScreenViewProps,
      'ply' | 'moves' | 'players' | 'people'
    >;
  } & { readonly player: GameReplayPlayer }
): JSX.Element {
  const won = () =>
    props.replay.ply === props.replay.moves.length &&
    props.player.winner &&
    props.replay.players.some((p) => !p.winner);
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
      sideName={props.player.sideLabel}
      relationship={
        <Show when={props.player.you}>
          <OwnSeatMark />
        </Show>
      }
      facts={
        <Show when={won()}>
          <Status meaning="success" label={<Trans>Winner</Trans>} />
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
  return (
    <Show
      when={
        props.replay.scored ||
        shown().length !== 2 ||
        !shown()[0]?.you ||
        !shown()[1]?.bot
      }
    >
      <Players scope="history">
        <For each={shown()}>
          {(player) => <ReplaySeat replay={props.replay} player={player} />}
        </For>
      </Players>
    </Show>
  );
}

function ReplaySubtitle(props: {
  readonly replay: Pick<GameReplayScreenViewProps, 'endedAt' | 'outcome'>;
}): JSX.Element {
  const ago = useEventTime(() => props.replay.endedAt ?? '');
  return (
    <>
      <Show
        when={props.replay.outcome === null}
        fallback={<Trans>Your game</Trans>}
      >
        <Trans>Watched</Trans>
      </Show>
      <Show when={props.replay.endedAt !== null}> · {ago()}</Show>
    </>
  );
}

function createRecord(props: GameReplayScreenViewProps) {
  return createMemo((): readonly RecordedMove[] =>
    props.moves.map((move, index) => {
      const ply = index + 1;
      const word = props.moveHeading.toLowerCase();
      const named = word === '' ? move.label : `${word} ${move.label}`;
      return {
        ply,
        label: move.label,
        participant: move.participant,
        grade: notableGrade(props.review?.verdicts[index]),
        accessibleName:
          move.sideLabel === undefined
            ? t`Move ${ply} · ${named}`
            : t`Move ${ply} · ${named}, ${move.sideLabel}`,
        testId: `game-history-review-move-${String(ply)}`,
      };
    })
  );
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
  return (
    <Replay
      board={props.board}
      moves={moves()}
      moveHeading={props.moveHeading}
      ply={props.ply}
      onSeek={props.onSeek}
      title={
        <HistoryPlayers
          players={opponents()}
          played={props.outcome !== null}
          people={props.people}
        />
      }
      description={<ReplaySubtitle replay={props} />}
      actions={
        <Section purpose="attribute">
          <ReplayPracticeButton replay={props} />
          <Action
            scope="item"
            purpose="alternative"
            label={<Trans>All games</Trans>}
            task="return"
            run={() => props.onBack()}
            dataSet={{ testid: 'game-history-review-back-to-list' }}
          />
        </Section>
      }
      players={<ReplayPlayers replay={props} />}
      progress={<ShownPosition replay={props} />}
      hasReview={props.review != null}
      guidance={<ReplayCompanion replay={props} />}
      analysis={
        <CompanionReviewCommands
          review={props.review}
          ply={props.ply}
          onSeek={props.onSeek}
        />
      }
    />
  );
}

function ReplayPracticeButton(props: {
  readonly replay: Pick<GameReplayScreenViewProps, 'onStudy' | 'moves'>;
}): JSX.Element {
  return (
    <Show when={props.replay.onStudy && props.replay.moves.length > 0}>
      <Action
        scope="item"
        label={<Trans>Practice</Trans>}
        run={() => props.replay.onStudy?.()}
        dataSet={{ testid: 'game-history-practice' }}
      />
    </Show>
  );
}
