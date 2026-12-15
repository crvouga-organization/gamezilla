import { t } from '@lingui/core/macro';
import {
  GameActivity,
  GameInformation,
  PlaySession,
} from '@pkgs/game-ui-client-ts/game-activity';
import {
  MoveRecord,
  type RecordedMove,
  TurnUpdate,
} from '@pkgs/game-ui-client-ts/game-command';
import { ReviewMoves } from '@pkgs/game-ui-client-ts/game-subject';
import { Plural, Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Field } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Region, Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Selection } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show, untrack } from 'solid-js';
import { CompanionReviewCommands } from './companion-review-commands';
import { CompanionReviewPanel, notableGrade } from './companion-review-view';
import { FrameNoticesView } from './game-frame-shell';
import { FrameStage } from './game-frame-stage';
import { FrameErrorView, FrameStatusView } from './game-frame-status-view';
import type { FrameRecord } from './game-frame-view-types';
import type {
  FramePlaceProps,
  FramePlayProps,
} from './game-session-screen-view';
import { ReplayPrompt } from './session-companion';

export type FrameReviewHandlers = {
  readonly onSeek: (ply: number) => void;
  readonly onReturnLive: () => void;
  readonly onSelectRecord: (selection: string) => void;
  readonly onOpenHistory: () => void;
};

type Props = FramePlaceProps;

type RecordProps = Props & { readonly record: FrameRecord };

const LISTED_MOVES = 40;

function firstListed(record: FrameRecord): number {
  return Math.max(0, record.moves.length - LISTED_MOVES);
}

export function recordReviewing(record: FrameRecord | null): boolean {
  return (
    record !== null &&
    (record.selection !== 'live' || record.displayedPly < record.moves.length)
  );
}

export function recordPlayed(record: FrameRecord | null): boolean {
  return record !== null && record.turns && record.moves.length > 0;
}

function EarlierMoves(props: { readonly count: number }): JSX.Element {
  return (
    <Show when={props.count > 0}>
      <Narrative
        purpose="metadata"
        dataSet={{ testid: 'game-session-earlier-moves' }}
      >
        <Plural
          value={props.count}
          one="# earlier move"
          other="# earlier moves"
        />
      </Narrative>
    </Show>
  );
}

function moveName(
  ply: number,
  label: string,
  record: FrameRecord,
  side: string | undefined
): string {
  const word = record.moveHeading ?? '';
  const move = word === '' ? label : `${word.toLowerCase()} ${label}`;
  return side === undefined
    ? t`Move ${ply} · ${move}`
    : t`Move ${ply} · ${move}, ${side}`;
}

function RecordMoves(
  props: Pick<RecordProps, 'phase' | 'companionReview' | 'record'> & {
    readonly onSelect: (ply: number) => void;
  }
): JSX.Element {
  const first = createMemo(() => firstListed(props.record));
  const moves = createMemo((): readonly RecordedMove[] =>
    props.record.moves.slice(first()).map((label, index) => {
      const ply = first() + index + 1;
      const mover = props.record.movers[ply - 1];
      return {
        ply,
        label,
        participant: mover?.participant,
        grade: notableGrade(props.companionReview?.verdicts[ply - 1]),
        accessibleName: moveName(ply, label, props.record, mover?.sideLabel),
        testId: `game-session-review-move-${ply}`,
      };
    })
  );
  return (
    <MoveRecord
      source="session"
      current={props.record.displayedPly}
      moves={moves()}
      onSelect={props.onSelect}
      earlier={<EarlierMoves count={first()} />}
      heading={props.record.moveHeading || undefined}
      ended={props.phase === 'completed' || props.phase === 'cancelled'}
    />
  );
}

function RecordOutline(props: { readonly record: FrameRecord }): JSX.Element {
  return (
    <Region
      purpose="moves"
      name={t`Moves`}
      dataSet={{
        testid: 'game-session-record-outline',
      }}
    >
      <Section purpose="navigation">
        <For each={props.record.outline ?? []}>
          {(step) => (
            <Section purpose="accessory">
              <Section purpose="heading">
                <Narrative purpose="metadata">{step.label}</Narrative>
                <Narrative purpose={step.current ? 'label' : 'body'}>
                  {step.detail}
                </Narrative>
              </Section>
              <Show when={step.current}>
                <Status
                  subject="participant"
                  label={<Trans>Now</Trans>}
                  meaning="current"
                />
              </Show>
            </Section>
          )}
        </For>
      </Section>
    </Region>
  );
}

