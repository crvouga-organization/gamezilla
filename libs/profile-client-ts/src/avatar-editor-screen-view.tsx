import type { AvatarConfig } from '@libs/profile-shared-ts/avatar-config';
import { resolveAvatarSeed } from '@libs/profile-shared-ts/avatar-config';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Edit } from '@pkgs/ui-semantic-client-ts/semantic-field';
import type { Ancestor } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import {
  PortraitPreview,
  PortraitSeed,
} from '@pkgs/ui-semantic-client-ts/semantic-profile';
import {
  Related,
  Section,
  Task,
} from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Confirmation } from '@pkgs/ui-semantic-client-ts/semantic-surface';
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

export type AvatarEditorStatus = 'loading' | 'ready';

export type AvatarEditorScreenViewProps = {
  readonly status: AvatarEditorStatus;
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
  readonly onBack: () => void;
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
      <For each={fields().featureEnums}>
        {(field, index) => (
          <PortraitFeature
            field={field}
            styleKey={styleKey()}
            seed={seed()}
            options={props.editor.draft.options}
            selectedVariant={selectedVariantForField(
              field,
              props.editor.draft.options[field.key]
            )}
            triggerTestId={index() === 0 ? Handles.profileAvatarTrait : null}
            onSelect={(variant) => {
              const next = { ...props.editor.draft.options };
              if (variant === null) delete next[field.key];
              else next[field.key] = [variant];
              setOptions(next);
            }}
          />
        )}
      </For>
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
        <PortraitSeed
          testId={Handles.profileAvatarSeed}
          seed={props.editor.draft.seed}
          onSeedChange={(seed) =>
            props.editor.onDraftChange({ ...props.editor.draft, seed })
          }
          onCopy={() => props.editor.onCopySeed()}
        />
      </Section>
    </Related>
  );
}

function avatarEditorBreadcrumbs(
  props: Pick<AvatarEditorScreenViewProps, 'onBack'>
): readonly Ancestor[] {
  return [
    {
      name: <Trans>Profile</Trans>,
      href: '/profile',
      onClick: () => props.onBack(),
    },
    { name: <Trans>Avatar</Trans> },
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
  const breadcrumbs = () => avatarEditorBreadcrumbs(props);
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
