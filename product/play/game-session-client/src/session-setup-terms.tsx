import type { JSX } from '@solidjs/web';
import { FrameAgreedSections } from './game-frame-agreed-view';
import type { FrameSetup } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';

type Props = FramePlaceProps & { readonly setup: FrameSetup };

/** What is agreed for the game being set up: its clock and its options. */
export function SetupTerms(props: { readonly session: Props }): JSX.Element {
  return (
    <FrameAgreedSections
      options={props.session.setup.options}
      unlistedSeats={
        props.session.mode === 'vs-bot' ? props.session.setup.seats : undefined
      }
      onChoose={props.session.onChoose}
    />
  );
}
