import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
  EntryOperation,
} from '@platform/ui-semantic-client/semantic-collection';
import { SessionDecisions } from '@product/game-ui-client/game-command';
import { Perspective } from '@product/space-ui-client/visit';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { createFrameChoices, FrameChoiceRow } from './game-frame-choice';
import { recordPlayed } from './game-frame-moves-view';
import { FrameUndoRequest } from './game-frame-undo-view';
import type { FramePlayProps } from './game-session-screen-view';

type Props = FramePlayProps;

type Choices = ReturnType<typeof createFrameChoices>;

function DrawCommand(props: {
  readonly choices: Choices;
  readonly play: Props['play'];
  readonly onChoose: Props['onChoose'];
}): JSX.Element {
  return (
    <Collection scope="topic">
      <FrameChoiceRow
        choices={props.choices}
        id="game-session-offer"
        leading={<EntryOperation operation="offerDraw" />}
        subject="progress"
        title={<Trans>Offer draw</Trans>}
        caption={
          <Show when={props.play.offerAgainLater}>
            <Trans>You may offer again after your next move.</Trans>
          </Show>
        }
        disabled={!props.play.canOfferDraw}
        operation={() => props.onChoose({ operation: 'offer' })}
      />
    </Collection>
  );
}

function LookingCommands(props: {
  readonly record: Props['record'];
  readonly onOpenMoves: Props['onOpenMoves'];
  readonly onOpenHistory: Props['onOpenHistory'];
}): JSX.Element {
  return (
    <Collection scope="topic">
      <Show when={recordPlayed(props.record)}>
        <Entry
          behavior="open"
          topic="moveHistory"
          title={<Trans>Review moves</Trans>}
          run={() => props.onOpenMoves()}
          dataSet={{ testid: 'game-session-review-moves' }}
        />
      </Show>
      <Show when={props.record?.history}>
        <Entry
          behavior="open"
          topic="gameHistory"
          title={<Trans>History and stats</Trans>}
          run={() => props.onOpenHistory()}
          dataSet={{ testid: 'game-session-history-stats' }}
        />
      </Show>
    </Collection>
  );
}

function cancelAvailable(play: Props['play']): boolean {
  return play.canCancel && !play.canResign && !play.heldResign;
}

function ConfirmedCommands(props: {
  readonly play: Props['play'];
  readonly onConfirm: Props['onConfirm'];
}): JSX.Element {
  return (
    <Collection scope="topic">
      <Show when={props.play.canTakeBack}>
        <Entry
          behavior="perform"
          topic="decisionReplay"
          title={
            props.play.botTakeback ? (
              <Trans>Undo my last move</Trans>
            ) : (
              <Trans>Undo last move</Trans>
            )
          }
          run={() => props.onConfirm('takeback')}
          dataSet={{ testid: 'game-session-takeback' }}
        />
      </Show>
      <Show when={props.play.canResign}>
        <Entry
          behavior="perform"
          topic="resign"
          title={<Trans>Resign</Trans>}
          consequence="destructive"
          run={() => props.onConfirm('resign')}
          dataSet={{ testid: 'game-session-resign' }}
        />
      </Show>
      <Show when={cancelAvailable(props.play)}>
        <Entry
          behavior="perform"
          topic="abortMatch"
          title={<Trans>Cancel game</Trans>}
          consequence="destructive"
          run={() => props.onConfirm('cancel')}
          dataSet={{ testid: 'game-session-cancel' }}
        />
      </Show>
    </Collection>
  );
}

function MenuCommands(
  props: {
    readonly session: Pick<
      Props,
      | 'play'
      | 'phase'
      | 'record'
      | 'otherGame'
      | 'onChoose'
      | 'onOpenMoves'
      | 'onOpenHistory'
      | 'onConfirm'
    >;
  } & { readonly onDone?: (() => void) | undefined }
): JSX.Element {
  const choices = createFrameChoices(props.onDone);
  const needsConfirmation = (): boolean =>
    props.session.play.canTakeBack === true ||
    props.session.play.canResign ||
    cancelAvailable(props.session.play);
  const looking = (): boolean =>
    recordPlayed(props.session.record) ||
    props.session.record?.history === true;
  return (
    <>
      {props.session.otherGame}
      <FrameUndoRequest choices={choices} session={props.session} />
      <Show
        when={
          props.session.play.canOfferDraw || props.session.play.offerAgainLater
        }
      >
        <DrawCommand
          choices={choices}
          play={props.session.play}
          onChoose={props.session.onChoose}
        />
      </Show>
      <Show when={props.session.phase !== 'active' && looking()}>
        <LookingCommands
          record={props.session.record}
          onOpenMoves={props.session.onOpenMoves}
          onOpenHistory={props.session.onOpenHistory}
        />
      </Show>
      <Show when={needsConfirmation()}>
        <ConfirmedCommands
          play={props.session.play}
          onConfirm={(operation) => {
            props.onDone?.();
            props.session.onConfirm(operation);
          }}
        />
      </Show>
    </>
  );
}

