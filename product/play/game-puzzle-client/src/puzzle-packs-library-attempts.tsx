import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  ContentChips,
  ContentDifficultyChip,
  ContentStatusChip,
} from '@product/puzzle-publication-client/content-chips';
import { Library } from '@product/ui-records-client/library';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import {
  ContentProgressLine,
  type PuzzlePacksLibraryProgress,
} from './puzzle-packs-library-card';

type ListedAttempt = {
  readonly id: string;
  readonly title: string;
  readonly completed?: boolean | undefined;
  readonly preview?: string | undefined;
  readonly difficulty?: string | undefined;
  readonly pack?:
    | (PuzzlePacksLibraryProgress & { readonly title: string })
    | undefined;
};

export type PuzzlePackAttemptList = 'unfinished' | 'finished' | 'playtest';

function ListTitle(props: {
  list: PuzzlePackAttemptList;
  count: number;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.list === 'unfinished'}>
        <Trans>Continue playing</Trans>
      </Match>
      <Match when={props.list === 'finished'}>
        <Trans>Solved</Trans>
      </Match>
      <Match when={props.list === 'playtest'}>
        {plural(props.count, {
          one: '# practice run',
          other: '# practice runs',
        })}
      </Match>
    </Switch>
  );
}

function ListFooter(props: { list: PuzzlePackAttemptList }): JSX.Element {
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

function standingOf(attempt: ListedAttempt): JSX.Element {
  return (
    <ContentChips>
      <ContentStatusChip
        status={attempt.completed === true ? 'completed' : 'in-progress'}
      />
    </ContentChips>
  );
}

function packOf(
  pack: ListedAttempt['pack'],
  solved: boolean
): JSX.Element | undefined {
  return pack === undefined ? undefined : (
    <ContentProgressLine progress={pack} pack={pack.title} solved={solved} />
  );
}

export function PuzzlePackAttemptSection(props: {
  list: PuzzlePackAttemptList;
  attempts: readonly ListedAttempt[];
  renderPreview: ((definition: string) => JSX.Element) | undefined;
  onOpenAttempt: (attemptId: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Library
      purpose="attempts"
      title={<ListTitle list={props.list} count={props.attempts.length} />}
      note={
        props.list === 'finished' ? undefined : <ListFooter list={props.list} />
      }
      items={props.attempts}
      defaultTitle={t`Saved puzzle`}
      renderPreview={props.renderPreview}
      describe={(attempt) =>
        props.list === 'playtest'
          ? standingOf(attempt)
          : difficultyOf(attempt.difficulty)
      }
      progress={(attempt) => packOf(attempt.pack, props.list === 'finished')}
      onOpen={(id) => props.onOpenAttempt(id)}
      testId={(id) => 'content-attempt-' + id}
    />
  );
}
