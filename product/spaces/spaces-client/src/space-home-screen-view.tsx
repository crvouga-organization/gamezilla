import {
  Gather,
  type SpaceModeChoice,
  type SpacePerson,
  type SpaceViewerCan,
} from '@product/space-ui-client/visit';
import type {
  SpaceModeGroup,
  SpaceModeSubject,
} from '@product/spaces-shared/space-mode';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import { SpaceOffer } from './space-offer-context';
import { SpaceScreenNotice, useSpaceScreenChrome } from './space-screen-chrome';

export type SpaceHomeMode = {
  readonly id: string;
  readonly group: SpaceModeGroup;
  readonly subject: SpaceModeSubject;
  readonly label: string;
  readonly caption?: string | undefined;
  readonly status?: JSX.Element | undefined;
  readonly local?: boolean | undefined;
};

export type SpaceHomeScreenViewProps = {
  readonly companions?: JSX.Element;
  readonly offline?: boolean | undefined;
  readonly canDownload?: boolean | undefined;
  readonly modes: readonly SpaceHomeMode[];
  readonly can: SpaceViewerCan;
  readonly roleKnown?: boolean | undefined;
  readonly onSelectMode: (modeId: string) => void;
  readonly onPrepareMode?: ((modeId: string) => void) | undefined;
  readonly opening?: string | undefined;
};

export function spaceHomePeople(
  people: readonly SpacePerson[]
): readonly SpacePerson[] {
  return people.map((person) => ({
    ...person,
    status: person.status ?? (person.host === true ? 'choosing' : 'watching'),
  }));
}

/** Choose a game mode to start with the people in this space. */
export function SpaceHomeScreenView(
  props: SpaceHomeScreenViewProps
): JSX.Element {
  const chrome = useSpaceScreenChrome();
  const modes = createMemo<readonly SpaceModeChoice[]>(() =>
    props.modes.map((mode) => ({
      key: mode.id,
      group: mode.group,
      subject: mode.subject,
      title: mode.label,
      caption: mode.caption,
      status: mode.status,
      disabled: !props.can.chooseGame && mode.local !== true,
      testId: Handles.spaceMode(mode.id),
    }))
  );
  return (
    <Gather
      visit={chrome}
      notice={<SpaceScreenNotice />}
      roleKnown={props.roleKnown !== false}
      offer={<SpaceOffer />}
      company={props.companions}
      permissions={props.can}
      modes={modes()}
      prepare={(key) => {
        if (!(props.canDownload ?? !props.offline)) return;
        props.onPrepareMode?.(key);
      }}
      choose={props.onSelectMode}
      opening={props.opening}
      references={{
        waiting: Handles.spaceHostChoosesGame,
        modes: Handles.spaceModes,
        loading: Handles.spaceLoading,
      }}
    />
  );
}
