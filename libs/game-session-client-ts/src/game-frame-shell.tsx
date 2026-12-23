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

export type FrameConfirmOperation = 'cancel' | 'resign' | 'takeback';

export type FrameConfirm = {
  readonly asked: Accessor<AskedConfirm | null>;
  readonly ask: (operation: FrameConfirmOperation) => void;
  readonly close: () => void;
};

export function createFrameConfirm(): FrameConfirm {
  const [asked, setAsked] = createSignal<AskedConfirm | null>(null);
  let presses = 0;
  return {
    asked,
    ask: (operation) => {
      presses += 1;
      setAsked({ operation, session: presses });
    },
    close: () => setAsked(null),
  };
}

type AskedConfirm = {
  readonly operation: FrameConfirmOperation;
  readonly session: number;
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
  readonly localTurn?: string | undefined;
  readonly drawnByResigning: boolean | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.drawnByResigning === true}
      fallback={
        <Show
          when={props.localTurn}
          fallback={
            <Trans>
              You lose this game. Its moves stay in the space's history.
            </Trans>
          }
        >
          {(side) => (
            <Trans>
              Resign as {side()}? The moves stay in the space's history.
            </Trans>
          )}
        </Show>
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

function ConfirmFailure(props: { readonly cancelling: boolean }): JSX.Element {
  return (
    <Show
      when={props.cancelling}
      fallback={<Trans>Couldn't resign the game</Trans>}
    >
      <Trans>Couldn't cancel the game</Trans>
    </Show>
  );
}

function UndoneTitle(props: {
  readonly bot: boolean | undefined;
}): JSX.Element {
  return (
    <Show when={props.bot} fallback={<Trans>Last move undone</Trans>}>
      <Trans>Your previous turn is restored</Trans>
    </Show>
  );
}

function ConfirmModal(props: {
  readonly confirm: FrameConfirm;
  readonly asked: AskedConfirm;
  readonly onChoose: Choose;
  readonly beforeGame: boolean | undefined;
  readonly resignMessage: string | undefined;
  readonly localTurn?: string | undefined;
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
          fallback={
            props.resignMessage ?? (
              <ResignMessage
                drawnByResigning={props.drawnByResigning}
                localTurn={props.localTurn}
              />
            )
          }
        >
          <CancelMessage beforeGame={props.beforeGame} />
        </Show>
      }
      cancelLabel={
        <Show when={cancelling()} fallback={<Trans>Keep playing</Trans>}>
          <Trans>Keep the game</Trans>
        </Show>
      }
      operation={() => props.onChoose({ operation: props.asked.operation })}
      submitLabel={<ConfirmTitle operation={props.asked.operation} />}
      successTitle={<Trans>Game finished</Trans>}
      errorTitle={<ConfirmFailure cancelling={cancelling()} />}
      errorBody={
        <Trans>
          The game may still be going. Check your connection and try again.
        </Trans>
      }
      submitDataSet={{
        testid: `game-session-${props.asked.operation}-confirm`,
      }}
      dismissDataSet={{
        testid: `game-session-${props.asked.operation}-done`,
      }}
    />
  );
}

function TakebackDialog(props: {
  readonly bot?: boolean | undefined;
  readonly confirm: FrameConfirm;
  readonly onChoose: Choose;
}): JSX.Element {
  const undo = async (): Promise<void> => {
    const request = props.confirm.asked();
    await props.onChoose({ operation: 'takeback' });
    if (props.confirm.asked() === request) props.confirm.close();
  };
  return (
    <Change
      consequence="change"
      visible
      onClose={props.confirm.close}
      title={
        props.bot ? (
          <Trans>Undo my last move?</Trans>
        ) : (
          <Trans>Undo last move?</Trans>
        )
      }
      message={
        props.bot ? (
          <Trans>
            Return to your previous turn. Your move and all computer replies
            since then will be removed.
          </Trans>
        ) : (
          <Trans>
            Check that everyone agrees before changing the shared board.
          </Trans>
        )
      }
      cancelLabel={<Trans>Keep move</Trans>}
      operation={undo}
      submitLabel={
        props.bot ? (
          <Trans>Undo my last move</Trans>
        ) : (
          <Trans>Undo last move</Trans>
        )
      }
      successTitle={<UndoneTitle bot={props.bot} />}
      errorTitle={<Trans>Could not undo the last move</Trans>}
      errorBody={
        <Trans>
          The move may still be on the board. Check your connection and try
          again.
        </Trans>
      }
      submitDataSet={{ testid: 'game-session-takeback-confirm' }}
    />
  );
}

/** Confirm changes over whichever place is shown. */
export function FrameConfirmDialog(props: {
  readonly botTakeback?: boolean;
  readonly confirm: FrameConfirm;
  readonly onChoose: Choose;
  /** Still set up, nobody has played: cancelling says so, not "no result". */
  readonly beforeGame?: boolean | undefined;
  readonly resignMessage?: string | undefined;
  readonly localTurn?: string | undefined;
  readonly drawnByResigning?: boolean | undefined;
}): JSX.Element {
  return (
    <Show when={props.confirm.asked()} keyed>
      {(asked) => (
        <Show
          when={asked.operation === 'takeback'}
          fallback={
            <ConfirmModal
              confirm={props.confirm}
              asked={asked}
              onChoose={props.onChoose}
              beforeGame={props.beforeGame}
              resignMessage={props.resignMessage}
              drawnByResigning={props.drawnByResigning}
              localTurn={props.localTurn}
            />
          }
        >
          <TakebackDialog
            bot={props.botTakeback}
            confirm={props.confirm}
            onChoose={props.onChoose}
          />
        </Show>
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
    /**
     * What the dock's command acts on (the game's settings, who to invite):
     * a second column beside the lobby on a wide host, with the dock under
     * it. A phone reads it after the lobby's body, over the pinned dock.
     */
    readonly aside?: JSX.Element | undefined;
    /** Cancelling the game: after the dock and apart from it. */
    readonly exit?: JSX.Element | undefined;
    readonly children: JSX.Element;
  }
): JSX.Element {
  return (
    <Preparation
      activity="table"
      id={props.screenId}
      next={props.dock}
      arrangement={props.aside === undefined ? 'column' : 'beside'}
      aside={props.aside}
      exit={props.exit}
    >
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
