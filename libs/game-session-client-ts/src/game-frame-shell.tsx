import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import { Preparation } from '@pkgs/game-ui-client-ts/game-menu-screen';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Alerts } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Change } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, Show } from 'solid-js';
import {
  FrameConnectionView,
  FrameErrorView,
  FrameStatusView,
} from './game-frame-status-view';
import type { GameSessionScreenViewProps } from './game-session-screen-view';

type Choose = (input: GameSessionInput) => Promise<void>;

export type FrameConfirmOperation = 'cancel' | 'resign';

export type FrameConfirm = {
  readonly asked: Accessor<AskedConfirm | null>;
  readonly ask: (
    operation: FrameConfirmOperation,
    submitBack?: () => Promise<void>
  ) => void;
  readonly close: () => void;
};

export function createFrameConfirm(): FrameConfirm {
  const [asked, setAsked] = createSignal<AskedConfirm | null>(null);
  let presses = 0;
  return {
    asked,
    ask: (operation, submitBack) => {
      presses += 1;
      setAsked({ operation, session: presses, submitBack });
    },
    close: () => setAsked(null),
  };
}

type AskedConfirm = {
  readonly operation: FrameConfirmOperation;
  readonly session: number;
  readonly submitBack?: (() => Promise<void>) | undefined;
};

function ConfirmTitle(props: {
  readonly operation: FrameConfirmOperation;
}): JSX.Element {
  return (
    <Show
      when={props.operation === 'cancel'}
      fallback={<Trans>Resign game</Trans>}
    >
      <Trans>Cancel game</Trans>
    </Show>
  );
}

function ResignMessage(props: {
  readonly drawnByResigning: boolean | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.drawnByResigning === true}
      fallback={
        <Trans>
          You lose this game. Its moves stay in the space's history.
        </Trans>
      }
    >
      <Trans>The round will end in a draw for all players.</Trans>
    </Show>
  );
}

function CancelMessage(props: {
  readonly beforeGame: boolean | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.beforeGame === true}
      fallback={<Trans>The game ends for everyone, with no result.</Trans>}
    >
      <Trans>Nobody has played yet. The game is called off for everyone.</Trans>
    </Show>
  );
}

function ConfirmModal(props: {
  readonly confirm: FrameConfirm;
  readonly asked: AskedConfirm;
  readonly onChoose: Choose;
  readonly beforeGame: boolean | undefined;
  readonly drawnByResigning: boolean | undefined;
}): JSX.Element {
  const cancelling = (): boolean => props.asked.operation === 'cancel';
  return (
    <Change
      consequence="destructive"
      visible
      onClose={() => props.confirm.close()}
      title={<ConfirmTitle operation={props.asked.operation} />}
      message={
        <Show
          when={cancelling()}
          fallback={<ResignMessage drawnByResigning={props.drawnByResigning} />}
        >
          <CancelMessage beforeGame={props.beforeGame} />
        </Show>
      }
      cancelLabel={
        <Show when={cancelling()} fallback={<Trans>Keep playing</Trans>}>
          <Trans>Keep the game</Trans>
        </Show>
      }
      operation={
        props.asked.submitBack ??
        (() => props.onChoose({ operation: props.asked.operation }))
      }
      submitLabel={<ConfirmTitle operation={props.asked.operation} />}
      successTitle={<Trans>Game finished</Trans>}
      submitDataSet={{
        testid:
          props.asked.submitBack === undefined
            ? `game-session-${props.asked.operation}-confirm`
            : 'game-back-confirm',
      }}
      cancelDataSet={
        props.asked.submitBack === undefined
          ? undefined
          : { testid: 'game-back-stay' }
      }
      dismissDataSet={{
        testid: `game-session-${props.asked.operation}-done`,
      }}
    />
  );
}

/** Resigning or cancelling, confirmed: over whichever place is shown. */
export function FrameConfirmDialog(props: {
  readonly confirm: FrameConfirm;
  readonly onChoose: Choose;
  /** Still set up, nobody has played: cancelling says so, not "no result". */
  readonly beforeGame?: boolean | undefined;
  /** More than two sides: a resignation ends the game as a draw, with no loser. */
  readonly drawnByResigning?: boolean | undefined;
}): JSX.Element {
  return (
    <Show when={props.confirm.asked()} keyed>
      {(asked) => (
        <ConfirmModal
          confirm={props.confirm}
          asked={asked}
          onChoose={props.onChoose}
          beforeGame={props.beforeGame}
          drawnByResigning={props.drawnByResigning}
        />
      )}
    </Show>
  );
}

/** What every place says first: the connection, then a refused choice. */
export function FrameNoticesView(
  props: Pick<GameSessionScreenViewProps, 'connection' | 'error'> & {
    /** Before any game: the notice speaks of starting one, not of moves. */
    readonly beforeGame?: boolean | undefined;
  }
): JSX.Element {
  return (
    <>
      <FrameConnectionView
        connection={props.connection}
        beforeGame={props.beforeGame}
      />
      <FrameErrorView text={props.error} />
    </>
  );
}

function FramePageNoticesView(
  props: Pick<GameSessionScreenViewProps, 'connection' | 'error'> & {
    readonly beforeGame?: boolean | undefined;
  }
): JSX.Element {
  return (
    <>
      <FrameConnectionView
        page
        connection={props.connection}
        beforeGame={props.beforeGame}
      />
      <Alerts scope="session" lifetime="event">
        <FrameErrorView text={props.error} />
      </Alerts>
    </>
  );
}

/**
 * The lobby's page: the same column as any place, its body opening with the
 * game's mode card, over a dock that keeps the lobby's one command at the
 * foot of the screen however long the roster grows.
 */
export function FrameLobbyPage(
  props: Pick<
    GameSessionScreenViewProps,
    'connection' | 'error' | 'status' | 'phase'
  > & {
    /** `game-session-${screen}`. */
    readonly screenId: string;
    /** Omit for a lobby with no one command (before any game). */
    readonly dock?: JSX.Element | undefined;
    readonly children: JSX.Element;
  }
): JSX.Element {
  return (
    <Preparation activity="table" id={props.screenId} next={props.dock}>
      <Section
        purpose="chapter"
        dataSet={{ component: 'GameSessionContent', phase: props.phase }}
        testId="game-session-content"
      >
        <FramePageNoticesView
          connection={props.connection}
          error={props.error}
          beforeGame={props.phase === 'none' || props.phase === 'configuring'}
        />
        {props.children}
        <FrameStatusView status={props.status} context="already-reported" />
      </Section>
    </Preparation>
  );
}
