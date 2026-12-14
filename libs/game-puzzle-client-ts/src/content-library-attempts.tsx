import {
  ContentChips,
  ContentDifficultyChip,
} from '@libs/puzzle-publication-client-ts/content-chips';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Library } from '@pkgs/ui-records-client-ts/library';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import {
  type ContentLibraryProgress,
  ContentProgressLine,
} from './content-library-card';

type ListedAttempt = {
  readonly id: string;
  readonly title: string;
  readonly preview?: string | undefined;
  readonly difficulty?: string | undefined;
  readonly pack?:
    | (ContentLibraryProgress & { readonly title: string })
    | undefined;
};

export type ContentAttemptList = 'unfinished' | 'finished' | 'playtest';

function ListTitle(props: { list: ContentAttemptList }): JSX.Element {
  return (
    <Switch>
      <Match when={props.list === 'unfinished'}>
        <Trans>Continue playing</Trans>
      </Match>
      <Match when={props.list === 'finished'}>
        <Trans>Solved</Trans>
      </Match>
      <Match when={props.list === 'playtest'}>
        <Trans>Playtests of your drafts</Trans>
      </Match>
    </Switch>
  );
}

function ListFooter(props: { list: ContentAttemptList }): JSX.Element {
  return (
    <Switch>
      <Match when={props.list === 'unfinished'}>
        <Trans>
          Each puzzle keeps your place, even if its author changes it later.
        </Trans>
      </Match>
      <Match when={props.list === 'playtest'}>
        <Trans>Practice runs don't count toward your progress.</Trans>
      </Match>
    </Switch>
  );
}

function difficultyOf(difficulty: string | undefined): JSX.Element | undefined {
  return difficulty ? (
    <ContentChips>
      <ContentDifficultyChip difficulty={difficulty} />
    </ContentChips>
  ) : undefined;
}

function packOf(
  pack: ListedAttempt['pack'],
  solved: boolean
): JSX.Element | undefined {
  return pack === undefined ? undefined : (
    <ContentProgressLine progress={pack} pack={pack.title} solved={solved} />
  );
}

export function ContentAttemptSection(props: {
  list: ContentAttemptList;
  attempts: readonly ListedAttempt[];
  renderPreview: ((definition: string) => JSX.Element) | undefined;
  onOpenAttempt: (attemptId: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Library
      purpose="attempts"
      title={<ListTitle list={props.list} />}
      note={
        props.list === 'finished' ? undefined : <ListFooter list={props.list} />
      }
      items={props.attempts}
      defaultTitle={t`Saved puzzle`}
      renderPreview={props.renderPreview}
      describe={(attempt) => difficultyOf(attempt.difficulty)}
      progress={(attempt) => packOf(attempt.pack, props.list === 'finished')}
      onOpen={(id) => props.onOpenAttempt(id)}
      testId={(id) => 'content-attempt-' + id}
    />
  );
}
