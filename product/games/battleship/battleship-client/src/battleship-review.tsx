import { plural, t } from '@lingui/core/macro';
import { TWO_PLAYER_SIDES } from '@platform/turn-game-shared/game-rules';
import {
  Action,
  type Continuation,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { cellLabel } from '@product/battleship-shared/battleship-grid';
import type {
  BattleshipPosition,
  BattleshipSide,
  Shot,
} from '@product/battleship-shared/battleship-position';
import {
  type Launch,
  lastRound,
  shotBreakdown,
} from '@product/battleship-shared/battleship-review';
import { parseRound } from '@product/battleship-shared/shot-codec';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { shipName, sideName } from './battleship-copy';
import { roundName } from './battleship-target-grid';

export function ShotNavigation(props: {
  currentShot: number;
  total: number;
  seek: (index: number) => void;
}) {
  const previous = useContinuation({ reveal: true });
  const next = useContinuation({ reveal: true });
  const seek = (index: number, focus?: Continuation) => {
    props.seek(Math.max(0, Math.min(props.total, index)));
    focus?.resume();
  };
  return (
    <>
      <Action
        purpose="alternative"
        label={t`First shot`}
        disabled={props.currentShot <= 1}
        run={() => seek(1, next)}
      />
      <Action
        purpose="alternative"
        label={t`Previous shot`}
        disabled={props.currentShot === 0}
        continuation={previous}
        run={() =>
          seek(
            props.currentShot - 1,
            props.currentShot === 1 ? next : undefined
          )
        }
      />
      <Action
        purpose="alternative"
        label={t`Next shot`}
        disabled={props.currentShot === props.total}
        continuation={next}
        run={() =>
          seek(
            props.currentShot + 1,
            props.currentShot + 1 === props.total ? previous : undefined
          )
        }
      />
      <Action
        purpose="alternative"
        label={t`Final position`}
        disabled={props.currentShot === props.total}
        run={() => seek(props.total, previous)}
      />
    </>
  );
}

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

type Comparison = {
  readonly battle: BattleshipPosition;
  readonly through: readonly Launch[] | null;
};

function shownRound({ battle, through }: Comparison) {
  if (!through) {
    const last = lastRound(battle);
    return last && { ...last, number: battle.actions.length };
  }
  const latest = through.at(-1);
  if (!latest) return null;
  const action = battle.actions[latest.roundIndex];
  const round = action && parseRound(action);
  if (!round) return null;
  return {
    number: latest.roundIndex + 1,
    shooter: latest.side,
    round: round.round,
    shots: through
      .filter((entry) => entry.roundIndex === latest.roundIndex)
      .map((entry) => entry.shot),
  };
}

function latestRound(comparison: Comparison) {
  const round = shownRound(comparison);
  if (!round) return t`Before the first shot`;
  const shooter = sideName(round.shooter);
  const name = roundName(round.round);
  const results = round.shots.map(outcome).join(' · ');
  return t`Round ${round.number} · ${shooter} · ${name} · ${results}`;
}

export function ShotReview(props: Comparison & { readonly testId: string }) {
  const [open, setOpen] = createSignal(false);
  return (
    <>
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
            {latestRound(props)}
          </Narrative>
        </Section>
      </Surface>
    </>
  );
}
