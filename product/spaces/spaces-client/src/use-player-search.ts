import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  untrack,
} from 'solid-js';

function folded(value: string) {
  return value.trim().normalize('NFC').toLowerCase();
}

export function usePlayerSearch<T>(
  listed: Accessor<readonly T[]>,
  name: (player: T) => string,
  count: Accessor<number>
) {
  const [query, setQuery] = createSignal<string>();
  const searchable = () => count() >= 5 || query() !== undefined;
  const results = createMemo(() => {
    const needle = folded(query() ?? '').replace(/^@/, '');
    if (!needle) return listed();
    return listed().filter((person) => folded(name(person)).includes(needle));
  });
  createEffect(
    () => [listed(), count()],
    () => {
      if (untrack(() => count() < 5 && results().length === 0))
        setQuery(undefined);
    }
  );
  return { query, setQuery, searchable, results };
}
