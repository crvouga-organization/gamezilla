import { describe, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { asKeyword, type Keyword } from '@platform/keyword-shared/keyword';
import { KvProvider } from '@platform/kv-client/solid';
import type { Kv, KvRecord } from '@platform/kv-shared/interface';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  GameControls,
  type GamePreference,
  gamePreferences,
  preferencesGroup,
} from '@product/game-menu-client/game-preferences';
import {
  assertGameSettings,
  type GameSettingsPlace,
  type GameSettingsRow,
  gameSettingsNodeShown,
  gameSettingsTree,
} from '@product/game-menu-client/game-settings';
import {
  GamePreferenceRows,
  useGamePreferencesReset,
} from '@product/game-menu-client/game-settings-controls';
import { GameSettingsScreenView } from '@product/game-menu-client/game-settings-screen-view';

import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

const race = gamePreferences('race');
const coordinates = race.toggle('coordinates', {
  title: () => 'Show coordinates',
  caption: () => 'Letters and numbers on the board edge.',
  default: true,
});
const pieces = race.choice('pieces', {
  title: () => 'Pieces',
  default: 'classic',
  options: [
    { key: 'classic', label: () => 'Classic' },
    { key: 'bold', label: () => 'Bold' },
  ],
});
const VALUE = asKeyword('ui.prefs/value');
const ROOT: GameSettingsPlace = { screen: 'settings' };
const BOARD: GameSettingsPlace = { screen: 'settings/board' };

function row(key: string, preferences: readonly GamePreference[]) {
  return {
    key,
    title: () => key,
    opens: preferencesGroup(preferences),
  } satisfies GameSettingsRow;
}

function declared(rows: readonly GameSettingsRow[]) {
  return { caption: () => 'Board', rows };
}

function memoryKv(
  initial: ReadonlyMap<Keyword, KvRecord> = new Map<Keyword, KvRecord>()
) {
  const saved = new Map<Keyword, KvRecord>(initial);
  const kv: Kv = {
    get: (key: Keyword) => Promise.resolve(saved.get(key) ?? null),
    put: (key: Keyword, value: KvRecord) => {
      saved.set(key, value);
      return Promise.resolve();
    },
    zap: (key: Keyword) => {
      saved.delete(key);
      return Promise.resolve();
    },
    tx: (fn) => fn(kv),
  };
  return { kv, saved };
}

function inDevice(kv: Kv, view: () => JSX.Element) {
  const { clock, timers } = createHarnessClock();
  return renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <KvProvider value={kv}>
        <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
          {view()}
        </TaskContext>
      </KvProvider>
    </ClockProvider>
  ));
}

function BoardSettings(): JSX.Element {
  const defaults = useGamePreferencesReset([coordinates, pieces]);
  return (
    <GameSettingsScreenView
      place={ROOT}
      title="Settings"
      rows={[]}
      onOpen={() => undefined}
      onReset={defaults.changed() ? defaults.reset : undefined}
      sections={[
        {
          key: 'board',
          title: 'Board',
          controls: (
            <GamePreferenceRows
              gameId="race"
              place={BOARD}
              preferences={[coordinates, pieces]}
              states={defaults.states}
            />
          ),
        },
      ]}
    />
  );
}

function boardSettings(kv: Kv) {
  return inDevice(kv, () => <BoardSettings />);
}

describe('declaring a preference', () => {
  test('is kept on the device under one name per game and preference', () => {
    expect(String(coordinates.storageKey)).toBe(
      'ui.prefs/game-race-coordinates'
    );
    expect(String(pieces.storageKey)).toBe('ui.prefs/game-race-pieces');
    expect(
      String(
        gamePreferences('sibling').toggle('coordinates', coordinates).storageKey
      )
    ).toBe('ui.prefs/game-sibling-coordinates');
  });

  test('needs a kebab-case name that fits the key kept on the device', () => {
    const spec = { title: () => 'x', default: true };
    expect(() => race.toggle('Coordinates', spec)).toThrow('kebab-case');
    expect(() => race.toggle('a', spec)).toThrow('kebab-case');
    expect(() => race.toggle('x'.repeat(80), spec)).toThrow('too long');
    expect(() => gamePreferences('Race').toggle('ok', spec)).toThrow(
      'kebab-case'
    );
  });

  test('a choice offers two to four distinct options, one of them the default', () => {
    const title = () => 'x';
    const option = (key: string) => ({ key, label: () => key });
    expect(() =>
      race.choice('one', {
        title,
        default: 'a',
        options: [option('a')],
      })
    ).toThrow('a choice offers 2 to 4');
    expect(() =>
      race.choice('five', {
        title,
        default: 'a',
        options: ['a', 'b', 'c', 'd', 'e'].map(option),
      })
    ).toThrow('a choice offers 2 to 4');
    expect(() =>
      race.choice('twice', {
        title,
        default: 'a',
        options: [option('a'), option('a')],
      })
    ).toThrow('the same');
    expect(() =>
      race.choice('lost', {
        title,
        default: 'c',
        options: [option('a'), option('b')],
      })
    ).toThrow('not an option');
  });
});

