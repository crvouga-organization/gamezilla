import { plural, t } from '@lingui/core/macro';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import {
  Heading,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { ResultPractice } from '@product/how-to-play-client/lesson';
import type {
  LightCyclesCrashCause,
  LightCyclesState,
} from '@product/light-cycles-shared/light-cycles-state';
import { For, Show } from 'solid-js';
import type { LightCyclesEscape } from './light-cycles-escape';
import { EscapeReview } from './light-cycles-escape-review';
import { crashText, riderList, riderName } from './light-cycles-rider-copy';

function matchDecision(state: LightCyclesState) {
  const result = state.result;
  if (!result) return null;
  if (result.winner === 'draw') {
    const best = Math.max(...state.scores);
    const tied = state.seats.filter((_, i) => state.scores[i] === best);
    return t`After all ${state.maxRounds} rounds, ${riderList(tied)} tied for the lead.`;
  }
  const name = riderName(result.winner);
  if (result.reason === 'round limit')
    return t`After ${state.maxRounds} rounds, ${name} had the most round wins.`;
  return state.overtime
    ? t`${name} won by meeting the target of ${state.targetScore} and leading every rival by at least two.`
    : t`${name} won by reaching the target of ${state.targetScore}.`;
}

function scoreChange(state: LightCyclesState) {
  const winner = state.roundWinner;
  if (!winner || winner === 'draw') return t`No rider survived. Nobody scored.`;
  const wins = state.scores[state.seats.indexOf(winner)];
  if (!wins) return t`${riderName(winner)} was the last rider.`;
  return t`${riderName(winner)} was the last rider. Round wins increased from ${wins - 1} to ${wins}.`;
}

function drawnRounds(state: LightCyclesState) {
  const draws =
    state.round - state.scores.reduce((sum, score) => sum + score, 0);
  return plural(draws, { one: '# drawn round', other: '# drawn rounds' });
}

function crashPractice(cause: LightCyclesCrashCause) {
  switch (cause) {
    case 'wall':
      return { step: 'turn-at-the-wall', label: t`Practice turning at a wall` };
    case 'trail':
      return { step: 'chain-two-turns', label: t`Practice avoiding trails` };
    case 'contested':
      return {
        step: 'avoid-a-head-on',
        label: t`Practice avoiding a head-on crash`,
      };
    case 'retired':
      return null;
  }
}

type ScoringReviewProps = {
  state: LightCyclesState;
  testId: string;
  rider?: GameSide | undefined;
  escape?: LightCyclesEscape | undefined;
};

export function ScoringReview(props: ScoringReviewProps) {
  return (
    <Section purpose="playDetails" testId={`${props.testId}-review`}>
      <Section purpose="scoreDetails">
        <Heading purpose="section">{t`Final scoring`}</Heading>
        <Narrative purpose="body">{matchDecision(props.state)}</Narrative>
        <Section purpose="metrics">
          <For each={props.state.seats}>
            {(seat, index) => {
              const wins = () =>
                plural(props.state.scores[index()] ?? 0, {
                  one: '# win',
                  other: '# wins',
                });
              return (
                <Phrase purpose="value">{t`${riderName(seat)} · ${wins()}`}</Phrase>
              );
            }}
          </For>
          <Phrase purpose="metadata">{drawnRounds(props.state)}</Phrase>
        </Section>
      </Section>
      <Section purpose="scoreDetails">
        <Heading purpose="section">{t`Round ${props.state.round} review`}</Heading>
        <Narrative purpose="instruction">{scoreChange(props.state)}</Narrative>
        <For each={props.state.crashes}>
          {(event) => (
            <Section purpose="unit">
              <Narrative purpose="body">{crashText(event)}</Narrative>
              <Narrative purpose="metadata">
                {t`Last cell at column ${event.x + 1}, row ${event.y + 1}.`}
              </Narrative>
              <Show
                when={
                  props.escape?.seat === event.seat &&
                  props.escape.round === props.state.round &&
                  props.escape
                }
                keyed
              >
                {(review) => <EscapeReview review={review} />}
              </Show>
              <Show
                when={event.seat === props.rider && crashPractice(event.cause)}
              >
                {(drill) => (
                  <ResultPractice step={drill().step} label={drill().label} />
                )}
              </Show>
            </Section>
          )}
        </For>
      </Section>
    </Section>
  );
}
