import { Handles } from '@product/test-ids-shared/handles';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Resume } from '@platform/ui-semantic-client/semantic-collection';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { openSpaceDetail } from './space-routes';
import { useOpenSpacePeople } from './use-open-space-presence';
import { SpaceField, useSpaceColumn } from './use-space-column';
import { useSpaceDisplayTitle } from './use-space-display-title';

/** Takes a person back to the space they are still in, from any other screen. */
export function ReturnToSpace(props: {
  readonly spaceId: string;
}): JSX.Element {
  const { t } = useLingui();
  const router = useRouter();
  const stoppedAt = useSpaceColumn(() => props.spaceId, SpaceField.stoppedAt);
  const title = useSpaceDisplayTitle(() => props.spaceId);
  const presence = useOpenSpacePeople(() => props.spaceId);
  const live = createMemo((): boolean => {
    if (stoppedAt.isLoading() || presence.isLoading()) return false;
    const current = stoppedAt.value();
    return current === null || current.length === 0;
  });
  const detail = (): string => {
    const count = presence.people().length;
    return count > 0 ? t`${count} here` : t`live`;
  };
  return (
    <Show when={live()}>
      <Resume
        title={title()}
        detail={detail()}
        label={t`Return to ${title()}, ${detail()}`}
        testId={Handles.spaceMiniplayerOpen(props.spaceId)}
        open={() => openSpaceDetail(router, props.spaceId)}
      />
    </Show>
  );
}
