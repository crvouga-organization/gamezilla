import { gameSessionWinners } from '@libs/game-session-shared-ts/game-session-outcome';
import { Plural } from '@pkgs/lingui-solid-client-ts/macro';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { createMemo } from 'solid-js';
import type { standings } from './weekly-standings';

type RankedPlayer = ReturnType<typeof standings>[number];

function distribution(player: RankedPlayer) {
  const totals = { wins: 0, sharedWins: 0, draws: 0, losses: 0 };
  for (const { game } of player.results) {
    if (game.outcome === 'draw') {
      totals.draws++;
      continue;
    }
    const winners = gameSessionWinners(game);
    if (!winners.some((side) => game[side].person === player.person))
      totals.losses++;
    else if (winners.length > 1) totals.sharedWins++;
    else totals.wins++;
  }
  return totals;
}

export function WeeklySummary(props: { player: RankedPlayer }) {
  const counts = createMemo(() => distribution(props.player));
  return (
    <Narrative purpose="metadata" testId="weekly-summary">
      <Plural value={counts().wins} one="# win" other="# wins" />
      {' · '}
      <Plural
        value={counts().sharedWins}
        one="# shared win"
        other="# shared wins"
      />
      {' · '}
      <Plural value={counts().draws} one="# draw" other="# draws" />
      {' · '}
      <Plural value={counts().losses} one="# loss" other="# losses" />
    </Narrative>
  );
}
