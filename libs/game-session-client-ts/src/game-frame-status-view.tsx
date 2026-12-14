import { t } from '@lingui/core/macro';
import { Audience } from '@pkgs/game-ui-client-ts/game-activity';
import { TurnUpdate } from '@pkgs/game-ui-client-ts/game-command';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Alert, Alerts } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch, untrack } from 'solid-js';
import { FramePersonName } from './game-frame-people';
import type {
  FrameConnection,
  FramePeople,
  FramePhase,
  FramePlay,
  FrameSetup,
  FrameStatus,
} from './game-frame-view-types';

export function captionLine(status: FrameStatus): string {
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
  const standing = untrack(() => props.connection !== 'online');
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
    <Show when={props.connection !== 'online'}>
      <Alert
        severity="warning"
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
          You're offline. Moves wait for the connection; anything else you
          choose now is sent when it returns.
        </Trans>
      }
    >
      <Match when={props.afterGame === true}>
        <Trans>
          You're offline. Rematch or New game is sent when the connection
          returns.
        </Trans>
      </Match>
      <Match when={props.beforeGame === true}>
        <Trans>
          You're offline. A game you start now begins when the connection
          returns.
        </Trans>
      </Match>
      <Match when={props.connection === 'waiting'}>
        <Trans>Your move will be played when the connection returns.</Trans>
      </Match>
      <Match when={props.connection === 'offline-local'}>
        <Trans>You're offline. Your local game can continue.</Trans>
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
}): JSX.Element {
  return (
    <TurnUpdate
      event="offer"
      answerRequired={props.play.canAnswerDraw}
      testId="game-session-draw-offer"
      title={<FrameDrawOfferWords play={props.play} people={props.people} />}
    />
  );
}

function FrameDrawOfferWords(props: {
  readonly play: FramePlay;
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  return (
    <>
      <Show
        when={props.play.canAnswerDraw}
        fallback={<Trans>A draw is offered. Waiting for an answer.</Trans>}
      >
        <Show
          when={props.play.drawOfferer}
          fallback={<Trans>You were offered a draw.</Trans>}
        >
          {(offerer) => (
            <>
              <FramePersonName
                person={offerer().person}
                plainName={offerer().plainName}
                people={props.people}
              />{' '}
              <Trans>offered you a draw.</Trans>
            </>
          )}
        </Show>
      </Show>
    </>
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
      <Switch
        fallback={<Trans>You're offline. Moves need a connection.</Trans>}
      >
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
    <Narrative purpose="turn" update="event" testId="game-session-away">
      <FramePersonName
        person={props.away.person}
        plainName={props.away.plainName}
        people={props.people}
      />{' '}
      <Switch
        fallback={<Trans>is away. Their turn waits until they return.</Trans>}
      >
        <Match when={props.canClaimWin}>
          <Trans>is away. You may claim the win.</Trans>
        </Match>
        <Match when={props.away.twoSided}>
          <Trans>is away. After a minute you may claim the win.</Trans>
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
    props.play.away !== null
  );
}

/** The calm bar under a game under way that the person watches, not plays. */
export function FrameWatchingView(props: {
  readonly phase: FramePhase;
  /** The viewer's own seat; `null` while watching. */
  readonly viewerSide: string | null;
}): JSX.Element {
  return (
    <Show when={props.phase === 'active' && props.viewerSide === null}>
      <Audience subject="match" />
    </Show>
  );
}
