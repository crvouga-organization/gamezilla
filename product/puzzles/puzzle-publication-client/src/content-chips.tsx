import { useLingui } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import type { ContentKind } from '@product/game-puzzle-shared/content-types';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type ContentStatus =
  | 'draft'
  | 'published'
  | 'withdrawn'
  | 'in-progress'
  | 'completed'
  | 'playtest';

/**
 * One chip system for the library, three kinds kept apart by look: what a
 * thing is (Puzzle, Pack) is a plain neutral tag; how hard it is, a tag
 * tinted by how hard (`difficultyTint`); where it stands, a status tag led
 * by a dot in its own hue. A row never mixes them in one column of values.
 */
export function ContentKindChip(props: { kind: ContentKind }): JSX.Element {
  const { t } = useLingui();
  return (
    <Status
      meaning="neutral"
      label={props.kind === 'pack' ? t`Pack` : t`Puzzle`}
      dataSet={{ testid: 'content-chip-kind', kind: props.kind }}
    />
  );
}

const DIFFICULTY_TINT: Readonly<
  Record<string, 'success' | 'warning' | 'destructive'>
> = {
  easy: 'success',
  beginner: 'success',
  medium: 'warning',
  normal: 'warning',
  intermediate: 'warning',
  hard: 'destructive',
  expert: 'destructive',
  master: 'destructive',
};

function difficultyTint(
  difficulty: string
): 'success' | 'warning' | 'destructive' | 'info' {
  return DIFFICULTY_TINT[difficulty.trim().toLowerCase()] ?? 'info';
}

export function ContentDifficultyChip(props: {
  difficulty: string;
}): JSX.Element {
  return (
    <Status
      meaning={difficultyTint(props.difficulty)}
      label={props.difficulty}
      dataSet={{ testid: 'content-chip-difficulty' }}
    />
  );
}

const STATUS_LOOK = {
  draft: { intent: 'warning', dot: 'warning' },
  published: { intent: 'success', dot: 'online' },
  withdrawn: { intent: 'neutral', dot: 'offline' },
  'in-progress': { intent: 'neutral', dot: 'pending' },
  completed: { intent: 'success', dot: 'online' },
  playtest: { intent: 'warning', dot: 'warning' },
} as const satisfies Readonly<
  Record<
    ContentStatus,
    {
      intent: 'warning' | 'success' | 'neutral';
      dot: 'warning' | 'online' | 'offline' | 'pending';
    }
  >
>;

export function ContentStatusChip(props: {
  status: ContentStatus;
}): JSX.Element {
  const { t } = useLingui();
  const label = (): string =>
    ({
      draft: t`Draft`,
      published: t`Published`,
      withdrawn: t`Withdrawn`,
      'in-progress': t`In progress`,
      completed: t`Completed`,
      playtest: t`Playtest`,
    })[props.status];
  return (
    <Status
      meaning={STATUS_LOOK[props.status].intent}
      presence={STATUS_LOOK[props.status].dot}
      label={label()}
      dataSet={{ testid: 'content-chip-status', status: props.status }}
    />
  );
}

/** A row's chips, on one wrapping line under its title. */
export function ContentChips(props: { children: JSX.Element }): JSX.Element {
  return <Section purpose="attributes">{props.children}</Section>;
}

/** A row's description, then its chips on a line of their own. */
export function ContentRowCaption(props: {
  description?: string | undefined;
  children: JSX.Element;
}): JSX.Element {
  return (
    <Section purpose="sequence">
      <Show when={props.description}>
        {(description) => (
          <Narrative purpose="description">{description()}</Narrative>
        )}
      </Show>
      <ContentChips>{props.children}</ContentChips>
    </Section>
  );
}
