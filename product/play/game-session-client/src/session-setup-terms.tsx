import type { JSX } from '@solidjs/web';
import { FrameAgreedSections } from './game-frame-agreed-view';
import type { FrameSetup } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';

type Props = FramePlaceProps & { readonly setup: FrameSetup };

/** What is agreed for the game being set up: its clock, sides and options. */
export function SetupTerms(props: { readonly session: Props }): JSX.Element {
  return (
    <FrameAgreedSections
      options={props.session.setup.options}
      seats={props.session.setup.seats}
      onChoose={props.session.onChoose}
    />
  );
}
