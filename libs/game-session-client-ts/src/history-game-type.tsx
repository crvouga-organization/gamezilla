import { t } from '@lingui/core/macro';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { createMemo, Show } from 'solid-js';
import type {
  GameHistoryRow,
  GameHistoryScreenViewProps,
} from './game-history-screen-view';
import { validDelta } from './history-ratings';

const byType = {
  rated: (row: GameHistoryRow) =>
    row.matched === true &&
    validDelta(row.ratingChange) &&
    row.outcome !== 'cancelled',
  human: (row: GameHistoryRow) =>
    row.players.length > 0 && row.players.every((player) => !player.bot),
  bots: (row: GameHistoryRow) => row.players.some((player) => player.bot),
  local: (row: GameHistoryRow) => row.players.some((player) => player.local),
  takeback: (row: GameHistoryRow) => row.rewound === true,
};

export type GameType = keyof typeof byType | 'all';

export function useGameType(history: () => GameHistoryScreenViewProps) {
  const options = createMemo(() => {
    const records = history().records;
    const types: { key: keyof typeof byType; label: string }[] = [
      { key: 'rated', label: t`Rated` },
      { key: 'human', label: t`People only` },
      { key: 'bots', label: t`With bots` },
      { key: 'local', label: t`On this device` },
      { key: 'takeback', label: t`With takebacks` },
    ];
    const choices = types.filter(
      ({ key }) =>
        key === history().controls.gameType ||
        (records.some(byType[key]) && !records.every(byType[key]))
    );
    return [{ key: 'all' as const, label: t`All games` }, ...choices];
  });
  function accepts(row: GameHistoryRow) {
    const key = history().controls.gameType;
    return key === 'all' || byType[key](row);
  }
  const control = () => (
    <Show when={options().length > 1}>
      <Choice<GameType>
        purpose="classification"
        accessibleName={t`Filter by game type`}
        options={options()}
        value={history().controls.gameType}
        change={(value) => history().controls.onGameType(value)}
        dataSet={{ testid: 'history-game-type' }}
      />
    </Show>
  );
  return {
    control,
    accepts,
    active: () => history().controls.gameType !== 'all',
  };
}
