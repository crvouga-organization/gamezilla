import { Handles } from '@product/test-ids-shared/handles';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Activate } from '@platform/ui-semantic-client/semantic-action';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';

import { openSpaceDetail } from './space-routes';

export type MiniplayerOpenSpacePressableProps = {
  spaceId: string;
  children: JSX.Element;

  /** Optional hook after navigation is triggered (e.g. close a sheet). */
  onAfterOpen?: () => void;
};

/** A press target that returns to a space — owns the route mapping. */
export function MiniplayerOpenSpacePressable(
  props: MiniplayerOpenSpacePressableProps
): JSX.Element {
  const router = useRouter();
  const { t } = useLingui();
  return (
    <Activate
      intent="resume-space"
      testId={Handles.spaceMiniplayerOpen(props.spaceId)}
      run={() => {
        openSpaceDetail(router, props.spaceId);
        props.onAfterOpen?.();
      }}
      name={t`Tap to return to your space`}
    >
      {props.children}
    </Activate>
  );
}
