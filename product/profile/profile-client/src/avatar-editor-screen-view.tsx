import type { LocalizedString } from '@platform/i18n-shared/localized-string';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Edit, Field } from '@platform/ui-semantic-client/semantic-field';
import { useOptionalRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { Ancestor } from '@platform/ui-semantic-client/semantic-page';
import { Section, Task } from '@platform/ui-semantic-client/semantic-section';
import { PreferenceToggle } from '@platform/ui-semantic-client/semantic-selection';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { Confirmation } from '@platform/ui-semantic-client/semantic-surface';
import {
  DinosaurDesigner,
  useAccessContent,
} from '@product/permissions-client/access-content';
import type { ProfilePet } from '@product/profile-shared/profile-appearance';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import type { AvatarDestination } from './use-leave-profile-editor';

export type AvatarEditorScreenViewProps = {
  status: 'ready' | 'loading';
  fromProfile: boolean;
  draft: ProfilePet;
  editable: boolean;
  canSave: boolean;
  canReset: boolean;
  canUndo: boolean;
  canRedo: boolean;
  confirmingDiscard: boolean;
  nameError?: LocalizedString | undefined;
  notice?: JSX.Element;
  onDraftChange: (draft: ProfilePet) => void;
  onUndo: () => void;
  onRedo: () => void;
  onReset: () => void;
  onBack: (destination?: AvatarDestination) => void;
  onConfirmDiscard: () => void;
  onKeepEditing: () => void;
  onSave: () => Promise<void>;
};

type StudioProps = {
  editor: AvatarEditorScreenViewProps;
  saving: boolean;
};

function DraftTools(props: StudioProps): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="identity">
      <Action
        purpose="support"
        label={t`Undo`}
        run={() => props.editor.onUndo()}
        disabled={props.saving || !props.editor.canUndo}
        dataSet={{ testid: 'pet-undo' }}
      />
      <Action
        purpose="support"
        label={t`Redo`}
        run={() => props.editor.onRedo()}
        disabled={props.saving || !props.editor.canRedo}
        dataSet={{ testid: 'pet-redo' }}
      />
      <Action
        purpose="support"
        label={t`Start over`}
        run={() => props.editor.onReset()}
        disabled={props.saving || !props.editor.canReset}
        dataSet={{ testid: 'pet-reset' }}
      />
    </Section>
  );
}

function PetIdentity(props: StudioProps): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="preference">
      <Field
        meaning="proper-name"
        label={<Trans>Dinosaur name</Trans>}
        disabled={props.saving}
        limit={20}
        value={props.editor.draft.name}
        onEdit={(name) =>
          props.editor.onDraftChange({ ...props.editor.draft, name })
        }
        error={props.editor.nameError}
        dataSet={{ testid: 'profile-pet-name' }}
      />
      <PreferenceToggle
        title={t`Use this dinosaur as my public avatar`}
        description={t`People will see this look beside your name across the app until you reset it, even if support ends. Profile privacy controls who can see its nickname.`}
        value={props.editor.draft.shared}
        disabled={props.saving}
        change={(shared) =>
          props.editor.onDraftChange({ ...props.editor.draft, shared })
        }
        switchDataSet={{ testid: 'profile-share-pet' }}
      />
    </Section>
  );
}

function GuestPreview(): JSX.Element {
  const copy = useAccessContent();
  return (
    <Section purpose="preference">
      <Narrative purpose="body">
        <Trans>
          Try every look for free. With {copy.name}, you can save your own
          dinosaur. Everyone plays the same games without ads.
        </Trans>
      </Narrative>
    </Section>
  );
}

