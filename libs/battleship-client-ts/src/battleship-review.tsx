import { cellLabel } from '@libs/battleship-shared-ts/battleship-board';
import {
  type BattleshipPosition,
  type BattleshipSide,
  otherSide,
  parseRound,
  type Shot,
} from '@libs/battleship-shared-ts/battleship-position';
import { shotBreakdown } from '@libs/battleship-shared-ts/battleship-review';
import { plural, t } from '@lingui/core/macro';
import { TWO_PLAYER_SIDES } from '@pkgs/turn-game-shared-ts/game-rules';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Heading,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { shipName, sideName } from './battleship-copy';
import { roundName } from './battleship-target-grid';

function FleetShots(props: { side: BattleshipSide; shots: readonly Shot[] }) {
  const stats = createMemo(() => shotBreakdown(props.shots));
  const heading = () => {
    const name = sideName(props.side);
    const rate = stats().hitRate;
    return rate === null ? name : t`${name} · ${rate}% hit rate`;
  };
  const totals = () => {
    const { hits, misses, sunk } = stats();
    const hitCount = plural(hits, { one: '# hit', other: '# hits' });
    const missCount = plural(misses, { one: '# miss', other: '# misses' });
    return t`${hitCount} · ${missCount} · ${sunk.length} sunk`;
  };
  return (
    <Section purpose="sequence">
      <Heading purpose="section">{heading()}</Heading>
      <Narrative purpose="body">
        {stats().total ? totals() : t`No shots fired`}
      </Narrative>
      <Show when={stats().sunk.length > 0}>
        <Narrative purpose="metadata">
          {stats().sunk.map(shipName).join(', ')}
        </Narrative>
      </Show>
    </Section>
  );
}

function outcome(shot: Shot) {
  const at = cellLabel(shot.cell);
  if (shot.ship) return t`${at} sank the ${shipName(shot.ship)}`;
  return shot.outcome === 'hit' ? t`${at} hit` : t`${at} miss`;
}

function latestRound(battle: BattleshipPosition) {
  const round = parseRound(battle.actions.at(-1) ?? '');
  if (!round) return null;
  const shooter = sideName(battle.lastMover ?? otherSide(battle.turn));
  const name = roundName(round.round);
  const results = round.shots.map(outcome).join(' · ');
  return t`Round ${battle.actions.length} · ${shooter} · ${name} · ${results}`;
}

export function ShotReview(props: {
  battle: BattleshipPosition;
  testId: string;
}) {
  const [open, setOpen] = createSignal(false);
  return (
    <Section purpose="playDetails">
      <Action
        task="review"
        purpose="alternative"
        opens="dialog"
        label={t`Review shots`}
        run={() => setOpen(true)}
        dataSet={{ testid: `${props.testId}-review-shots` }}
      />
      <Surface
        purpose="review"
        visible={open()}
        onClose={() => setOpen(false)}
        title={t`Shot comparison`}
        closeDataSet={{ testid: `${props.testId}-review-close` }}
      >
        <Section purpose="description">
          <For each={TWO_PLAYER_SIDES}>
            {(side) => (
              <FleetShots side={side} shots={props.battle.shots[side]} />
            )}
          </For>
          <Narrative purpose="metadata">
            {t`Each targeted square counts once. A shot that sinks a ship counts as a hit.`}
          </Narrative>
          <Narrative purpose="instruction" update="event">
            {latestRound(props.battle)}
          </Narrative>
        </Section>
      </Surface>
    </Section>
  );
}
