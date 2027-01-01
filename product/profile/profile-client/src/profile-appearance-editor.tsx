import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { PreferenceToggle } from '@platform/ui-semantic-client/semantic-selection';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { Confirmation } from '@platform/ui-semantic-client/semantic-surface';
import { useAccessContent } from '@product/permissions-client/access-content';
import type { ProfileAppearance } from '@product/profile-shared/profile-appearance';
import type { UpdateProfileAppearanceInput } from '@product/profile-shared/update-profile-appearance-mutation';
import type { JSX } from '@solidjs/web';
import { createSignal, createUniqueId, Show } from 'solid-js';
import { ProfileBadge } from './profile-appearance-card';

export type ProfileAppearanceSettings = {
  readonly saved: ProfileAppearance;
  readonly canShowBadge: boolean;
  readonly canCustomizePet: boolean;
  readonly save: (change: UpdateProfileAppearanceInput) => Promise<void>;
};

type Controls = {
  readonly settings: ProfileAppearanceSettings;
  readonly saving: boolean;
  readonly apply: (change: UpdateProfileAppearanceInput) => void;
};

function HiddenBadge(props: {
  readonly chosen: boolean;
  readonly saving: boolean;
  readonly clear: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const copy = useAccessContent();
  const statusId = createUniqueId();
  return (
    <Show
      when={props.chosen}
      fallback={
        <Entry
          behavior="read"
          title={copy.badgePreview()}
          description={t`Hidden while badge access is unavailable.`}
          value={<ProfileBadge />}
        />
      }
    >
      <Entry
        behavior="read"
        title={t`Saved badge preference`}
        description={
          <Section purpose="preference">
            <Narrative purpose="annotation" update="event" id={statusId}>
              <Trans>
                Your {copy.badge} badge is hidden while access is unavailable.
              </Trans>
            </Narrative>
            <Action
              purpose="support"
              label={t`Clear saved choice`}
              describedBy={statusId}
              disabled={props.saving}
              run={props.clear}
              dataSet={{ testid: 'profile-show-badge' }}
            />
          </Section>
        }
      />
    </Show>
  );
}

function BadgeSetting(props: Controls): JSX.Element {
  const copy = useAccessContent();
  return (
    <Show
      when={props.settings.canShowBadge}
      fallback={
        <HiddenBadge
          chosen={props.settings.saved.showBadge}
          saving={props.saving}
          clear={() => props.apply({ showBadge: false })}
        />
      }
    >
      <PreferenceToggle
        title={copy.badgeToggle()}
        description={copy.badgeHint()}
        value={props.settings.saved.showBadge}
        disabled={props.saving}
        change={(showBadge) => props.apply({ showBadge })}
        switchDataSet={{ testid: 'profile-show-badge' }}
      />
    </Show>
  );
}

function ResetDinosaur(props: Pick<Controls, 'saving' | 'apply'>): JSX.Element {
  const { t } = useLingui();
  const [confirming, setConfirming] = createSignal(false);
  return (
    <>
      <Action
        purpose="support"
        opens="dialog"
        label={t`Reset to the default dinosaur`}
        disabled={props.saving}
        run={() => setConfirming(true)}
        dataSet={{ testid: 'profile-remove-pet' }}
      />
      <Confirmation
        visible={confirming()}
        consequence="destructive"
        title={<Trans>Reset your dinosaur?</Trans>}
        message={
          <Trans>
            This removes your saved look and nickname and restores the default
            avatar. You can’t undo this.
          </Trans>
        }
        confirmLabel={<Trans>Reset dinosaur</Trans>}
        cancelLabel={<Trans>Keep dinosaur</Trans>}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          props.apply({ pet: null });
        }}
      />
    </>
  );
}

export function ProfileAppearanceEditor(props: {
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
  const apply: Controls['apply'] = (change) => void save(change);
  return (
    <Collection scope="topic" title={<Trans>Profile settings</Trans>}>
      <Show when={props.settings.saved.pet}>
        <ResetDinosaur saving={saving()} apply={apply} />
      </Show>
      <BadgeSetting settings={props.settings} saving={saving()} apply={apply} />
      <Show when={failed()}>
        <Alert severity="error">
          <Trans>Couldn’t save this change. Please try again.</Trans>
        </Alert>
      </Show>
    </Collection>
  );
}
