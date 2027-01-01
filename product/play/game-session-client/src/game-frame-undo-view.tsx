import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { TurnUpdate } from '@product/game-ui-client/game-command';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  createFrameChoices,
  FrameChoiceRow,
  type FrameChoices,
} from './game-frame-choice';
import type { FramePlayProps } from './game-session-screen-view';

type Session = Pick<FramePlayProps, 'play' | 'onChoose'>;

export function FrameUndoRequest(props: {
  readonly choices: FrameChoices;
  readonly session: Session;
}): JSX.Element {
  const request = () => {
    const undo = props.session.play.undo;
    return undo?.action === 'request' ? undo : null;
  };
  return (
    <Show when={request()}>
      {(undo) => (
        <Collection scope="topic">
          <FrameChoiceRow
            choices={props.choices}
            id="game-session-request-undo"
            title={<Trans>Request takeback</Trans>}
            caption={
              <Trans>
                Everyone must agree to undo the last move. Playing on cancels
                the request.
              </Trans>
            }
            operation={() =>
              props.session.onChoose({
                operation: 'requestUndo',
                ply: undo().ply,
              })
            }
          />
        </Collection>
      )}
    </Show>
  );
}

export function FrameUndoRequestLine(props: {
  readonly undo: NonNullable<Session['play']['undo']>;
  readonly requester?: string | undefined;
}): JSX.Element {
  return (
    <TurnUpdate
      event="offer"
      answerRequired={props.undo.action === 'answer'}
      testId="game-session-undo-request"
      title={
        <>
          <Show
            when={props.undo.action !== 'withdraw'}
            fallback={<Trans>You asked to undo the last move.</Trans>}
          >
            <Show
              when={props.requester}
              fallback={<Trans>Undo last move?</Trans>}
            >
              {(name) => <Trans>{name()} asked to undo the last move.</Trans>}
            </Show>
          </Show>{' '}
          <Trans>
            {props.undo.accepted}/{props.undo.total} agreed.
            <Supplement purpose="description"> All must agree.</Supplement>{' '}
            Moving cancels.
          </Trans>
        </>
      }
    />
  );
}

export function FrameUndoActions(props: {
  readonly session: Session;
}): JSX.Element {
  const choices = createFrameChoices();
  const choose = (
    operation: 'approveUndo' | 'declineUndo' | 'withdrawUndo'
  ) => {
    const undo = props.session.play.undo;
    if (!undo) return;
    choices.choose(operation, () =>
      props.session.onChoose({ operation, ply: undo.ply })
    );
  };
  return (
    <>
      <Show when={props.session.play.undo?.action === 'answer'}>
        <Action
          purpose="primary"
          task="accept"
          label={
            <Trans>
              Approve<Supplement purpose="description"> takeback</Supplement>
            </Trans>
          }
          pending={choices.pending() === 'approveUndo'}
          disabled={choices.pending() !== null}
          run={() => choose('approveUndo')}
          dataSet={{ testid: 'game-session-approve-undo' }}
        />
        <Action
          purpose="alternative"
          task="cancel"
          label={
            <Trans>
              Decline<Supplement purpose="description"> takeback</Supplement>
            </Trans>
          }
          pending={choices.pending() === 'declineUndo'}
          disabled={choices.pending() !== null}
          run={() => choose('declineUndo')}
          dataSet={{ testid: 'game-session-decline-undo' }}
        />
      </Show>
      <Show when={props.session.play.undo?.action === 'withdraw'}>
        <Action
          purpose="alternative"
          task="cancel"
          label={<Trans>Withdraw</Trans>}
          name={t`Withdraw takeback request`}
          pending={choices.pending() === 'withdrawUndo'}
          disabled={choices.pending() !== null}
          run={() => choose('withdrawUndo')}
          dataSet={{ testid: 'game-session-withdraw-undo' }}
        />
      </Show>
    </>
  );
}
