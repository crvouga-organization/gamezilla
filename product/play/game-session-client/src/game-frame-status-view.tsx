import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Alert, Alerts } from '@platform/ui-semantic-client/semantic-state';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { TurnUpdate } from '@product/game-ui-client/game-command';
import {
  type Absence,
  AbsenceNews,
  AbsenceWait,
} from '@product/game-ui-client/return-to-game';

import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch, untrack } from 'solid-js';
import { FramePersonName } from './game-frame-people';
import type {
  FrameConnection,
  FramePeople,
  FramePlay,
  FrameSetup,
  FrameStatus,
} from './game-frame-view-types';

function captionLine(status: FrameStatus): string {
  return status.sending ? t`Sending choice…` : status.description;
}

export function setupTimeControl(
  setup: FrameSetup,
  status: FrameStatus | null
) {
  return setup.options?.clock == null
    ? { minutes: status?.minutes ?? 0, increment: status?.increment ?? 0 }
    : ('configurable' as const);
}

function statusTitle(lineup: string, said: string): JSX.Element {
  return (
    <>
      <Supplement purpose="description">{lineup} </Supplement>
      {said}
    </>
  );
}

/** The current state, including the lineup for a listener who cannot see the seats. */
export function FrameStatusView(props: {
  readonly status: FrameStatus | null;
  readonly context?: 'play' | 'overview' | 'real-time' | 'already-reported';
}): JSX.Element {
  const lineup = createMemo(() => props.status?.lineup ?? '');
  const said = createMemo(() =>
    props.status === null ? '' : captionLine(props.status)
  );
  return (
    <Show
      when={props.status}
      fallback={
        <Supplement purpose="announcement" testId="game-session-status">
          <Trans>No Game Session.</Trans>
        </Supplement>
      }
    >
      {(status) => (
        <TurnUpdate
          event="session"
          actor={status().actor}
          ready={status().ready}
          pending={status().sending}
          hasDescription={status().description.trim() !== ''}
          routine={status().plainTurn}
          context={props.context ?? 'overview'}
          testId="game-session-status"
          wording={`${lineup()} ${said()}`}
          title={statusTitle(lineup(), said())}
        />
      )}
    </Show>
  );
}

/** Offline: whether the game can go on here, waits, or needs the connection. */
export function FrameConnectionView(props: {
  readonly connection: FrameConnection;
  /** Before any game: the notice speaks of starting one, not of moves. */
  readonly beforeGame?: boolean | undefined;
  /**
   * On a page of choices: offline as it is drawn, a phone holds room above
   * its head so the lasting notice covers no choice. A connection lost
   * later floats over the page, which stays where it is.
   */
  readonly page?: boolean | undefined;
}): JSX.Element {
  const standing = untrack(
    () => props.connection === 'needed' || props.connection === 'waiting'
  );
  return (
    <Alerts
      scope={props.page && standing ? 'initial-blocker' : 'session'}
      lifetime="condition"
    >
      <FrameConnectionNotice
        connection={props.connection}
        beforeGame={props.beforeGame}
      />
    </Alerts>
  );
}

/** The offline notice itself, for a surface that places its own alerts. */
export function FrameConnectionNotice(props: {
  readonly connection: FrameConnection;
  readonly beforeGame?: boolean | undefined;
  /** After the game: what the next game's choices wait for. */
  readonly afterGame?: boolean | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.connection === 'needed' || props.connection === 'waiting'}
    >
      <Alert
        cause="offline"
        dataSet={{ testid: 'game-session-connection-needed' }}
      >
        <Phrase purpose="citation" update="event">
          <FrameConnectionWords
            connection={props.connection}
            beforeGame={props.beforeGame}
            afterGame={props.afterGame}
          />
        </Phrase>
      </Alert>
    </Show>
  );
}

function FrameConnectionWords(props: {
  readonly connection: FrameConnection;
  readonly beforeGame?: boolean | undefined;
  readonly afterGame?: boolean | undefined;
}): JSX.Element {
  return (
    <Switch
      fallback={
        <Trans>
          Moves in this game need a connection. Other choices will be sent when
          it returns.
        </Trans>
      }
    >
      <Match when={props.afterGame === true}>
        <Trans>
          Rematch and new game requests will be sent when connected.
        </Trans>
      </Match>
      <Match when={props.beforeGame === true}>
        <Trans>This game needs a connection to start.</Trans>
      </Match>
      <Match when={props.connection === 'waiting'}>
        <Trans>Your move will be played when the connection returns.</Trans>
      </Match>
    </Switch>
  );
}

/** A refused choice, in words; nothing for none. */
export function FrameErrorView(props: {
  readonly text: string;
  /** What happened, as the alert's title; a refused choice by default. */
  readonly title?: string | undefined;
  /**
   * One line on the board itself, where a refused move was made: the
   * reason only, in the error's tone, never a floating card over the board.
   */
  readonly line?: boolean | undefined;
}): JSX.Element {
  return (
    <Show when={props.text !== ''}>
      <Show
        when={props.line !== true}
        fallback={
          <Narrative
            purpose="annotation"
            meaning="failure"
            update="urgent"
            testId="game-session-error"
          >
            {props.text}
          </Narrative>
        }
      >
        <Alert severity="error" dataSet={{ testid: 'game-session-error' }}>
          {props.title ?? t`That didn't go through`}. {props.text}
        </Alert>
      </Show>
    </Show>
  );
}

