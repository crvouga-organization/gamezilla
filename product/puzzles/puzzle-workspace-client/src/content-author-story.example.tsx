import { contentBuilderStanding } from '@product/puzzle-publication-client/content-builder-standing';
import {
  ContentPublicationControlsView,
  type ContentPublicationControlsViewProps,
} from '@product/puzzle-publication-client/content-publication-controls-view';
import { ContentRefusalNotice } from '@product/puzzle-publication-client/content-publication-refusal';
import type { JSX } from '@solidjs/web';
import type { Accessor } from 'solid-js';
import { createSignal } from 'solid-js';
import { fn } from 'storybook/test';
import {
  ContentAuthorCopiesListView,
  type ContentAuthorCopy,
  ContentCopyConfirm,
} from './content-author-copies-list';
import {
  ContentAuthorScreenView,
  type ContentAuthorScreenViewProps,
} from './content-author-screen-view';
import {
  COUNTING_BODY,
  StoryCountingEditor,
  StoryCountingPlayer,
  StoryDraftHistory,
  StoryPlaytest,
} from './content-story.example';
import { ContentWithdrawConfirm } from './content-withdraw';

type Publication = Partial<ContentPublicationControlsViewProps>;

type Slots = Pick<
  ContentAuthorScreenViewProps,
  'history' | 'stage' | 'preview' | 'keptCopies'
>;

export const STORY_COPIES: readonly ContentAuthorCopy[] = [
  {
    id: 'copy-current',
    title: 'Count to seven',
    difficulty: 'Easy',
    description: 'Reach seven exactly, one or two steps at a time.',
    conflicted: false,
    validation: 'unchecked',
  },
  {
    id: 'copy-earlier',
    title: 'Count to five',
    difficulty: 'Easy',
    description: 'Reach five exactly.',
    conflicted: true,
    validation: 'valid',
  },
];

export function StoryCopies(props: {
  copies?: readonly ContentAuthorCopy[];
  conflicted?: boolean;
  onSelect?: (draftId: string) => void;
}): JSX.Element {
  const copies = () => props.copies ?? STORY_COPIES;
  return (
    <ContentAuthorCopiesListView
      copies={copies()}
      currentId={copies()[0]?.id ?? ''}
      conflicted={props.conflicted}
      disabled={false}
      onSelect={(id) => props.onSelect?.(id)}
    />
  );
}
export type AuthorStoryOptions = {
  readonly publication?: Publication | undefined;
  readonly slots?: (() => Partial<Slots>) | undefined;
  readonly refused?: boolean | undefined;
  readonly confirms?: (() => JSX.Element) | undefined;
};

function StoryRefusal(): JSX.Element {
  return (
    <ContentRefusalNotice
      refusal={{
        mutationId: 'f00d0000-0000-4000-8000-000000000001',
        mutationName: 'publishPuzzleContent',
        code: 'PUZZLE_PUBLICATION_INVALID',
        message: 'The puzzle cannot be finished from its start.',
        meta: JSON.stringify({
          issues: [
            {
              code: 'UNSOLVABLE',
              message: 'The puzzle cannot be finished from its start.',
            },
          ],
        }),
      }}
      issue="UNSOLVABLE"
      onDismiss={fn()}
    />
  );
}

function publicationProps(
  kind: ContentAuthorScreenViewProps['kind'],
  overrides: Publication
) {
  return {
    copyState: { kind: 'draft' },
    kind,
    validation: 'unchecked',
    validationMessage: '',
    proven: false,
    pending: null,
    published: false,
    disabled: false,
    onValidate: fn(async () => undefined),
    onPublish: fn(async () => undefined),
    onViewPublication: fn(),
    onWithdraw: fn(),
    ...overrides,
  } satisfies ContentPublicationControlsViewProps;
}

function StoryConfirms(props: {
  title: string;
  withdrawing: Accessor<boolean>;
  copying: Accessor<string | null>;
  setWithdrawing: (value: boolean) => void;
  setCopying: (value: string | null) => void;
}): JSX.Element {
  return (
    <>
      <ContentWithdrawConfirm
        visible={props.withdrawing()}
        title={props.title}
        onClose={() => props.setWithdrawing(false)}
        onWithdraw={fn(async () => undefined)}
      />
      <ContentCopyConfirm
        visible={props.copying() !== null}
        title={
          STORY_COPIES.find((copy) => copy.id === props.copying())?.title ?? ''
        }
        disabled={false}
        onClose={() => props.setCopying(null)}
        onChoose={fn(async () => undefined)}
      />
    </>
  );
}

function storyPublication(
  args: ContentAuthorScreenViewProps,
  options: AuthorStoryOptions,
  publication: ReturnType<typeof publicationProps>,
  onWithdraw: () => void
): JSX.Element {
  return (
    <ContentPublicationControlsView
      kind={publication.kind}
      validation={publication.validation}
      validationMessage={publication.validationMessage}
      proven={publication.proven}
      waitingOn={publication.waitingOn}
      packGap={publication.packGap}
      onReturnWithoutCopy={
        args.copies === 1 ? args.onReturnToLibrary : undefined
      }
      pending={publication.pending}
      copyState={publication.copyState}
      publishDenial={publication.publishDenial}
      published={publication.published}
      disabled={publication.disabled}
      onValidate={publication.onValidate}
      onPublish={publication.onPublish}
      onViewPublication={publication.onViewPublication}
      onOpenWaiting={publication.onOpenWaiting}
      playable={publication.playable}
      before={
        args.kind === 'pack'
          ? undefined
          : (next) => (
              <StoryPlaytest
                disabled={
                  args.disabled ||
                  args.conflicted ||
                  publication.playable === false
                }
                next={next()}
                again={publication.proven}
              />
            )
      }
      onWithdraw={onWithdraw}
      onFix={(screen) => args.onOpen({ screen })}
      refused={options.refused === true}
      refusalIssue={options.refused === true ? 'UNSOLVABLE' : null}
      fixTarget={options.refused === true ? 'board' : publication.fixTarget}
    />
  );
}

