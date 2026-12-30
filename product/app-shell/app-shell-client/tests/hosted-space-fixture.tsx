import sql from '@platform/sql-shared/sql';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { defineSubClient } from '@product/app-module-client/client';
import { useMyId } from '@product/auth-client/use-current-user';
import type { JSX } from '@solidjs/web';
import { createSignal, onSettled, Show } from 'solid-js';

function HostedSpaceFixture(props: {
  readonly children: JSX.Element;
  readonly recovered: boolean;
}): JSX.Element {
  const engine = useSyncEngine();
  const myId = useMyId();
  const [ready, setReady] = createSignal(false);
  const seed = async (): Promise<void> => {
    await engine.db.run(sql`
      INSERT INTO permissions_rules (id, settings, revision)
      VALUES (${'global'}, ${JSON.stringify({ 'spaces:hosted': { value: 1 } })}, ${1})
    `);
    await engine.db.run(sql`
      INSERT INTO spaces (
        id, host_id, host_member_id, host_account_id, visibility,
        created_at, ended_at, hosting_limit_reached, deleted_at
      ) VALUES (
        ${'existing-space'}, ${'host-device'}, ${myId()}, ${myId()}, ${'public'},
        ${'2026-10-14T09:38:05.000Z'}, ${null}, ${props.recovered}, ${null}
      )
    `);
    setReady(true);
  };
  onSettled(() => {
    void seed();
  });
  return <Show when={ready()}>{props.children}</Show>;
}

export function hostedSpaceFixture(recovered: boolean) {
  return defineSubClient({
    name: 'hosted-space-fixture',
    routes: [],
    session: (props) => (
      <HostedSpaceFixture recovered={recovered}>
        {props.children}
      </HostedSpaceFixture>
    ),
  });
}
