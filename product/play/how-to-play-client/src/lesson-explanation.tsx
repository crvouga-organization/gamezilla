import { useLingui } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { LessonStep } from './lesson';

export function LessonExplanation(props: {
  readonly step: LessonStep;
  readonly complete: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const detail = () => props.step.explanation?.();
  return (
    <Section purpose="instruction" dataSet={{ testid: 'practice-explanation' }}>
      <Narrative purpose="metadata">
        {props.complete ? t`What you learned` : t`How it works`}
      </Narrative>
      <Narrative purpose="instruction">{props.step.objective()}</Narrative>
      <Show when={detail()}>
        {(text) => <Narrative purpose="body">{text()}</Narrative>}
      </Show>
      <Show when={props.complete}>
        <Narrative
          purpose="explanation"
          dataSet={{ testid: 'practice-takeaway' }}
        >
          {props.step.success()}
        </Narrative>
      </Show>
    </Section>
  );
}