function hasOfferActions(play: Props['play']): boolean {
  return (
    play.canAnswerDraw ||
    play.undo?.action === 'answer' ||
    play.undo?.action === 'withdraw'
  );
}

export function sessionFacts(props: Props) {
  const play =
    props.play.undo?.action === 'request'
      ? { ...props.play, canTakeBack: true }
      : props.play;
  return {
    responding: hasOfferActions(play),
    play:
      props.onLearn === undefined
        ? play
        : { ...play, sessionActions: [...play.sessionActions, 'learn'] },
    canFlip: !!props.canFlip,
    observing: props.viewerSide === null,
    botPlayer: props.mode === 'vs-bot' && props.viewerSide !== null,
    accompanied: props.viewerSide !== null && !!props.companion,
    stopped: props.stopped,
    otherGame: !!props.otherGame,
    record:
      props.phase === 'active'
        ? 'none'
        : recordPlayed(props.record)
          ? 'played'
          : props.record?.turns
            ? 'empty'
            : 'none',
    history: props.phase !== 'active' && props.record?.history === true,
  } as const;
}

export function useBarFacts(props: { readonly session: Props }) {
  const over = (): boolean =>
    props.session.phase === 'completed' || props.session.phase === 'cancelled';
  const held = createMemo(
    (
      before:
        | { offer: boolean; resign: boolean; hint: boolean; history: boolean }
        | undefined
    ) => {
      const { play, companion, record } = props.session;
      if (before && over()) return before;
      return {
        offer: play.canOfferDraw,
        resign: play.canResign || play.heldResign,
        hint: props.session.viewerSide !== null && !!companion,
        history: record?.history === true,
      };
    }
  );
  const spent = (): boolean => over() && (held().offer || held().resign);
  const hintSpent = (): boolean =>
    over() && held().hint && !props.session.companion;
  const history = (): boolean =>
    over() ? held().history : props.session.record?.history === true;
  const facts = () => {
    const now = sessionFacts(props.session);
    return {
      ...now,
      record: spent() ? 'none' : now.record,
      history: props.session.phase !== 'active' && history(),
      accompanied: now.accompanied || hintSpent(),
      play: spent()
        ? { ...now.play, canOfferDraw: held().offer, canResign: held().resign }
        : now.play,
    };
  };
  return { facts, spent, hintSpent, history };
}

export function FrameGameMenu(props: {
  session: Props;
  /** What the bar holds, when that differs from what may be done now. */
  facts?: ReturnType<typeof sessionFacts>;
}): JSX.Element {
  const facts = () => props.facts ?? sessionFacts(props.session);
  const perspective = () => (
    <Perspective viewer="organizer" reversible={facts().canFlip} />
  );
  return (
    <>
      <Show when={!facts().responding}>{perspective()}</Show>
      <SessionDecisions
        facts={facts()}
        review={props.session.onOpenMoves}
        history={props.session.onOpenHistory}
        confirm={(choice) => props.session.onConfirm(choice)}
        all={(done) => (
          <>
            <Show when={facts().responding}>{perspective()}</Show>
            <MenuCommands session={props.session} onDone={done} />
          </>
        )}
      />
    </>
  );
}

export function SpectatorBoardActions(): JSX.Element {
  return <Perspective viewer="spectator" />;
}

/** Spectators keep their board view controls even when a menu is available. */
export function FramePlayMenu(props: {
  readonly session: Props;
  readonly offered: boolean;
  readonly bar: ReturnType<typeof useBarFacts>;
}): JSX.Element {
  const menu = () => props.offered || props.bar.spent();
  return (
    <>
      <Show when={menu()}>
        <FrameGameMenu session={props.session} facts={props.bar.facts()} />
      </Show>
      <Show
        when={props.session.viewerSide === null}
        fallback={
          <Show when={!menu()}>
            <Perspective
              viewer="player"
              reversible={props.session.canFlip === true}
            />
          </Show>
        }
      >
        <SpectatorBoardActions />
      </Show>
    </>
  );
}
