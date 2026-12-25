import { Plural } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { RESULT_POINTS } from '@product/game-session-shared/competition-results';
import { createMemo } from 'solid-js';
import type { standings } from './weekly-standings';

type RankedPlayer = ReturnType<typeof standings>[number];

function distribution(player: RankedPlayer) {
  const totals = { wins: 0, sharedWins: 0, draws: 0, losses: 0 };
  for (const { points } of player.results) {
    if (points === RESULT_POINTS.win) totals.wins++;
    else if (points === RESULT_POINTS.sharedWin) totals.sharedWins++;
    else if (points === RESULT_POINTS.draw) totals.draws++;
    else totals.losses++;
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
