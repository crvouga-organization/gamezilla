import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { ThemeBanner } from '@platform/ui-semantic-client/semantic-identity';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { useAccessContent } from '@product/permissions-client/access-content';
import {
  APPEARANCE_THEMES,
  type AppearanceTheme,
} from '@product/permissions-shared/appearance-themes';
import type { JSX } from '@solidjs/web';
import { createSignal, Match, Switch } from 'solid-js';

export type SpaceThemeSettings = {
  readonly current: AppearanceTheme;
  readonly canApply: boolean;
  readonly save?: ((theme: AppearanceTheme) => Promise<void>) | undefined;
};

type PickerProps = {
  readonly spaceName: string;
  readonly settings?: SpaceThemeSettings | undefined;
};

function useThemePreview(props: PickerProps) {
  const { t } = useLingui();
  const current = () => props.settings?.current ?? 'default';
  const [preview, choose] = createSignal<AppearanceTheme>(current);
  const { theme } = useAccessContent();
  const reset = () => preview() === 'default';
  const allowed = () => reset() || props.settings?.canApply === true;
  const apply = useOperation({
    operation: async () => {
      await props.settings?.save?.(preview());
    },
    get disabled() {
      return (
        !props.settings?.save ||
        !allowed() ||
        (!reset() && preview() === current())
      );
    },
    get labels() {
      return {
        idle: reset() ? t`Reset to default` : t`Apply to space`,
        loading: t`Saving…`,
        error: t`Couldn't change the space theme`,
      };
    },
  });
  return { current, theme, allowed, apply, preview, choose };
}

export function SpaceThemePicker(props: PickerProps): JSX.Element {
  const { t } = useLingui();
  const { current, theme, allowed, apply, preview, choose } =
    useThemePreview(props);
  return (
    <Section purpose="preference">
      <Choice
        purpose="preference"
        accessibleName={t`Preview a theme`}
        value={preview()}
        disabled={apply.phase() === 'loading'}
        options={APPEARANCE_THEMES.map((key) => ({ key, label: theme(key) }))}
        change={choose}
      />
      <ThemeBanner purpose="preview" palette={preview()}>
        <Narrative purpose="body">{props.spaceName}</Narrative>
      </ThemeBanner>
      <Narrative purpose="metadata">
        {t`Current space theme: ${theme(current())}`}
      </Narrative>
      <Switch>
        <Match when={!props.settings?.save}>
          <Narrative purpose="annotation">
            <Trans>Only the host can change the space theme.</Trans>
          </Narrative>
        </Match>
        <Match when={!allowed()}>
          <Narrative purpose="annotation">
            <Trans>
              You can preview this theme, but you don't have access to apply it.
            </Trans>
          </Narrative>
        </Match>
        <Match when={allowed()}>
          <Action purpose="primary" operation={apply} />
        </Match>
      </Switch>
    </Section>
  );
}