/** The history strip opens a selected move on the review board. */
export function FrameMovesCard(props: {
  readonly session: FramePlayProps;
}): JSX.Element {
  const review = (ply: number): void => {
    props.session.onSeek(ply);
    props.session.onOpenMoves();
  };
  return (
    <Show
      when={props.session.record?.turns === true ? props.session.record : null}
    >
      {(record) => (
        <GameInformation topic="session-moves">
          <Show
            when={recordPlayed(record())}
            fallback={
              <Show
                when={(record().outline?.length ?? 0) > 0}
                fallback={
                  <Narrative purpose="metadata">
                    <Trans>No moves yet.</Trans>
                  </Narrative>
                }
              >
                <RecordOutline record={record()} />
              </Show>
            }
          >
            <RecordMoves
              phase={props.session.phase}
              companionReview={props.session.companionReview}
              record={record()}
              onSelect={review}
            />
          </Show>
        </GameInformation>
      )}
    </Show>
  );
}

function RecordSteps(props: {
  readonly session: Pick<RecordProps, 'record' | 'onSeek' | 'onReturnLive'>;
}): JSX.Element {
  return (
    <ReviewMoves
      source="live"
      ply={props.session.record.displayedPly}
      total={props.session.record.moves.length}
      following={!recordReviewing(props.session.record)}
      onSeek={(ply) => props.session.onSeek(ply)}
      returnLive={() => props.session.onReturnLive()}
    />
  );
}

function ReviewJumpField(props: {
  readonly session: Pick<RecordProps, 'record' | 'onSeek'>;
}): JSX.Element {
  const [jump, setJump] = createSignal(
    untrack(() => String(props.session.record.displayedPly))
  );
  return (
    <Section purpose="editor">
      <Section purpose="field">
        <Field
          meaning="number"
          label={<Trans>Go to move number</Trans>}
          value={jump()}
          onEdit={setJump}
          dataSet={{ testid: 'game-session-review-ply' }}
        />
      </Section>
      <Action
        purpose="alternative"
        label={<Trans>Go</Trans>}
        task="jump"
        run={() => props.session.onSeek(Number(jump()))}
        dataSet={{ testid: 'game-session-review-seek' }}
      />
    </Section>
  );
}

function RecordSelect(props: {
  readonly session: Pick<RecordProps, 'record' | 'onSelectRecord'>;
}): JSX.Element {
  const options = createMemo(() => [
    { value: 'live', label: <Trans>Current game</Trans> },
    ...props.session.record.earlier.map((id, index) => ({
      value: id,
      label: <Trans>Earlier game {index + 1}</Trans>,
    })),
  ]);
  return (
    <Show when={props.session.record.earlier.length > 0}>
      <Selection
        purpose="answer"
        label={<Trans>Game</Trans>}
        options={options()}
        value={props.session.record.selection}
        change={(value) => props.session.onSelectRecord(String(value))}
        dataSet={{ testid: 'game-session-history' }}
      />
    </Show>
  );
}

function turnOf(record: FrameRecord): { readonly side: string } | null {
  const mover = record.movers[record.displayedPly - 1];
  if (record.perTurn <= 1 || mover === undefined) return null;
  return { side: mover.sideLabel };
}

function ReviewingLine(props: { readonly record: FrameRecord }): JSX.Element {
  return (
    <TurnUpdate
      event="review"
      historical={recordReviewing(props.record)}
      mover={props.record.movers[props.record.displayedPly - 1]?.participant}
      testId="game-session-reviewing"
      title={
        <Show
          when={props.record.displayedPly > 0}
          fallback={<Trans>The starting position</Trans>}
        >
          <Show
            when={props.record.selection === 'live'}
            fallback={
              <Trans>
                An earlier game, after move {props.record.displayedPly}
              </Trans>
            }
          >
            <Show
              when={turnOf(props.record)}
              fallback={
                <Trans>
                  After move {props.record.displayedPly} of{' '}
                  {props.record.moves.length}
                </Trans>
              }
            >
              {(turn) => (
                <Trans>
                  Move {props.record.displayedPly} of{' '}
                  {props.record.moves.length}, {turn().side}
                </Trans>
              )}
            </Show>
          </Show>
        </Show>
      }
    />
  );
}

