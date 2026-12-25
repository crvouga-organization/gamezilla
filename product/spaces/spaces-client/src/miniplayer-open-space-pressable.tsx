import { Handles } from '@libs/test-ids-shared-ts/handles';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Activate } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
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