/**
 * A draw offered, said on the command bar's status line beside the answer
 * it waits for (Accept, Decline): a decision stays in view until it is
 * made, never only in an alert that can be closed.
 */
export function FrameDrawOfferLine(props: {
  readonly play: FramePlay;
  readonly people?: FramePeople | undefined;
  readonly turns?: boolean;
}): JSX.Element {
  return (
    <TurnUpdate
      event="offer"
      answerRequired={props.play.canAnswerDraw}
      testId="game-session-draw-offer"
      title={
        <>
          <FrameDrawOfferWords play={props.play} people={props.people} />
          <Show when={props.play.drawVotes}>
            {(votes) => (
              <>
                {' '}
                <Trans>
                  {votes().agreed}/{votes().total} agreed.
                </Trans>
              </>
            )}
          </Show>
          <Show when={props.turns}>
            {' '}
            <Trans>A move cancels the offer.</Trans>
          </Show>
        </>
      }
    />
  );
}

function FrameDrawOfferWords(props: {
  readonly play: FramePlay;
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.play.drawOfferer}
      fallback={
        <Show
          when={props.play.canAnswerDraw}
          fallback={<Trans>You offered a draw.</Trans>}
        >
          <Trans>You were offered a draw.</Trans>
        </Show>
      }
    >
      {(offerer) => (
        <>
          <FramePersonName
            person={offerer().person}
            plainName={offerer().plainName}
            people={props.people}
          />{' '}
          <Show
            when={props.play.canAnswerDraw}
            fallback={<Trans>offered a draw.</Trans>}
          >
            <Trans>offered you a draw.</Trans>
          </Show>
        </>
      )}
    </Show>
  );
}

/**
 * What holds a game up, said on the command bar's status line, where it
 * stays in view until it ends and never covers the board or a seat: the
 * engine stopped, no connection, an opponent away. Nothing while none does.
 */
export function FrameStageConditionLine(props: {
  readonly stopped: boolean;
  readonly connection: FrameConnection;
  readonly play: FramePlay;
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.stopped}>
        <Narrative purpose="turn" meaning="failure" update="event">
          <Trans>Game stopped. Reopen it to play on from here.</Trans>
        </Narrative>
      </Match>
      <Match
        when={props.connection === 'waiting' || props.connection === 'needed'}
      >
        <FrameConnectionHoldLine connection={props.connection} />
      </Match>
      <Match when={props.play.away}>
        {(away) => (
          <FrameAwayLine
            away={away()}
            canClaimWin={props.play.canClaimWin}
            people={props.people}
          />
        )}
      </Match>
    </Switch>
  );
}

function FrameConnectionHoldLine(props: {
  readonly connection: FrameConnection;
}): JSX.Element {
  return (
    <Narrative
      purpose="turn"
      meaning="warning"
      update="event"
      testId="game-session-connection-needed"
    >
      <Switch fallback={<Trans>Moves in this game need a connection.</Trans>}>
        <Match when={props.connection === 'waiting'}>
          <Trans>Your move will be played when the connection returns.</Trans>
        </Match>
      </Switch>
    </Narrative>
  );
}

function FrameAwayLine(props: {
  readonly away: NonNullable<FramePlay['away']>;
  readonly canClaimWin: boolean;
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.away.claimAt}
      keyed
      fallback={
        <FrameAwayWords
          away={props.away}
          canClaimWin={props.canClaimWin}
          people={props.people}
        />
      }
    >
      {(claimAt) => (
        <FrameClaimWait
          name={props.away.plainName}
          claimAt={claimAt}
          due={props.canClaimWin}
        />
      )}
    </Show>
  );
}

function FrameClaimWait(props: {
  readonly name: string;
  readonly claimAt: number;
  readonly due: boolean;
}): JSX.Element {
  const absence = createMemo(
    (): Absence => ({ who: 'opponent', brings: 'win', name: props.name })
  );
  return (
    <TurnUpdate
      event="condition"
      testId="game-session-away"
      wording={`${props.name}:${props.due}`}
      title={<AbsenceNews absence={absence()} due={props.due} />}
      deadline={<AbsenceWait absence={absence()} deadline={props.claimAt} />}
    />
  );
}

function FrameAwayWords(props: {
  readonly away: NonNullable<FramePlay['away']>;
  readonly canClaimWin: boolean;
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  return (
    <Narrative purpose="turn" update="event" testId="game-session-away">
      <FramePersonName
        person={props.away.person}
        plainName={props.away.plainName}
        people={props.people}
      />{' '}
      <Switch fallback={<Trans>is away.</Trans>}>
        <Match when={props.canClaimWin}>
          <Trans>is away. You may claim the win.</Trans>
        </Match>
      </Switch>
    </Narrative>
  );
}

export function frameStageHeldUp(props: {
  readonly stopped: boolean;
  readonly connection: FrameConnection;
  readonly play: FramePlay;
}): boolean {
  return (
    props.stopped ||
    props.connection === 'needed' ||
    props.connection === 'waiting' ||
    (props.play.away !== null &&
      !props.play.canAnswerDraw &&
      props.play.undo?.action !== 'answer')
  );
}
