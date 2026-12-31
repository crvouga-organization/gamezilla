import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import type { LanguageChoice } from '@product/app-module-shared/language';
import type { JSX } from '@solidjs/web';
import { createSignal, Show, useContext } from 'solid-js';
import { LanguageContext } from './language';

function useSaveLanguage(save: (choice: LanguageChoice) => Promise<boolean>) {
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal(false);
  const change = async (choice: LanguageChoice) => {
    setSaving(true);
    setError(false);
    try {
      setError(!(await save(choice)));
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, change };
}

export function LanguageSetting(): JSX.Element {
  const preference = useContext(LanguageContext);
  const { t } = useLingui();
  if (!preference) return null;
  const { saving, error, change } = useSaveLanguage(preference.save);
  return (
    <Collection
      scope="topic"
      title={t`Language`}
      summary={t`Settings and connection status`}
    >
      <Entry
        behavior="read"
        title={t`Use this language`}
        description={
          <Section purpose="preference">
            <Choice<LanguageChoice>
              purpose="preference"
              labelledByHeading
              accessibleName={t`Use this language`}
              value={preference.choice() ?? 'device'}
              disabled={saving() || preference.choice() === undefined}
              options={[
                {
                  key: 'device',
                  label: t`Device language`,
                  testid: 'language-device',
                },
                { key: 'en', label: t`English`, testid: 'language-en' },
                { key: 'pl', label: t`Polski`, testid: 'language-pl' },
                { key: 'ar', label: t`العربية`, testid: 'language-ar' },
              ]}
              change={(choice) => {
                void change(choice);
              }}
            />
            <Narrative purpose="annotation">{t`A machine translated Polish and Arabic. Both need review by native speakers.`}</Narrative>
            <Show when={error()}>
              <Narrative purpose="body">{t`Couldn’t save your language. Try again.`}</Narrative>
            </Show>
          </Section>
        }
      />
      <Show when={preference.failed()}>
        <Entry
          behavior="perform"
          title={t`Try downloading again`}
          description={t`Couldn’t load your language. You can still use English.`}
          whenAvailable={preference.retry}
        />
      </Show>
    </Collection>
  );
}
