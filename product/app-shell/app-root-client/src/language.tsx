import type { Messages } from '@lingui/core';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/runtime';
import {
  type LanguagePreference,
  LanguagePreferenceSlot,
} from '@product/app-module-client/client';
import type {
  Language,
  LanguageChoice,
} from '@product/app-module-shared/language';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  createSignal,
  Loading,
  untrack,
  useContext,
} from 'solid-js';
import { useDeviceLanguages } from './wall-languages';

export function resolveLanguage(
  choice: LanguageChoice,
  device: readonly string[]
): Language {
  if (choice !== 'device') return choice;
  for (const tag of device) {
    const language = tag.split('-')[0]?.toLowerCase();
    if (language === 'en' || language === 'pl' || language === 'ar')
      return language;
  }
  return 'en';
}

async function catalogue(locale: Language): Promise<Messages> {
  if (locale === 'pl')
    return (await import('@product/app-root-shared/language-catalogue-pl'))
      .machineDraft;
  if (locale === 'ar')
    return (await import('@product/app-root-shared/language-catalogue-ar'))
      .machineDraft;
  return {};
}

type LanguageSettings = LanguagePreference & {
  readonly failed: Accessor<boolean>;
  readonly retry: () => void;
};

export const LanguageContext = createContext<LanguageSettings | null>(null);

type LanguageScopeProps = {
  readonly active?: boolean;
  readonly children: JSX.Element;
};

function SavedLanguage(props: {
  readonly preference: LanguagePreference;
  readonly arrived: (preference: LanguagePreference) => void;
}): JSX.Element {
  createSteadyEffect(
    () => props.preference,
    (preference) => {
      props.arrived(preference);
    }
  );
  return null;
}

/** Limit the locale and direction to translated pages during migration. */
export function LanguageScope(props: LanguageScopeProps): JSX.Element {
  const Source = useContext(LanguagePreferenceSlot);
  const [saved, setSaved] = createSignal<LanguagePreference | null>(null);
  if (!Source) return activateLanguage(props);
  const preference: LanguagePreference = {
    choice: () => saved()?.choice(),
    save: async (choice) => (await saved()?.save(choice)) ?? false,
  };
  return (
    <>
      {activateLanguage(props, preference)}
      <Loading fallback={null}>
        <Source>
          {(found) => (
            <SavedLanguage
              preference={found}
              arrived={(next) => setSaved(() => next)}
            />
          )}
        </Source>
      </Loading>
    </>
  );
}

function activateLanguage(
  props: LanguageScopeProps,
  preference?: LanguagePreference
): JSX.Element {
  const runtime = useLingui();
  const instance = untrack(runtime.i18n);
  const [failed, setFailed] = createSignal(false);
  const [attempt, setAttempt] = createSignal(0);
  const deviceLanguages = useDeviceLanguages();
  const desired = createMemo(() => {
    if (props.active === false) return undefined;
    const choice = preference ? preference.choice() : 'device';
    if (choice === undefined) return undefined;
    return resolveLanguage(choice, deviceLanguages());
  });
  createSteadyEffect(
    () => ({ locale: desired(), attempt: attempt() }),
    ({ locale }) => {
      if (locale === undefined) return;
      let current = true;
      setFailed(false);
      const activate = (language: Language, messages: Messages) => {
        if (!current) return;
        instance.loadAndActivate({ locale: language, messages });
      };
      void catalogue(locale).then(
        (messages) => activate(locale, messages),
        () => {
          if (!current) return;
          activate('en', {});
          setFailed(true);
        }
      );
      return () => {
        current = false;
        instance.loadAndActivate({ locale: 'en', messages: {} });
      };
    }
  );
  const settings = preference && {
    ...preference,
    failed,
    retry: () => setAttempt((n) => n + 1),
  };
  return (
    <LanguageContext value={settings ?? null}>{props.children}</LanguageContext>
  );
}
