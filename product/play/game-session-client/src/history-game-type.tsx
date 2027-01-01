import { t } from '@lingui/core/macro';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { createMemo, Show } from 'solid-js';
import type {
  GameHistoryRow,
  GameHistoryScreenViewProps,
} from './game-history-screen-view';
import { byType, type GameType } from './history-filter';

export type { GameType } from './history-filter';

export function useGameType(history: GameHistoryScreenViewProps) {
  const options = createMemo(() => {
    const records = history.records;
    const types: { key: keyof typeof byType; label: string }[] = [
      { key: 'rated', label: t`Rated` },
      { key: 'human', label: t`People only` },
      { key: 'bots', label: t`With bots` },
      { key: 'local', label: t`On this device` },
      { key: 'takeback', label: t`With takebacks` },
    ];
    const choices = types.filter(
      ({ key }) =>
        key === history.controls.gameType ||
        history.hasMore?.(key) ||
        (records.some(byType[key]) && !records.every(byType[key]))
    );
    return [{ key: 'all' as const, label: t`All games` }, ...choices];
  });
  function accepts(row: GameHistoryRow) {
    const key = history.controls.gameType;
    return key === 'all' || byType[key](row);
  }
  const available = () => options().length > 1;
  const control = () => (
    <Show when={available()}>
      <Choice<GameType>
        purpose="classification"
        accessibleName={t`Filter by game type`}
        options={options()}
        value={history.controls.gameType}
        change={history.controls.onGameType}
        dataSet={{ testid: 'history-game-type' }}
      />
    </Show>
  );
  return {
    control,
    available,
    accepts,
    active: () => history.controls.gameType !== 'all',
  };
}