describe("a game's settings with preferences", () => {
  test('are accepted when each preference has one control of its own game', () => {
    expect(() =>
      assertGameSettings(
        'race',
        declared([row('board', [coordinates]), row('pieces', [pieces])])
      )
    ).not.toThrow();
  });

  test("of a mode may use the preferences of its game's family", () => {
    expect(() =>
      assertGameSettings('race-duel', declared([row('board', [coordinates])]))
    ).not.toThrow();
    expect(() =>
      assertGameSettings('racecar', declared([row('board', [coordinates])]))
    ).toThrow('a game keeps only its own');
  });

  test('refuse a preference of another game, a repeated one and an empty list', () => {
    const foreign = gamePreferences('sibling').toggle('coordinates', {
      title: () => 'x',
      default: true,
    });
    expect(() =>
      assertGameSettings('race', declared([row('board', [foreign])]))
    ).toThrow('a game keeps only its own');
    expect(() =>
      assertGameSettings(
        'race',
        declared([row('board', [coordinates]), row('again', [coordinates])])
      )
    ).toThrow('twice');
    expect(() =>
      assertGameSettings('race', declared([row('board', [])]))
    ).toThrow('opens no preferences');
  });

  test('hold only the rows a game declares: no sound or music row is added', () => {
    const own = declared([row('board', [coordinates])]);
    const tree = gameSettingsTree(own);
    expect([...tree.nodes.keys()]).toEqual(['settings', 'settings/board']);
    expect(
      [...tree.nodes.values()].map((node) => node.opens.kind).sort()
    ).toEqual(['group', 'preferences']);
  });

  test('show a group of preferences on the page of the group it belongs to', () => {
    const tree = gameSettingsTree(declared([row('board', [coordinates])]));
    expect(gameSettingsNodeShown(tree, BOARD, () => true)).toBe(tree.root);
  });
});

describe('the controls of preferences', () => {
  test('show the default until a person changes it, then keep the change', async () => {
    const { kv, saved } = memoryKv();
    const view = boardSettings(kv);
    const toggle = view.getByTestId('race-board-coordinates-switch');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(
      view.getByText('Letters and numbers on the board edge.')
    ).toBeTruthy();
    toggle.click();
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(saved.get(asKeyword('ui.prefs/game-race-coordinates'))).toEqual({
      [VALUE]: false,
    });
    view.getByTestId('race-board-pieces-control-bold').click();
    expect(saved.get(asKeyword('ui.prefs/game-race-pieces'))).toEqual({
      [VALUE]: 'bold',
    });
    view.unmount();
  });

  test('sit on the settings page under the name of their group', () => {
    const { kv } = memoryKv();
    const view = boardSettings(kv);
    const section = view.getByTestId('game-settings-section-board');
    expect(section.textContent).toContain('Board');
    expect(section.contains(view.getByTestId('race-board-coordinates'))).toBe(
      true
    );
    expect(section.contains(view.getByTestId('race-board-pieces'))).toBe(true);
    view.unmount();
  });
});

