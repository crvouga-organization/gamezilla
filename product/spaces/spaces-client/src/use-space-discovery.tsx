import { useLingui } from '@platform/lingui-solid-client/macro';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import { setSpaceDiscoverableMutation } from '@product/spaces-shared/space-settings-mutations';
import {
  isSpaceVisibility,
  type SpaceVisibility,
} from '@product/spaces-shared/space-visibility';
import { type Accessor, createMemo } from 'solid-js';
import { usePromoteSoloSpace } from './local-solo-spaces';

type DiscoverableRow = {
  readonly discoverable: boolean | number | null;
  readonly visibility: string | null;
};

export type SpaceAudience = {
  readonly visibility: SpaceVisibility | undefined;
  readonly anyone: boolean | undefined;
};

export type SpaceDiscovery = SpaceAudience & {
  readonly change: (anyone: boolean) => void;
};

function audience(row: DiscoverableRow | undefined): SpaceAudience {
  if (!row) return { visibility: undefined, anyone: undefined };
  return {
    visibility: isSpaceVisibility(row.visibility) ? row.visibility : undefined,
    anyone: row.discoverable !== false && row.discoverable !== 0,
  };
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
      SELECT discoverable, visibility FROM spaces WHERE id = ${spaceId()}
    `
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
  return createMemo(() => ({
    ...audience(query.isLoading() ? undefined : query.rows()[0]),
    change,
  }));
}
