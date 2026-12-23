import {
  ADMINISTRATION_PATH,
  OBSERVATORY_PATH,
  SYNTHETIC_USERS_PATH,
  syntheticUserPath,
} from '@libs/observatory-shared-ts/observatory-routes';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type {
  Ancestor,
  PageAction,
} from '@pkgs/ui-semantic-client-ts/semantic-page';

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

export function useRefreshAction(
  getProps: () => {
    readonly loading: boolean;
    readonly onRefresh: () => void;
  }
): () => PageAction[] {
  const { t } = useLingui();
  return () => {
    const props = getProps();
    return [
      {
        task: 'refresh',
        label: t`Refresh`,
        pending: props.loading,
        run: () => props.onRefresh(),
      },
    ];
  };
}
