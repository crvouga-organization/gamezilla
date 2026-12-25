import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Field,
  ResponseField,
} from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import {
  CONTENT_DIFFICULTIES,
  type ContentBody,
  listedDifficulty,
} from '@product/game-puzzle-shared/content-types';
import type { JSX } from '@solidjs/web';

function difficultyOptions(labels: Readonly<Record<string, string>>) {
  return ['', ...CONTENT_DIFFICULTIES].map((value) => ({
    key: value,
    label: labels[value] ?? value,
    testid: `content-difficulty-${value}`,
  }));
}

export function ContentDraftMetadata(props: {
  body: ContentBody;
  disabled: boolean;
  onChange: (body: ContentBody) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="form">
      <Field
        meaning="text"
        label={t`Title`}
        placeholder={t`Name it`}
        help={t`Solvers see this name. Needed to publish.`}
        value={props.body.title}
        limit={160}
        disabled={props.disabled}
        onEdit={(title) => props.onChange({ ...props.body, title })}
        dataSet={{ testid: 'content-title' }}
      />
      <ResponseField
        label={t`Description`}
        meaning="description"
        value={props.body.description}
        placeholder={t`What it asks, in a sentence`}
        help={t`Optional. Shown with the title.`}
        limit={4_000}
        disabled={props.disabled}
        onEdit={(description) => props.onChange({ ...props.body, description })}
        testId="content-description"
      />
      <Choice
        purpose="classification"
        label={t`Difficulty (optional)`}
        value={listedDifficulty(props.body.difficulty)}
        options={difficultyOptions({
          '': t`Not specified`,
          Beginner: t`Beginner`,
          Easy: t`Easy`,
          Medium: t`Medium`,
          Hard: t`Hard`,
          Expert: t`Expert`,
          Master: t`Master`,
        })}
        disabled={props.disabled}
        change={(difficulty) => props.onChange({ ...props.body, difficulty })}
        dataSet={{ testid: 'content-difficulty' }}
      />
    </Section>
  );
}
