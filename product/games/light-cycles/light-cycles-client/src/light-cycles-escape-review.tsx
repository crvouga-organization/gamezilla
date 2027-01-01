import { t } from '@lingui/core/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { createSignal, For } from 'solid-js';
import type { LightCyclesEscape } from './light-cycles-escape';
import { directionText } from './light-cycles-view';

type Choice = LightCyclesEscape['alternatives'][number];

function decision(review: LightCyclesEscape) {
  const { x, y, heading } = review.from;
  const tried = directionText(review.attempted);
  return heading === review.attempted
    ? t`At column ${x + 1}, row ${y + 1}, you kept going ${tried}.`
    : t`At column ${x + 1}, row ${y + 1}, you tried to turn from ${directionText(heading)} to ${tried}.`;
}

function result(turn: Choice) {
  const direction = directionText(turn.heading);
  switch (turn.crash) {
    case null:
      return t`Going ${direction} would have kept you riding for that step at column ${turn.x + 1}, row ${turn.y + 1}.`;
    case 'wall':
      return t`Going ${direction}, you would have hit a wall.`;
    case 'trail':
      return t`Going ${direction}, you would have hit a trail.`;
    case 'contested':
      return t`Going ${direction}, you and another rider would have entered the same cell at once.`;
    case 'retired':
      return null;
  }
}

export function EscapeReview(props: { review: LightCyclesEscape }) {
  const [choice, select] = createSignal<Choice | undefined>(undefined);
  const feedback = () => {
    const selected = choice();
    if (!selected) return t`Try one step. Only your direction changes.`;
    const outcome = result(selected);
    return props.review.alternatives.every((turn) => turn.crash)
      ? t`${outcome} No legal direction would have avoided a crash on that step.`
      : outcome;
  };
  return (
    <Details purpose="alternatives" title={t`Could I have escaped?`}>
      <Section purpose="unit">
        <Narrative purpose="body">{decision(props.review)}</Narrative>
        <Section purpose="alternativeActions" name={t`Try another direction`}>
          <For each={props.review.alternatives}>
            {(turn) => (
              <Action
                purpose="alternative"
                scope="choice"
                label={t`Go ${directionText(turn.heading)}`}
                selected={choice() === turn}
                run={() => select(turn)}
              />
            )}
          </For>
        </Section>
        <Narrative
          purpose="instruction"
          update="event"
          meaning={choice()?.crash === null ? 'success' : undefined}
        >
          {feedback()}
        </Narrative>
      </Section>
    </Details>
  );
}