describe('resetting preferences', () => {
  test('is offered only while a setting is away from its default', () => {
    const { kv } = memoryKv();
    const view = boardSettings(kv);
    expect(view.queryByTestId('game-settings-reset')).toBeNull();
    view.getByTestId('race-board-coordinates-switch').click();
    expect(view.getByTestId('game-settings-reset').textContent).toContain(
      'Reset to defaults'
    );
    view.getByTestId('race-board-coordinates-switch').click();
    expect(view.queryByTestId('game-settings-reset')).toBeNull();
    view.unmount();
  });

  test('puts every setting shown back as the game ships it and keeps that', async () => {
    const { kv, saved } = memoryKv(
      new Map<Keyword, KvRecord>([
        [asKeyword('ui.prefs/game-race-coordinates'), { [VALUE]: false }],
        [asKeyword('ui.prefs/game-race-pieces'), { [VALUE]: 'bold' }],
      ])
    );
    const view = boardSettings(kv);
    await Promise.resolve();
    await Promise.resolve();
    view.getByTestId('game-settings-reset').click();
    expect(
      view
        .getByTestId('race-board-coordinates-switch')
        .getAttribute('aria-checked')
    ).toBe('true');
    expect(
      view
        .getByTestId('race-board-pieces-control-classic')
        .getAttribute('aria-checked')
    ).toBe('true');
    expect(saved.get(asKeyword('ui.prefs/game-race-coordinates'))).toEqual({
      [VALUE]: true,
    });
    expect(saved.get(asKeyword('ui.prefs/game-race-pieces'))).toEqual({
      [VALUE]: 'classic',
    });
    expect(view.queryByTestId('game-settings-reset')).toBeNull();
    view.unmount();
  });
});

describe('the saved values of preferences', () => {
  test('come back from the device as the person left them', async () => {
    const { kv } = memoryKv(
      new Map<Keyword, KvRecord>([
        [asKeyword('ui.prefs/game-race-coordinates'), { [VALUE]: false }],
        [asKeyword('ui.prefs/game-race-pieces'), { [VALUE]: 'bold' }],
      ])
    );
    const view = boardSettings(kv);
    await Promise.resolve();
    await Promise.resolve();
    expect(
      view
        .getByTestId('race-board-coordinates-switch')
        .getAttribute('aria-checked')
    ).toBe('false');
    expect(
      view
        .getByTestId('race-board-pieces-control-bold')
        .getAttribute('aria-checked')
    ).toBe('true');
    view.unmount();
  });

  test('read in the game give the saved value, and the default for one never saved', async () => {
    const { kv } = memoryKv(
      new Map<Keyword, KvRecord>([
        [asKeyword('ui.prefs/game-race-pieces'), { [VALUE]: 'bold' }],
      ])
    );
    function Reader(): JSX.Element {
      const showCoordinates = coordinates.use();
      const look = pieces.use();
      return (
        <Observation testId="read">{`${String(showCoordinates())} ${look()}`}</Observation>
      );
    }
    const view = inDevice(kv, () => <Reader />);
    expect(view.getByTestId('read').textContent).toBe('true classic');
    await Promise.resolve();
    await Promise.resolve();
    expect(view.getByTestId('read').textContent).toBe('true bold');
    view.unmount();
  });

  test('a saved value that is no longer an option falls back to the default', async () => {
    const { kv } = memoryKv(
      new Map<Keyword, KvRecord>([
        [asKeyword('ui.prefs/game-race-pieces'), { [VALUE]: 'retired' }],
      ])
    );
    function Reader(): JSX.Element {
      return <Observation testId="read">{pieces.use()()}</Observation>;
    }
    const view = inDevice(kv, () => <Reader />);
    await Promise.resolve();
    await Promise.resolve();
    expect(view.getByTestId('read').textContent).toBe('classic');
    view.unmount();
  });
});

test('a synced toggle updates the board and its accessible switch together', () => {
  const { kv, saved } = memoryKv();
  const [level, setLevel] = createSignal(0);
  const pref = race.toggle('premoves', {
    title: () => 'Premoves',
    default: true,
  });
  const edits: string[] = [];
  function Reader(): JSX.Element {
    const show = pref.use();
    const defaults = useGamePreferencesReset([pref]);
    return (
      <>
        <Observation testId="read">{String(show())}</Observation>
        <GamePreferenceRows
          gameId="race"
          place={BOARD}
          preferences={[pref]}
          states={defaults.states}
        />
      </>
    );
  }
  const view = inDevice(kv, () => (
    <GameControls.Provider
      value={(key) => ({
        read: () => level() > 0,
        save: (next) => {
          edits.push(key);
          setLevel(Number(next));
        },
      })}
    >
      <Reader />
    </GameControls.Provider>
  ));
  const control = view.getByTestId('race-board-premoves-switch');
  expect(control.getAttribute('aria-checked')).toBe('false');
  expect(view.getByTestId('read').textContent).toBe('false');
  control.click();
  flush();
  expect(view.getByTestId('read').textContent).toBe('true');
  setLevel(0);
  flush();
  expect(control.getAttribute('aria-checked')).toBe('false');
  expect(edits).toEqual(['race-premoves']);
  expect(saved.has(pref.storageKey)).toBe(false);
  view.unmount();
});
