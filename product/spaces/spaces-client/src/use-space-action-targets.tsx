import { useLingui } from '@platform/lingui-solid-client/macro';
import { type Accessor, createMemo } from 'solid-js';

export function useSpaceActionTargets(
  spaces: Accessor<
    readonly { readonly spaceId: string; readonly title: string }[]
  >
) {
  const { t } = useLingui();
  return createMemo(() => {
    const targets = new Map<string, string>();
    const groups = Map.groupBy(
      spaces(),
      (space) => space.title.trim().replace(/\s+/g, ' ') || t`Space`
    );
    for (const [title, group] of groups) {
      group.forEach((space, index) => {
        const target =
          group.length === 1
            ? title
            : t`${title} (${index + 1} of ${group.length})`;
        targets.set(space.spaceId, target);
      });
    }
    return targets;
  });
}