function authorState(
  args: ContentAuthorScreenViewProps,
  options: AuthorStoryOptions
) {
  const [withdrawing, setWithdrawing] = createSignal(false);
  const [copying, setCopying] = createSignal<string | null>(null);
  const publication = publicationProps(args.kind, {
    disabled: args.disabled,
    ...options.publication,
  });
  let chosen: Partial<Slots> | undefined;
  const slot = <K extends keyof Slots>(key: K): Partial<Slots>[K] => {
    chosen ??= options.slots?.() ?? {};
    return chosen[key];
  };

  const confirms = () => (
    <>
      <StoryConfirms
        title={args.body.title}
        withdrawing={withdrawing}
        copying={copying}
        setWithdrawing={setWithdrawing}
        setCopying={setCopying}
      />
      {options.confirms?.()}
    </>
  );
  return {
    publication,
    slot,
    setCopying,
    setWithdrawing,
    confirms,
    get history() {
      return (
        slot('history') ?? (
          <StoryDraftHistory
            disabled={args.disabled || args.conflicted || args.save.dirty}
          />
        )
      );
    },
  };
}
export function renderAuthorStory(
  args: ContentAuthorScreenViewProps,
  options: AuthorStoryOptions = {}
): JSX.Element {
  const story = authorState(args, options);
  const { publication, slot, setCopying, setWithdrawing, confirms } = story;
  return (
    <ContentAuthorScreenView
      status={args.status}
      denial={args.denial}
      documentId={args.documentId}
      draftId={args.draftId}
      kind={args.kind}
      body={args.body}
      save={args.save}
      conflicted={args.conflicted}
      metadataDisabled={args.metadataDisabled}
      disabled={args.disabled}
      place={args.place}
      onOpen={args.onOpen}
      playable={args.playable}
      previewable={args.previewable}
      copies={args.copies}
      onChangeBody={args.onChangeBody}
      onSaveAgain={args.onSaveAgain}
      onOpenWaiting={args.onOpenWaiting}
      onViewPublication={args.onViewPublication}
      onReturnToLibrary={args.onReturnToLibrary}
      onLeave={args.onLeave}
      standing={contentBuilderStanding({
        ...publication,
        waitingOn: publication.waitingOn ?? [],
        playable: args.playable,
      })}
      history={story.history}
      stage={
        slot('stage') ?? (
          <StoryCountingEditor target="7" disabled={args.disabled} />
        )
      }
      preview={slot('preview') ?? <StoryCountingPlayer count={0} disabled />}
      keptCopies={
        slot('keptCopies') ?? (
          <StoryCopies conflicted={args.conflicted} onSelect={setCopying} />
        )
      }
      refusal={options.refused === true ? <StoryRefusal /> : undefined}
      refused={options.refused === true}
      publication={storyPublication(args, options, publication, () =>
        setWithdrawing(true)
      )}
      confirms={confirms()}
    />
  );
}

export const AUTHOR_STORY_ARGS = {
  status: 'ready',
  documentId: '5d0c1a00-0000-4000-8000-0000000000a1',
  draftId: '5d0c1a00-0000-4000-8000-0000000000a2',
  kind: 'puzzle',
  body: COUNTING_BODY,
  save: { saving: false, dirty: false, error: null },
  conflicted: false,
  metadataDisabled: false,
  disabled: false,
  place: { screen: 'board' },
  onOpen: fn(),
  standing: { kind: 'playtest' },
  playable: true,
  previewable: true,
  copies: 2,
  onChangeBody: fn(),
  onSaveAgain: fn(),
  onOpenWaiting: fn(),
  onViewPublication: fn(),
  onReturnToLibrary: fn(),
  onLeave: fn(),
} satisfies ContentAuthorScreenViewProps;

export const AUTHOR_STORY_PACK = {
  kind: 'pack',
  body: {
    ...COUNTING_BODY,
    title: 'Weekend counts',
    description: 'Three puzzles that get harder.',
    difficulty: '',
    definition: '{"items":[]}',
  },
} satisfies Partial<ContentAuthorScreenViewProps>;

export const AUTHOR_STORY_PARAMETERS = {
  appRouter: true,
  controls: {
    exclude: [
      'denial',
      'body',
      'save',
      'place',
      'standing',
      'history',
      'publication',
      'stage',
      'preview',
      'keptCopies',
      'refusal',
      'confirms',
    ],
  },
} as const;

export const PUBLICATION_READY = {
  validation: 'valid',
  proven: true,
} satisfies Publication;

export const PUBLICATION_PUBLISHED = {
  ...PUBLICATION_READY,
  published: true,
  copyState: { kind: 'edition', current: true },
} satisfies Publication;
