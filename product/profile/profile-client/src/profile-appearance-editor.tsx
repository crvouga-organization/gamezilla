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
import { useMembershipName } from '@product/permissions-client/unlock-copy';
import {
  MEMBERSHIP_THEMES,
  type MembershipTheme,
} from '@product/permissions-shared/membership-themes';
import type { ProfileAppearance } from '@product/profile-shared/profile-appearance';
import type { UpdateProfileAppearanceInput } from '@product/profile-shared/update-profile-appearance-mutation';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { MembershipBadge } from './profile-appearance-card';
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
  const name = useMembershipName();
  const { t } = useLingui();
  return (
    <Show
      when={
        props.settings.canShowBadge || props.settings.saved.showMembershipBadge
      }
      fallback={
        <Entry
          behavior="read"
          title={t`Badge preview`}
          description={t`The badge stays hidden until you choose to show it.`}
          value={<MembershipBadge />}
        />
      }
    >
      <PreferenceToggle
        title={t`Show my ${name()} badge`}
        description={
          props.settings.canShowBadge
            ? t`Show the badge beside your profile details.`
            : t`Your badge is hidden. Turn this off to clear your saved choice.`
        }
        value={props.settings.saved.showMembershipBadge}
        disabled={props.saving}
        change={(showMembershipBadge) => props.apply({ showMembershipBadge })}
        switchDataSet={{ testid: 'profile-show-badge' }}
      />
    </Show>
  );
}

function ThemeActions(
  props: Controls & {
    readonly preview: MembershipTheme;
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
  readonly selection: MembershipTheme;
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
          <MembershipBadge />
        </Show>
      </Section>
    </ThemeBanner>
  );
}

function ThemeSetting(
  props: Controls & { readonly identity: ProfileIdentity }
): JSX.Element {
  const { t } = useLingui();
  const [preview, setPreview] = createSignal<MembershipTheme | null>(null);
  const saved = () => props.settings.saved.profileTheme;
  const current = () => (props.settings.canApplyTheme ? saved() : 'default');
  const theme = () => preview() ?? current();
  const label = (key: MembershipTheme) => {
    if (key === 'twilight') return t`Twilight`;
    if (key === 'aurora') return t`Aurora`;
    return t`Default`;
  };
  return (
    <Task>
      <Section purpose="preference">
        <Choice<MembershipTheme>
          purpose="preference"
          accessibleName={t`Preview theme`}
          value={theme()}
          options={MEMBERSHIP_THEMES.map((key) => ({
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
            props.settings.saved.showMembershipBadge &&
            props.settings.canShowBadge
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
