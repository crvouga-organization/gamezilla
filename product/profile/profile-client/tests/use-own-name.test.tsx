import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { Observation } from '@platform/ui-evidence-client/testing';
import { composeSubClients } from '@product/app-module-client/compose-client';
import { PROFILE_CLIENT } from '@product/profile-client/sub-client';
import { flush } from 'solid-js';
import { profileRowSyncEngine } from './profile-row-sync-engine';

const ROW = {
  id: 'ada',
  created_at: null,
  username: 'Brave Otter',
  username_changed_at: null,
  avatar_config: null,
  account_kind: null,
};

test('the app reads the name a player goes by from their profile, once it is known', () => {
  let known = false;
  const readers = new Set<() => void>();
  const engine = profileRowSyncEngine({
    getSnapshot: () => (known ? [ROW] : []),
    getHydrated: () => known,
    subscribe: (reader) => {
      readers.add(reader);
      return () => readers.delete(reader);
    },
    onWatch: () => undefined,
  });
  const { useOwnName } = composeSubClients([PROFILE_CLIENT]);
  function Name() {
    const name = useOwnName(() => ROW.id);
    return <Observation>{`[${name()}]`}</Observation>;
  }
  const view = renderWithI18n(() => (
    <SyncEngineProvider value={engine}>
      <Name />
    </SyncEngineProvider>
  ));
  try {
    flush();
    expect(view.container.textContent).toBe('[]');
    known = true;
    for (const reader of readers) reader();
    flush();
    expect(view.container.textContent).toBe('[Brave Otter]');
  } finally {
    view.unmount();
  }
});
