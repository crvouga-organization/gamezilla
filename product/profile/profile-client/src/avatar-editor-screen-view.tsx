import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Edit } from '@platform/ui-semantic-client/semantic-field';
import type { Ancestor } from '@platform/ui-semantic-client/semantic-page';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import {
  PortraitPreview,
  PortraitSeed,
} from '@platform/ui-semantic-client/semantic-profile';
import {
  Related,
  Section,
  Supplementary,
  Task,
} from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { Confirmation } from '@platform/ui-semantic-client/semantic-surface';
import type { AvatarConfig } from '@product/profile-shared/avatar-config';
import { resolveAvatarSeed } from '@product/profile-shared/avatar-config';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import { avatarEditorFields, avatarStyleKey } from './avatar-editor-fields';
import {
  BackgroundChoice,
  PortraitFeature,
  PortraitStyle,
} from './avatar-editor-pickers';
import { avatarStyle, avatarStyleSettled } from './avatar-style';
import { selectedVariantForField } from './option-helpers';
import { ProfileDiceBearAvatar } from './public-profile-dicebear-avatar';
import type { AvatarDestination } from './use-leave-profile-editor';

type AvatarEditorStatus = 'loading' | 'ready';

export type AvatarEditorScreenViewProps = {
  readonly status: AvatarEditorStatus;
  readonly fromProfile?: boolean | undefined;
  /** The look being edited; starts as the saved avatar. */
  readonly draft: AvatarConfig;
  /** The profile (or device) id a blank seed falls back to. */
  readonly seedFallback: string;
  /** The draft differs from the saved avatar and there is a profile to save to. */
  readonly canSave: boolean;
  /** Leaving with unsaved changes asks first. */
  readonly confirmingDiscard: boolean;
  /** Inline notice for a refused avatar change, under the preview. */
  readonly notice?: JSX.Element;
  readonly onDraftChange: (draft: AvatarConfig) => void;
  readonly onRandomizeSeed: () => void;
  readonly onCopySeed: () => void;
  /** Breadcrumb and Cancel: leaves, or asks first when the draft is dirty. */
  readonly onBack: (destination?: AvatarDestination) => void;
  readonly onConfirmDiscard: () => void;
  readonly onKeepEditing: () => void;
  /** Saves the draft; rejects when the change is refused. */
  readonly onSave: () => Promise<void>;
};

function EditorLoading(props: {
  breadcrumbs: readonly Ancestor[];
}): JSX.Element {
  return (
    <Page purpose="editor" route="avatar-editor" trail={props.breadcrumbs}>
      <Related relationship="settings">
        <Task>
          <PortraitPreview>
            <Loading scope="preview" />
          </PortraitPreview>
        </Task>
      </Related>
    </Page>
  );
}

function TraitPickers(props: {
  readonly fields: readonly ReturnType<
    typeof avatarEditorFields
  >['featureEnums'][number][];
  readonly styleKey: ReturnType<typeof avatarStyleKey>;
  readonly seed: string;
  readonly options: Record<string, unknown>;
  readonly onOptionsChange: (options: Record<string, unknown>) => void;
}): JSX.Element {
  return (
    <Show when={props.fields.length > 0}>
      <Supplementary subject="traits">
        <Related relationship="attributes">
          <For each={props.fields}>
            {(field, index) => (
              <PortraitFeature
                field={field}
                styleKey={props.styleKey}
                seed={props.seed}
                options={props.options}
                selectedVariant={selectedVariantForField(
                  field,
                  props.options[field.key]
                )}
                triggerTestId={
                  index() === 0 ? Handles.profileAvatarTrait : null
                }
                onSelect={(variant) => {
                  const next = { ...props.options };
                  if (variant === null) delete next[field.key];
                  else next[field.key] = [variant];
                  props.onOptionsChange(next);
                }}
              />
            )}
          </For>
        </Related>
      </Supplementary>
    </Show>
  );
}

function StyleAndTraits(props: {
  readonly editor: Pick<
    AvatarEditorScreenViewProps,
    'draft' | 'seedFallback' | 'onDraftChange'
  >;
}): JSX.Element {
  const styleKey = createMemo(() => avatarStyleKey(props.editor.draft));
  const fields = createMemo(() => avatarEditorFields(avatarStyle(styleKey())));
  const seed = () =>
    props.editor.draft.seed.trim() || props.editor.seedFallback;
  const setOptions = (options: Record<string, unknown>) =>
    props.editor.onDraftChange({ ...props.editor.draft, options });
  return (
    <>
      <PortraitStyle
        styleKey={styleKey()}
        seed={seed()}
        onChange={(key) =>
          props.editor.onDraftChange({
            ...props.editor.draft,
            style: key,
            options: {},
          })
        }
      />
      <TraitPickers
        fields={fields().featureEnums}
        styleKey={styleKey()}
        seed={seed()}
        options={props.editor.draft.options}
        onOptionsChange={setOptions}
      />
      <For each={fields().colorFields}>
        {(field) => (
          <BackgroundChoice
            field={field}
            options={props.editor.draft.options}
            onOptionsChange={setOptions}
          />
        )}
      </For>
    </>
  );
}

