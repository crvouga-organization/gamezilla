import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { TurnUpdate } from '@product/game-ui-client/game-command';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import {
  FrameDrawOfferLine,
  FrameStageConditionLine,
  FrameStatusView,
  frameStageHeldUp,
} from './game-frame-status-view';
import { FrameUndoRequestLine } from './game-frame-undo-view';
import type { FrameTable } from './game-frame-view-types';
import type { FramePlayProps } from './game-session-screen-view';

const LONGEST_NAME_ON_A_PHONE_LINE = 14;

export function moverName(table: FrameTable): string | null {
  const deciding = [table.near, ...table.others].filter(
    (seat) => seat?.deciding
  );
  const [seat] = deciding;
  if (deciding.length !== 1 || !seat) return null;
  return seat.plainName.length > LONGEST_NAME_ON_A_PHONE_LINE
    ? seat.sideLabel
    : seat.plainName;
}

function sharesBoard(session: FramePlayProps): boolean {
  return (
    session.record?.turns !== false &&
    [session.table.near, ...session.table.others].some(
      (seat) => seat?.holder.kind === 'local'
    )
  );
}

function playStatus(session: FramePlayProps): FramePlayProps['status'] {
  const line = session.status;
  if (!line?.plainTurn || sharesBoard(session)) return line;
  if (line.actor === 'viewer') return { ...line, description: t`Your turn.` };
  if (session.mode === 'vs-bot')
    return { ...line, description: t`Bot to move.` };
  const name = moverName(session.table);
  return name === null ? line : { ...line, description: t`${name} to move.` };
}

function WatchingLine(props: { session: FramePlayProps }): JSX.Element {
  const name = () =>
    props.session.status?.plainTurn && !sharesBoard(props.session)
      ? moverName(props.session.table)
      : null;
  const wording = () =>
    [
      name() ?? '',
      props.session.status?.description ?? '',
      String(props.session.status?.plainTurn === true),
      String(props.session.record?.turns !== false),
    ].join('|');
  return (
    <TurnUpdate
      event="session"
      actor="none"
      ready={false}
      pending={false}
      hasDescription
      routine={false}
      context="play"
      testId="game-session-watching"
      wording={wording()}
      title={
        <Switch
          fallback={
            <Trans>You're watching. Moves appear as they're played.</Trans>
          }
        >
          <Match when={name()}>
            {(player) => <Trans>You're watching. {player()} to move.</Trans>}
          </Match>
          <Match when={props.session.status?.description}>
            {(description) => (
              <Show
                when={props.session.record?.turns !== false}
                fallback={description()}
              >
                <Trans>You're watching. {description()}</Trans>
              </Show>
            )}
          </Match>
        </Switch>
      }
    />
  );
}

function watchesPlay(session: FramePlayProps): boolean {
  if (session.phase !== 'active' || session.viewerSide !== null) return false;
  return session.mode === 'vs-bot'
    ? !frameStageHeldUp(session)
    : !session.stopped && session.connection !== 'needed';
}

/** Watchers follow play without receiving decisions addressed to a player. */
export function FramePlayLine(props: { session: FramePlayProps }): JSX.Element {
  const pendingUndo = () => {
    const undo = props.session.play.undo;
    return undo?.action === 'request' ? null : undo;
  };
  const requester = () =>
    props.session.table.others.find(
      (seat) =>
        seat.holder.kind === 'person' &&
        seat.holder.person === pendingUndo()?.requester
    )?.plainName;
  return (
    <Switch
      fallback={
        <FrameStatusView
          status={playStatus(props.session)}
          context={props.session.record?.turns === false ? 'real-time' : 'play'}
        />
      }
    >
      <Match when={watchesPlay(props.session)}>
        <WatchingLine session={props.session} />
      </Match>
      <Match when={frameStageHeldUp(props.session) &&
        (props.session.stopped || props.session.connection === 'waiting' ||
          props.session.connection === 'needed' ||
          (!props.session.play.canAnswerDraw && pendingUndo()?.action !== 'answer'))}>
        <FrameStageConditionLine
          stopped={props.session.stopped}
          connection={props.session.connection}
          play={props.session.play}
          people={props.session.people}
        />
      </Match>
      <Match when={pendingUndo()}>
        {(undo) => <FrameUndoRequestLine undo={undo()} requester={requester()} />}
      </Match>
      <Match when={props.session.play.drawOffered}>
        <FrameDrawOfferLine
          play={props.session.play}
          people={props.session.people}
          turns={props.session.record?.turns !== false}
        />
      </Match>
    </Switch>
  );
}
