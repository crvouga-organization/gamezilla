import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { FrameAgreedSections } from './game-frame-agreed-view';
import type { FrameSetup } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';

type Props = FramePlaceProps & { readonly setup: FrameSetup };

/** What is agreed for the game being set up: its clock and its options. */
export function SetupTerms(props: { readonly session: Props }): JSX.Element {
  return (
    <FrameAgreedSections
      options={props.session.setup.options}
      onChoose={props.session.onChoose}
    />
  );
}

function mayCancel(session: Props): boolean {
  if (session.phase === 'none' || session.play.canCancel) return true;
  return (
    session.mode === 'vs-human' &&
    session.canCreate &&
    session.setup.start.reason?.kind === 'arena-expired'
  );
}

/**
 * Calling the game off: a calm row in destructive ink at the lobby's end,
 * apart from Start. Its confirmation carries the weight.
 */
export function SetupExit(props: { readonly session: Props }): JSX.Element {
  return (
    <Show when={mayCancel(props.session)}>
      <Collection scope="topic">
        <Entry
          behavior="perform"
          consequence="destructive"
          title={<Trans>Cancel game</Trans>}
          run={() =>
            props.session.phase === 'none'
              ? props.session.onBack()
              : props.session.onConfirm('cancel')
          }
          dataSet={{
            testid:
              props.session.mode === 'vs-bot'
                ? 'play-bots-cancel'
                : 'game-session-cancel',
          }}
        />
      </Collection>
    </Show>
  );
}
