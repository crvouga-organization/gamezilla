import { setSpaceDiscoverableMutation } from '@libs/spaces-shared-ts/set-space-discoverable-mutation';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { useMutationClient } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { useOutcome } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { type Accessor, createMemo } from 'solid-js';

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
  const query = createQuery(
    () => sql<DiscoverableRow>`
      SELECT discoverable FROM spaces WHERE id = ${spaceId()}
    `
  );
  const anyone = createMemo(() =>
    query.isLoading() ? undefined : listed(query.rows()[0])
  );
  const save = async (discoverable: boolean): Promise<void> => {
    const result = await mutationClient.mutate(setSpaceDiscoverableMutation, {
      spaceId: spaceId(),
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
