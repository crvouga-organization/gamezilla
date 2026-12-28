import { useLingui } from '@platform/lingui-solid-client/macro';
import { Ongoing } from '@platform/ui-semantic-client/semantic-selection';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { For, mapArray } from 'solid-js';
import { ActiveSpaceSheetRow } from './active-space-sheet-row';
import type { RequestLeaveSpaceOptions } from './leave-space-modal-provider';
import type { RequestStopSpaceOptions } from './stop-space-modal-provider';
import { useSpaceActionTargets } from './use-space-action-targets';
import { useSpaceDisplayTitle } from './use-space-display-title';

type ActiveSpacesProps = {
  spaceIds: readonly string[];
  requestStopSpace: (
    spaceId: string,
    options?: RequestStopSpaceOptions
  ) => void;
  requestLeaveSpace: (
    spaceId: string,
    options?: RequestLeaveSpaceOptions
  ) => void;
};

/** Lists active spaces and lets the participant return to, stop or leave one. */
export function LiveSpaces(props: {
  count: number;
  choices: (close: () => void) => JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Ongoing
      testId={Handles.spaceMiniplayer}
      name={t`Your live spaces`}
      title={t`${props.count} live spaces`}
      label={t`Show your ${props.count} live spaces`}
      choices={props.choices}
    />
  );
}

function activeSpaceChoices(
  props: ActiveSpacesProps,
  onOpen: () => void
): JSX.Element {
  const spaces = mapArray(
    () => props.spaceIds,
    (spaceId) => {
      const title = useSpaceDisplayTitle(spaceId);
      return {
        spaceId,
        get title() {
          return title();
        },
      };
    }
  );
  const targets = useSpaceActionTargets(spaces);
  return (
    <For each={spaces()}>
      {(space) => (
        <ActiveSpaceSheetRow
          spaceId={space.spaceId}
          title={space.title}
          exitTarget={targets().get(space.spaceId)}
          onOpen={onOpen}
          requestStopSpace={props.requestStopSpace}
          requestLeaveSpace={props.requestLeaveSpace}
        />
      )}
    </For>
  );
}

export function ActiveSpaces(props: ActiveSpacesProps): JSX.Element {
  return (
    <LiveSpaces
      count={props.spaceIds.length}
      choices={(close) => activeSpaceChoices(props, close)}
    />
  );
}
