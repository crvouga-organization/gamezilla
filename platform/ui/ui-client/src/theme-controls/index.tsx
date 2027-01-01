import { useLingui } from '@platform/lingui-solid-client/macro';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createMemo, Match, Switch } from 'solid-js';
import { MonitorArt, MoonArt, SunArt } from '../illustration';
import { MenuRow } from '../menu-row/index';
import { SegmentedControl } from '../segmented-control/index';
import { useThemePreference } from '../theme-context/index';

export type ThemePreferenceRowProps = {
  /** Optional DOM `data-*` identifiers (`testid`, …). */
  readonly dataSet?: ComponentDataSet | undefined;
};

function AppearanceLeadingIcon(props: {
  readonly preference: 'dark' | 'light' | 'system';
}): JSX.Element {
  return (
    <Switch fallback={<MoonArt />}>
      <Match when={props.preference === 'system'}>
        <MonitorArt />
      </Match>
      <Match when={props.preference === 'light'}>
        <SunArt />
      </Match>
    </Switch>
  );
}

/**
 * `ThemePreferenceRow` -- encapsulated settings row for switching between
 * System, Light and Dark appearance directly against `ThemeProvider`.
 */
export function ThemePreferenceRow(
  props: ThemePreferenceRowProps
): JSX.Element {
  const { t } = useLingui();
  const { preference, setPreference } = useThemePreference();
  const segments = createMemo(
    () =>
      [
        { key: 'system', label: t`System` },
        { key: 'light', label: t`Light` },
        { key: 'dark', label: t`Dark` },
      ] as const
  );
  const controlTestId = (): string =>
    props.dataSet?.['testid'] !== undefined
      ? `${props.dataSet['testid']}-control`
      : 'settings-appearance-control';
  return (
    <MenuRow
      title={t`Appearance`}
      iconTone="brand"
      leading={<AppearanceLeadingIcon preference={preference()} />}
      caption={
        <SegmentedControl
          aria-label={t`Appearance`}
          segments={segments()}
          selected={preference()}
          onSelect={setPreference}
          dataSet={{ testid: controlTestId() }}
        />
      }
      dataSet={{ testid: 'settings-appearance', ...props.dataSet }}
    />
  );
}