function Studio(props: StudioProps): JSX.Element {
  return (
    <Task>
      <Section purpose="preference">
        <DinosaurDesigner
          name={props.editor.draft.name}
          disabled={props.saving}
          look={props.editor.draft.look}
          change={(look) =>
            props.editor.onDraftChange({ ...props.editor.draft, look })
          }
          tools={<DraftTools editor={props.editor} saving={props.saving} />}
          studioDetails={() => (
            <Show when={props.editor.editable} fallback={<GuestPreview />}>
              <PetIdentity editor={props.editor} saving={props.saving} />
            </Show>
          )}
        />
        {props.editor.notice}
      </Section>
    </Task>
  );
}

function trail(p: AvatarEditorScreenViewProps): readonly Ancestor[] {
  const home = {
    name: <Trans>Profile</Trans>,
    href: '/profile',
    onClick: () => p.onBack('/profile'),
  };
  const studio = { name: <Trans>Dinosaur studio</Trans> };
  return p.fromProfile
    ? [home, studio]
    : [
        home,
        {
          name: <Trans>Edit profile</Trans>,
          href: '/profile/edit',
          onClick: () => p.onBack('/profile/edit'),
        },
        studio,
      ];
}

function DiscardPrompt(props: {
  editor: AvatarEditorScreenViewProps;
}): JSX.Element {
  return (
    <Confirmation
      consequence="destructive"
      visible={props.editor.confirmingDiscard}
      title={<Trans>Discard changes?</Trans>}
      message={<Trans>You’ll lose your unsaved dinosaur changes.</Trans>}
      confirmLabel={<Trans>Discard changes</Trans>}
      cancelLabel={<Trans>Keep editing</Trans>}
      onConfirm={() => props.editor.onConfirmDiscard()}
      onCancel={() => props.editor.onKeepEditing()}
      confirmDataSet={{ testid: Handles.profileAvatarDiscardConfirm }}
      cancelDataSet={{ testid: Handles.profileAvatarDiscardKeep }}
    />
  );
}
function useStudioSave(p: AvatarEditorScreenViewProps) {
  const router = useOptionalRouter();
  const [saving, setSaving] = createSignal(false);
  const save = async () => {
    setSaving(true);
    try {
      await p.onSave();
    } finally {
      setSaving(false);
    }
  };
  return {
    saving,
    allowed: () => p.status === 'ready' && (p.editable ? p.canSave : !!router),
    run: () => {
      if (p.editable) return save();
      router?.push('/more/billing');
      return Promise.resolve('handled' as const);
    },
  };
}

/**
 * Presents the dinosaur studio for a draft supplied by the caller. Everyone
 * can preview a look. The caller controls editing, save eligibility and
 * navigation away from unsaved changes. The draft owns the live preview
 * so switching between compact and wide forms keeps its controls intact.
 */
export function AvatarEditorScreenView(
  p: AvatarEditorScreenViewProps
): JSX.Element {
  const { t } = useLingui();
  const save = useStudioSave(p);
  const copy = useAccessContent();
  const studio = (
    <Show when={p.status === 'ready'} fallback={<Loading scope="preview" />}>
      <Studio editor={p} saving={save.saving()} />
    </Show>
  );
  return (
    <>
      <DiscardPrompt editor={p} />
      <Edit
        subject="portrait"
        route="avatar-editor"
        reading={p.status === 'loading'}
        trail={trail(p)}
        cancel={{
          label: <Trans>Close</Trans>,
          run: () => p.onBack(),
          dataSet: { testid: Handles.profileAvatarCancel },
        }}
        save={{
          label: p.editable ? (
            p.draft.shared ? (
              <Trans>Save as public avatar</Trans>
            ) : (
              <Trans>Save privately</Trans>
            )
          ) : (
            <Trans>Explore {copy.name}</Trans>
          ),
          pending: p.editable ? (
            <Trans>Saving…</Trans>
          ) : (
            <Trans>Opening…</Trans>
          ),
          success: t`Saved`,
          failure: t`Couldn’t save your dinosaur`,
          run: save.run,
          get allowed() {
            return save.allowed();
          },
          dataSet: { testid: Handles.profileAvatarSave },
        }}
      >
        {studio}
      </Edit>
    </>
  );
}