function EditorContent(props: {
  readonly editor: AvatarEditorScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  const heroConfig = createMemo<AvatarConfig>(() => ({
    style: avatarStyleKey(props.editor.draft),
    seed: resolveAvatarSeed(props.editor.draft, props.editor.seedFallback),
    options: props.editor.draft.options,
  }));
  return (
    <Related relationship="settings">
      <Task>
        <PortraitPreview>
          <ProfileDiceBearAvatar
            config={heroConfig()}
            fallbackSeed={props.editor.seedFallback}
            purpose="editor"
          />
        </PortraitPreview>
        <Action
          scope="step"
          purpose="alternative"
          label={t`Shuffle`}
          name={t`Shuffle for a new look`}
          task="shuffle"
          run={() => props.editor.onRandomizeSeed()}
          dataSet={{ testid: 'profile-avatar-shuffle' }}
        />
        {props.editor.notice}
      </Task>
      <Section purpose="form">
        <StyleAndTraits editor={props.editor} />
        <Supplementary subject="seed">
          <PortraitSeed
            testId={Handles.profileAvatarSeed}
            seed={props.editor.draft.seed}
            onSeedChange={(seed) =>
              props.editor.onDraftChange({ ...props.editor.draft, seed })
            }
            onCopy={() => props.editor.onCopySeed()}
          />
        </Supplementary>
      </Section>
    </Related>
  );
}

function avatarEditorBreadcrumbs(
  fromProfile: AvatarEditorScreenViewProps['fromProfile'],
  onBack: AvatarEditorScreenViewProps['onBack']
): readonly Ancestor[] {
  const profile = {
    name: <Trans>Profile</Trans>,
    href: '/profile',
    onClick: () => onBack('/profile'),
  };
  const avatar = { name: <Trans>Avatar</Trans> };
  if (fromProfile) return [profile, avatar];
  return [
    profile,
    {
      name: <Trans>Edit profile</Trans>,
      href: '/profile/edit',
      onClick: () => onBack('/profile/edit'),
    },
    avatar,
  ];
}

/**
 * `/profile/avatar`, presentational: the avatar preview with Shuffle for a
 * new look under it, the style, trait and background pickers, the seed that
 * names the look last, Save / Cancel and the discard confirmation.
 * `AvatarEditorScreen` owns the draft and the save mutation.
 */
export function AvatarEditorScreenView(
  props: AvatarEditorScreenViewProps
): JSX.Element {
  const { t } = useLingui();
  const breadcrumbs = createMemo(() =>
    avatarEditorBreadcrumbs(props.fromProfile, props.onBack)
  );
  const opened = createMemo<boolean>(
    (was) =>
      was === true ||
      (props.status === 'ready' &&
        avatarStyleSettled(avatarStyleKey(props.draft)))
  );
  return (
    <>
      <Confirmation
        consequence="destructive"
        visible={props.confirmingDiscard}
        title={<Trans>Discard changes?</Trans>}
        message={
          <Trans>Your avatar changes are not saved and will be lost.</Trans>
        }
        confirmLabel={<Trans>Discard changes</Trans>}
        cancelLabel={<Trans>Keep editing</Trans>}
        onConfirm={() => props.onConfirmDiscard()}
        onCancel={() => props.onKeepEditing()}
        confirmDataSet={{ testid: Handles.profileAvatarDiscardConfirm }}
        cancelDataSet={{ testid: Handles.profileAvatarDiscardKeep }}
      />
      <Show
        when={opened()}
        fallback={<EditorLoading breadcrumbs={breadcrumbs()} />}
      >
        <Edit
          subject="portrait"
          route="avatar-editor"
          trail={breadcrumbs()}
          cancel={{
            label: <Trans>Cancel</Trans>,
            run: () => props.onBack(),
            dataSet: { testid: Handles.profileAvatarCancel },
          }}
          save={{
            label: <Trans>Save</Trans>,
            pending: <Trans>Saving…</Trans>,
            success: t`Saved`,
            failure: t`Couldn't save`,
            run: () => props.onSave(),
            get allowed() {
              return props.canSave;
            },
            dataSet: { testid: Handles.profileAvatarSave },
          }}
        >
          <EditorContent editor={props} />
        </Edit>
      </Show>
    </>
  );
}
