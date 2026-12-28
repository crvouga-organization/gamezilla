import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import type { RequestLeaveSpaceOptions } from './leave-space-modal-provider';
import { MiniplayerOpenSpacePressable } from './miniplayer-open-space-pressable';
import { MiniplayerSpaceSummary } from './miniplayer-space-summary';
import { SpaceStopOrLeaveButton } from './space-stop-or-leave-button';
import type { RequestStopSpaceOptions } from './stop-space-modal-provider';

export type ActiveSpaceSheetRowProps = {
  spaceId: string;
  title: string;
  exitTarget: string | undefined;
  onOpen: () => void;
  requestStopSpace: (
    spaceId: string,
    options?: RequestStopSpaceOptions
  ) => void;
  requestLeaveSpace: (
    spaceId: string,
    options?: RequestLeaveSpaceOptions
  ) => void;
};

/**
 * One live space in the active-spaces sheet, presentational: its summary
 * opens it; its trailing control stops or leaves it.
 */
export function ActiveSpaceSheetRowView(props: {
  readonly spaceId: string;
  readonly onOpen: () => void;
  readonly summary: JSX.Element;
  readonly exit: JSX.Element;
}): JSX.Element {
  return (
    <Section purpose="switcher">
      <MiniplayerOpenSpacePressable
        spaceId={props.spaceId}
        onAfterOpen={props.onOpen}
      >
        {props.summary}
      </MiniplayerOpenSpacePressable>
      <Section purpose="switchActions">{props.exit}</Section>
    </Section>
  );
}

/** One live space in the active-spaces sheet — open, end, or leave. */
export function ActiveSpaceSheetRow(
  props: ActiveSpaceSheetRowProps
): JSX.Element {
  return (
    <ActiveSpaceSheetRowView
      spaceId={props.spaceId}
      onOpen={props.onOpen}
      summary={
        <MiniplayerSpaceSummary spaceId={props.spaceId} title={props.title} />
      }
      exit={
        <SpaceStopOrLeaveButton
          spaceId={props.spaceId}
          target={props.exitTarget}
          requestStopSpace={props.requestStopSpace}
          requestLeaveSpace={props.requestLeaveSpace}
        />
      }
    />
  );
}
