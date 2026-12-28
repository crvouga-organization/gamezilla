import { useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { ContentBuilderStanding } from '@product/puzzle-publication-client/content-builder-standing';
import { publicationCopyLabel } from '@product/puzzle-publication-client/content-publication-copy-view';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import type { ContentAuthorScreenViewProps } from './content-author-screen-view';

type View = ContentAuthorScreenViewProps;

type SettledKind =
  | 'empty'
  | 'unreadable'
  | 'withdrawn'
  | 'fix'
  | 'playtest'
  | 'publish';

function useStandingValue(): (standing: ContentBuilderStanding) => string {
  const { t } = useLingui();
  const settled: Readonly<Record<SettledKind, () => string>> = {
    empty: () => t`Add a puzzle to this pack first`,
    unreadable: () => t`Nothing to publish until the pack opens`,
    withdrawn: () => t`A withdrawn puzzle needs attention before publishing`,
    fix: () => t`Fix the board, then playtest`,
    playtest: () => t`Playtest next, then validate`,
    publish: () => t`Ready to publish`,
  };
  return (standing) => {
    if (standing.kind === 'puzzles')
      return standing.waiting.length === 1
        ? t`1 puzzle in the pack is still a draft`
        : t`${standing.waiting.length} puzzles in the pack are still drafts`;
    if (standing.kind === 'validate')
      return standing.invalid
        ? t`Validation found something to fix`
        : t`Validate next, then publish`;
    if (standing.kind === 'reading')
      return publicationCopyLabel({ kind: 'reading' });
    if (standing.kind === 'pending') return publicationCopyLabel(standing);
    return standing.kind === 'published'
      ? publicationCopyLabel({ kind: 'edition', current: standing.current })
      : settled[standing.kind]();
  };
}

function useStandingLine(): (view: View) => string {
  const { t } = useLingui();
  const standing = useStandingValue();
  return (view) => {
    if (view.save.error !== null)
      return t`Not saved yet. Your changes are still here.`;
    if (view.conflicted)
      return t`Two copies of this draft exist. Choose one to keep working from.`;
    if (view.refused === true && view.standing.kind !== 'unreadable')
      return t`Did not go ahead. Correct the draft, then publish again.`;
    return standing(view.standing);
  };
}

function NextButton(props: {
  title: string;
  testid: string;
  onPress: () => void;
}): JSX.Element {
  return (
    <Action
      purpose="primary"
      scope="workflow"
      label={props.title}
      run={() => props.onPress()}
      dataSet={{ testid: props.testid }}
    />
  );
}

function PublishNext(props: { view: View; title: string }): JSX.Element {
  return (
    <NextButton
      title={props.title}
      testid="content-open-publish"
      onPress={() => props.view.onOpen({ screen: 'publish' })}
    />
  );
}

function waitingPuzzle(standing: View['standing']): string {
  return standing.kind === 'puzzles' ? (standing.waiting[0] ?? '') : '';
}

function SaveAgain(props: { view: View }): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      scope="workflow"
      purpose="alternative"
      label={t`Save again`}
      run={() => props.view.onSaveAgain()}
      dataSet={{ testid: 'content-author-save-again' }}
    />
  );
}

function NextStep(props: { view: View }): JSX.Element {
  const { t } = useLingui();
  const standing = () => props.view.standing;
  const waiting = () => waitingPuzzle(standing());
  const invalid = () => {
    const current = standing();
    return current.kind === 'validate' && current.invalid;
  };
  const published = () => {
    const current = standing();
    return current.kind === 'published' && current.current;
  };
  return (
    <Switch>
      <Match when={props.view.save.error !== null}>
        <SaveAgain view={props.view} />
      </Match>
      <Match when={props.view.conflicted}>
        <NextButton
          title={t`Choose a copy`}
          testid="content-author-next"
          onPress={() => props.view.onOpen({ screen: 'copies' })}
        />
      </Match>
      <Match when={standing().kind === 'puzzles'}>
        <NextButton
          title={t`Finish ${waiting()}`}
          testid="content-open-waiting"
          onPress={() => props.view.onOpenWaiting?.()}
        />
      </Match>
      <Match when={standing().kind === 'playtest'}>
        <PublishNext view={props.view} title={t`Playtest`} />
      </Match>
      <Match when={invalid()}>
        <PublishNext view={props.view} title={t`Correct the draft`} />
      </Match>
      <Match when={standing().kind === 'validate'}>
        <PublishNext view={props.view} title={t`Validate`} />
      </Match>
      <Match when={standing().kind === 'publish' && props.view.refused}>
        <PublishNext view={props.view} title={t`Correct the draft`} />
      </Match>
      <Match when={standing().kind === 'publish'}>
        <PublishNext view={props.view} title={t`Publish`} />
      </Match>
      <Match when={published()}>
        <NextButton
          title={t`View published`}
          testid="content-view-publication"
          onPress={() => props.view.onViewPublication?.()}
        />
      </Match>
    </Switch>
  );
}

function nextOpensPublishing(view: View): boolean {
  if (view.save.error !== null || view.conflicted) return false;
  const kind = view.standing.kind;
  return kind === 'playtest' || kind === 'validate' || kind === 'publish';
}

/**
 * The builder's looks at the draft, small tools beside undo and redo in
 * the bar under the board: the draft as a solver sees it, its kept
 * copies, and the way to checking and publishing whenever the next step
 * leads somewhere else.
 */
export function ContentAuthorTools(props: { view: View }): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="commands">
      <Action
        scope="item"
        purpose="alternative"
        label={t`Preview`}
        disabled={props.view.disabled || props.view.previewable === false}
        run={() => props.view.onOpen({ screen: 'preview', puzzleId: null })}
        dataSet={{ testid: 'content-preview' }}
      />
      <Action
        scope="item"
        purpose="alternative"
        label={t`Copies (${props.view.copies ?? 0})`}
        run={() => props.view.onOpen({ screen: 'copies' })}
        dataSet={{ testid: 'content-open-copies' }}
      />
      <Show when={!nextOpensPublishing(props.view)}>
        <Action
          scope="item"
          purpose="alternative"
          label={t`Publish`}
          run={() => props.view.onOpen({ screen: 'publish' })}
          dataSet={{ testid: 'content-open-publish' }}
        />
      </Show>
    </Section>
  );
}

/**
 * Where the draft stands on its way to being published, said in words,
 * then the one next step as the bar's only filled command. A failed save
 * or a second copy of the draft comes before any step toward publishing.
 */
export function ContentAuthorNext(props: { view: View }): JSX.Element {
  const line = useStandingLine();
  return (
    <>
      <Phrase purpose="metadata" testId="content-author-standing">
        {line(props.view)}
      </Phrase>
      <NextStep view={props.view} />
    </>
  );
}
