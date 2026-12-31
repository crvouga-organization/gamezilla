import { useLingui } from '@platform/lingui-solid-client/macro';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import { setSpaceDiscoverableMutation } from '@product/spaces-shared/space-settings-mutations';
import { type Accessor, createMemo } from 'solid-js';
import { usePromoteSoloSpace } from './local-solo-spaces';

type DiscoverableRow = { readonly discoverable: boolean | number | null };

export type SpaceDiscovery = {
  readonly anyone: boolean | undefined;
  readonly change: (anyone: boolean) => void;
};

function listed(row: DiscoverableRow | undefined): boolean {
  if (row === undefined) return false;
  return row.discoverable !== false && row.discoverable !== 0;
}

export function useSpaceDiscovery(
  spaceId: Accessor<string>
): Accessor<SpaceDiscovery> {
  const { t } = useLingui();
  const report = useOutcome();
  const mutationClient = useMutationClient();
  const promote = usePromoteSoloSpace();
  const query = createQuery(
    () => sql<DiscoverableRow>`
      SELECT discoverable FROM spaces WHERE id = ${spaceId()}
    `
  );
  const anyone = createMemo(() =>
    query.isLoading() ? undefined : listed(query.rows()[0])
  );
  const save = async (discoverable: boolean): Promise<void> => {
    const id = spaceId();
    await promote(id, 'discoverable');
    const result = await mutationClient.mutate(setSpaceDiscoverableMutation, {
      spaceId: id,
      discoverable,
    });
    if (!result.ok) throw new Error(result.failures[0]?.message);
  };
  const change = (discoverable: boolean): void => {
    void save(discoverable).catch(() =>
      report({
        result: 'failed',
        message: t`Couldn't change who can find this space`,
      })
    );
  };
  return () => ({ anyone: anyone(), change });
}