function ReviewLookup(props: { readonly session: RecordProps }): JSX.Element {
  return (
    <>
      {' '}
      <RecordSelect session={props.session} />
      <ReviewJumpField session={props.session} />
      <FrameErrorView text={props.session.record.error} />
    </>
  );
}

function ReviewHistory(props: { readonly session: RecordProps }): JSX.Element {
  return (
    <>
      <Show when={recordPlayed(props.session.record)}>
        <RecordMoves
          record={props.session.record}
          phase={props.session.phase}
          companionReview={props.session.companionReview}
          onSelect={props.session.onSeek}
        />
      </Show>
    </>
  );
}

function gameOver(phase: Props['phase']): boolean {
  return phase === 'completed' || phase === 'cancelled';
}

function ReviewActions(props: { readonly session: RecordProps }): JSX.Element {
  return (
    <>
      <Show
        when={!props.session.directBoard}
        fallback={
          <Narrative purpose="annotation">
            <Trans>Tap either half of the board, or swipe it, to step.</Trans>
          </Narrative>
        }
      >
        <RecordSteps session={props.session} />
      </Show>
      <CompanionReviewCommands
        review={props.session.companionReview}
        ply={props.session.record.displayedPly}
        onSeek={props.session.onSeek}
      />
    </>
  );
}

function MovesCompanion(props: {
  readonly session: Pick<
    RecordProps,
    'phase' | 'companionReview' | 'record' | 'onSeek' | 'boardTip'
  >;
}): JSX.Element {
  return (
    <Show
      when={
        gameOver(props.session.phase) ? props.session.companionReview : null
      }
      fallback={
        <ReplayPrompt
          ply={props.session.record.displayedPly}
          total={props.session.record.moves.length}
          tip={props.session.boardTip}
        />
      }
    >
      {(review) => (
        <CompanionReviewPanel
          review={review()}
          ply={props.session.record.displayedPly}
          onSeek={props.session.onSeek}
          opened={props.session.record.displayedPly === 0}
        />
      )}
    </Show>
  );
}

/**
 * The moves, over the Play screen: the board at one position of the
 * record, the four steps under it, and every move beside it. It never
 * plays: closing it returns the board to the game as it stands.
 */
export function FrameMovesPlace(
  props: { readonly session: RecordProps } & { readonly onClose: () => void }
): JSX.Element {
  return (
    <GameActivity activity="record">
      <PlaySession
        task="review"
        phase={props.session.phase}
        lookup={<ReviewLookup session={props.session} />}
        notices={
          <FrameNoticesView
            connection={props.session.connection}
            error={props.session.error}
          />
        }
        status={<ReviewingLine record={props.session.record} />}
        turnExplained={
          gameOver(props.session.phase) && props.session.companionReview != null
        }
        companion={
          <Show
            when={
              props.session.mode === 'vs-bot' || gameOver(props.session.phase)
            }
          >
            <MovesCompanion session={props.session} />
          </Show>
        }
        next={
          <ReturnFromReview
            phase={props.session.phase}
            onClose={props.onClose}
          />
        }
        commands={<ReviewActions session={props.session} />}
        history={<ReviewHistory session={props.session} />}
      >
        <>
          <FrameStage session={props.session} view="moves" />
          <FrameStatusView
            status={props.session.status}
            context="already-reported"
          />
        </>
      </PlaySession>
    </GameActivity>
  );
}

function ReturnFromReview(props: {
  phase: Props['phase'];
  onClose: () => void;
}) {
  return (
    <Action
      scope="choice"
      label={
        <Show
          when={gameOver(props.phase)}
          fallback={<Trans>Back to the game</Trans>}
        >
          <Trans>Back to the result</Trans>
        </Show>
      }
      task="return"
      run={() => props.onClose()}
      dataSet={{ testid: 'game-session-back-to-live' }}
    />
  );
}
