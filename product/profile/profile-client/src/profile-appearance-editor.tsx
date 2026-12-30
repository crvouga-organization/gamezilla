import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
  PreferenceToggle,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { ThemeBanner } from '@platform/ui-semantic-client/semantic-identity';
import { Section, Task } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { useAccessContent } from '@product/permissions-client/access-content';
import {
  APPEARANCE_THEMES,
  type AppearanceTheme,
} from '@product/permissions-shared/appearance-themes';
import type { ProfileAppearance } from '@product/profile-shared/profile-appearance';
import type { UpdateProfileAppearanceInput } from '@product/profile-shared/update-profile-appearance-mutation';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { ProfileBadge } from './profile-appearance-card';
import type { ProfileIdentity } from './profile-screen-view';
import { UserUsernameView } from './user-username-view';

export type ProfileAppearanceSettings = {
  readonly saved: ProfileAppearance;
  readonly canShowBadge: boolean;
  readonly canApplyTheme: boolean;
  readonly save: (change: UpdateProfileAppearanceInput) => Promise<void>;
};

type Controls = {
  readonly settings: ProfileAppearanceSettings;
  readonly saving: boolean;
  readonly apply: (change: UpdateProfileAppearanceInput) => void;
};

function BadgeSetting(props: Controls): JSX.Element {
  const copy = useAccessContent();
  return (
    <Show
      when={props.settings.canShowBadge || props.settings.saved.showBadge}
      fallback={
        <Entry
          behavior="read"
          title={copy.badgePreview()}
          description={copy.badgePreviewHint()}
          value={<ProfileBadge />}
        />
      }
    >
      <PreferenceToggle
        title={copy.badgeToggle()}
        description={
          props.settings.canShowBadge ? copy.badgeHint() : copy.badgeHidden()
        }
        value={props.settings.saved.showBadge}
        disabled={props.saving}
        change={(showBadge) => props.apply({ showBadge })}
        switchDataSet={{ testid: 'profile-show-badge' }}
      />
    </Show>
  );
}

function ThemeActions(
  props: Controls & {
    readonly preview: AppearanceTheme;
    readonly reset: () => void;
  }
): JSX.Element {
  const { t } = useLingui();
  const saved = () => props.settings.saved.profileTheme;
  const canApply = () =>
    props.settings.canApplyTheme &&
    props.preview !== 'default' &&
    props.preview !== saved();
  const restore = () => saved() !== 'default' && !canApply();
  return (
    <>
      <Show when={props.settings.canApplyTheme && !restore()}>
        <Action
          purpose="alternative"
          label={t`Apply theme`}
          disabled={props.saving || !canApply()}
          run={() => props.apply({ profileTheme: props.preview })}
          dataSet={{ testid: 'profile-apply-theme' }}
        />
      </Show>
      <Show when={restore()}>
        <Action
          purpose="support"
          label={t`Restore default theme`}
          disabled={props.saving}
          run={() => {
            props.reset();
            props.apply({ profileTheme: 'default' });
          }}
          dataSet={{ testid: 'profile-restore-theme' }}
        />
      </Show>
    </>
  );
}

function ThemePreview(props: {
  readonly identity: ProfileIdentity;
  readonly selection: AppearanceTheme;
  readonly showBadge: boolean;
}): JSX.Element {
  return (
    <ThemeBanner
      purpose="preview"
      palette={props.selection}
      testId="profile-theme-preview"
    >
      <Section purpose="attribute">
        <UserUsernameView
          profileId={props.identity.profileId}
          username={props.identity.username}
          isBot={props.identity.isBot}
          purpose="account"
        />
        <Show when={props.showBadge}>
          <ProfileBadge />
        </Show>
      </Section>
    </ThemeBanner>
  );
}

function ThemeSetting(
  props: Controls & { readonly identity: ProfileIdentity }
): JSX.Element {
  const { t } = useLingui();
  const [preview, setPreview] = createSignal<AppearanceTheme | null>(null);
  const saved = () => props.settings.saved.profileTheme;
  const current = () => (props.settings.canApplyTheme ? saved() : 'default');
  const theme = () => preview() ?? current();
  const { theme: label } = useAccessContent();
  return (
    <Task>
      <Section purpose="preference">
        <Choice<AppearanceTheme>
          purpose="preference"
          accessibleName={t`Preview theme`}
          value={theme()}
          options={APPEARANCE_THEMES.map((key) => ({
            key,
            label: label(key),
            testid: `profile-preview-${key}`,
          }))}
          change={setPreview}
          disabled={props.saving}
        />
        <ThemePreview
          selection={theme()}
          identity={props.identity}
          showBadge={
            props.settings.saved.showBadge && props.settings.canShowBadge
          }
        />
        <Narrative purpose="annotation">
          <Show
            when={props.settings.canApplyTheme}
            fallback={
              saved() === 'default'
                ? t`You can preview all themes. Only the default is available to apply.`
                : t`You’re using the default theme. Your saved theme will return when you have access again.`
            }
          >
            <Trans>Your profile uses {label(current())}.</Trans>
          </Show>
        </Narrative>
        <ThemeActions
          settings={props.settings}
          saving={props.saving}
          apply={props.apply}
          preview={theme()}
          reset={() => setPreview('default')}
        />
      </Section>
    </Task>
  );
}

export function ProfileAppearanceEditor(props: {
  readonly identity: ProfileIdentity;
  readonly settings: ProfileAppearanceSettings;
}): JSX.Element {
  const [saving, setSaving] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const save = async (change: UpdateProfileAppearanceInput) => {
    if (saving()) return;
    setSaving(true);
    setFailed(false);
    try {
      await props.settings.save(change);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };
  const apply = (change: UpdateProfileAppearanceInput) => void save(change);
  return (
    <Collection
      scope="topic"
      title={<Trans>Badge and theme</Trans>}
      summary={
        <Trans>
          Only people who can see your profile details can see these choices.
        </Trans>
      }
    >
      <BadgeSetting settings={props.settings} saving={saving()} apply={apply} />
      <ThemeSetting
        identity={props.identity}
        settings={props.settings}
        saving={saving()}
        apply={apply}
      />
      <Show when={failed()}>
        <Alert severity="error">
          <Trans>Couldn’t save this change. Please try again.</Trans>
        </Alert>
      </Show>
    </Collection>
  );
}
