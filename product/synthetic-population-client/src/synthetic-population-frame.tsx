import {
  ADMINISTRATION_PATH,
  OBSERVATORY_PATH,
  SYNTHETIC_USERS_PATH,
  syntheticUserPath,
} from '@product/observatory-shared/observatory-routes';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type {
  Ancestor,
  PageAction,
} from '@platform/ui-semantic-client/semantic-page';

export function panelCrumbs(tail: readonly Ancestor[]): Ancestor[] {
  return [
    { name: <Trans>Administration</Trans>, href: ADMINISTRATION_PATH },
    { name: <Trans>User Observatory</Trans>, href: OBSERVATORY_PATH },
    ...(tail.length === 0
      ? [{ name: <Trans>Synthetic Population</Trans> }]
      : [
          {
            name: <Trans>Synthetic Population</Trans>,
            href: SYNTHETIC_USERS_PATH,
          },
          ...tail,
        ]),
  ];
}

export function syntheticUserCrumbs(
  user: { readonly id: string; readonly username: string } | undefined,
  current: Ancestor
): Ancestor[] {
  return panelCrumbs([
    user === undefined
      ? { name: <Trans>Synthetic User</Trans>, href: SYNTHETIC_USERS_PATH }
      : { name: user.username, href: syntheticUserPath(user.id) },
    current,
  ]);
}

export function useRefreshAction(props: {
  readonly loading: boolean;
  readonly onRefresh: () => void;
}): () => PageAction[] {
  const { t } = useLingui();
  return () => [
    {
      task: 'refresh',
      label: t`Refresh`,
      pending: props.loading,
      run: () => props.onRefresh(),
    },
  ];
}
