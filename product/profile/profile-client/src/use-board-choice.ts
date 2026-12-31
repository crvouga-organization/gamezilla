import { createQuery } from '@platform/sync-engine-client/create-query';
import { useProfilePreferenceOwner } from '@product/permissions-client/use-can';
import { profileDetailsByOwnerSql } from '@product/profile-shared/social-row-sql';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import { useHasProfileProvider } from './profile-provider';
import { useSaveProfileAppearance } from './use-save-profile-appearance';

function readChoice(raw: unknown, key: string): unknown {
  if (typeof raw !== 'string') return undefined;
  try {
    const choices: unknown = JSON.parse(raw);
    return choices && typeof choices === 'object' && Object.hasOwn(choices, key)
      ? Reflect.get(choices, key)
      : undefined;
  } catch {
    return undefined;
  }
}

export function useBoardChoice<Key extends string>(
  key: string,
  options: readonly Key[],
  local: Accessor<Key>,
  saveLocal: (next: Key) => void
) {
  if (!useHasProfileProvider()) return [local, saveLocal] as const;
  const owner = useProfilePreferenceOwner();
  const details = createQuery(() => profileDetailsByOwnerSql(owner() ?? ''));
  const save = useSaveProfileAppearance();
  const stored = createMemo(() => {
    if (details.isLoading()) return undefined;
    const row = details.rows()[0];
    if (!owner() || !row || row['owner_id'] !== owner()) return undefined;
    const value = readChoice(row['profile_theme'], key);
    return options.find((option) => option === value);
  });
  const [pending, setPending] = createSignal<{
    owner: string;
    value: Key;
  } | null>(null);
  const [failed, setFailed] = createSignal('');
  const current = () => {
    const edit = pending();
    return edit?.owner === owner() ? edit.value : (stored() ?? local());
  };
  const change = (value: Key) => {
    const id = owner();
    if (!id) return saveLocal(value);
    const edit = { owner: id, value };
    setPending(edit);
    setFailed('');
    void save({ board: { key, value } }).then(
      () => setPending((previous) => (previous === edit ? null : previous)),
      () => {
        if (pending() === edit) {
          setPending(null);
          setFailed(id);
        }
      }
    );
  };
  const saveFailed = createMemo(() => !!owner() && failed() === owner());
  return [current, change, saveFailed] as const;
}
