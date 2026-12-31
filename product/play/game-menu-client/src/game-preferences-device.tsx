import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { JSX } from '@solidjs/web';
import { untrack } from 'solid-js';
import { type GamePreference, VALUE_ATTR } from './game-preferences';
import { type GameSettings, gameSettingsTree } from './game-settings';
import { GameSettingsGroup } from './game-settings-screen';

export type SavedPreference = readonly [GamePreference, boolean | string];

export function GamePreferencesDevice(props: {
  readonly saved?: readonly SavedPreference[] | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const { clock, timers } = createHarnessClock();
  const kv = new KvImplInMemory();
  for (const [preference, value] of untrack(() => props.saved) ?? [])
    void kv.put(preference.storageKey, { [VALUE_ATTR]: value });
  return (
    <ClockProvider clock={clock} timers={timers}>
      <KvProvider value={kv}>{props.children}</KvProvider>
    </ClockProvider>
  );
}

export function GameSettingsExample(props: {
  gameId: string;
  settings: GameSettings;
}): JSX.Element {
  const root = untrack(() => gameSettingsTree(props.settings).root);
  return (
    <GamePreferencesDevice>
      <GameSettingsGroup
        gameId={props.gameId}
        node={root}
        rows={props.settings.rows}
        onOpen={() => undefined}
        onBack={() => undefined}
      />
    </GamePreferencesDevice>
  );
}
