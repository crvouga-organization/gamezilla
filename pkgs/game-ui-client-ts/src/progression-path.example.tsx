import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Button } from '@pkgs/ui-root-client-ts/button';
import {
  CheckIcon,
  ChevronRightIcon,
  CrownIcon,
  PlayIcon,
} from '@pkgs/ui-root-client-ts/icons';
import { VictoryArt } from '@pkgs/ui-root-client-ts/illustration';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import {
  MiniBoardPreview,
  type PreviewKind,
  ProgressScaleBar,
  SegmentBar,
  StarGlyph,
  TileStars,
} from '../storybook/progression-path/parts';
import styles from '../storybook/progression-path/progression.module.css';
import listStyles from '../storybook/progression-path/progression-lists.module.css';

export type PuzzleTileState = 'solved' | 'current' | 'open';

export type PuzzleProgressItem = {
  readonly id: string;
  readonly number: number;
  readonly title: string;
  readonly state: PuzzleTileState;
  readonly stars?: 1 | 2 | 3 | undefined;
  readonly capstone?: boolean | undefined;
};

export type PuzzlePackProgressionProps = {
  readonly title: string;
  readonly subtitle: string;
  readonly puzzles: readonly PuzzleProgressItem[];
  readonly nextLabel: string;
  readonly completeHeading?: string | undefined;
  readonly onContinue: () => void;
  readonly onSelectPuzzle: (id: string) => void;
};

export type LessonNodeState = 'done' | 'current' | 'upcoming';

export type LessonProgressItem = {
  readonly id: string;
  readonly number: number;
  readonly title: string;
  readonly objective: string;
  readonly state: LessonNodeState;
};

export type LessonProgressSection = {
  readonly id: string;
  readonly title: string;
  readonly lessons: readonly LessonProgressItem[];
};

export type LearnCourseProgressionProps = {
  readonly title: string;
  readonly subtitle: string;
  readonly sections: readonly LessonProgressSection[];
  readonly onSelectLesson: (id: string) => void;
};

export type PackHubItem = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly difficulty?: string | undefined;
  readonly difficultyTone?: 'easy' | 'medium' | 'hard' | undefined;
  readonly solved: number;
  readonly total: number;
  readonly stars: number;
  readonly maxStars: number;
  readonly previewKind: PreviewKind;
};

export type PuzzlePacksHomeProgressionProps = {
  readonly title: string;
  readonly packs: readonly PackHubItem[];
  readonly onOpenPack: (id: string) => void;
};

function StandingProgressCard(props: {
  complete: boolean;
  completeHeading?: string | undefined;
  ariaLabel: string;
  countText: string;
  rightMeta: JSX.Element;
  segmentLabel: string;
  states: readonly ('done' | 'current' | 'open')[];
  doneCount: number;
  footer: JSX.Element;
}): JSX.Element {
  return (
    <section
      class={styles['standingCard']}
      data-complete={props.complete ? 'true' : 'false'}
      aria-label={props.ariaLabel}
    >
      <div class={styles['standingTop']}>
        <Show when={props.complete}>
          <VictoryArt size="2xl" />
        </Show>
        <div class={styles['standingBody']}>
          <Show when={props.complete && props.completeHeading}>
            {(heading) => <h2 class={styles['standingTitle']}>{heading()}</h2>}
          </Show>
          <div class={styles['standingMeta']}>
            <span class={styles['standingCount']}>{props.countText}</span>
            {props.rightMeta}
          </div>
          <SegmentBar
            label={props.segmentLabel}
            states={props.states}
            doneCount={props.doneCount}
          />
        </div>
      </div>
      {props.footer}
    </section>
  );
}

function PuzzleTileButton(props: {
  item: PuzzleProgressItem;
  onSelect: (id: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  const label = () =>
    props.item.stars !== undefined
      ? t`${props.item.title}, ${props.item.stars} of 3 stars`
      : props.item.state === 'current'
        ? t`${props.item.title}, up next`
        : props.item.title;
  return (
    <li>
      <button
        type="button"
        class={styles['puzzleTile']}
        data-state={props.item.state}
        data-capstone={props.item.capstone ? 'true' : 'false'}
        aria-current={props.item.state === 'current' ? 'true' : undefined}
        aria-label={label()}
        data-testid={`pack-tile-${props.item.number}`}
        onClick={() => props.onSelect(props.item.id)}
      >
        <Show when={props.item.capstone}>
          <span class={styles['tileCornerIcon']} aria-hidden="true">
            <CrownIcon size="xs" tone="inherit" />
          </span>
        </Show>
        <Show
          when={props.item.state === 'solved' && props.item.stars === undefined}
        >
          <span class={styles['tileSolvedDot']} aria-hidden="true">
            <CheckIcon size="xs" tone="inherit" bold />
          </span>
        </Show>
        <span class={styles['tileNumber']} aria-hidden="true">
          {props.item.number}
        </span>
        <Show when={props.item.stars}>
          {(stars) => <TileStars count={stars()} />}
        </Show>
        <Show when={props.item.state === 'current'}>
          <span class={styles['tileNextTag']} aria-hidden="true">
            {t`Next`}
          </span>
        </Show>
      </button>
    </li>
  );
}

function toSegmentState(
  state: PuzzleTileState | LessonNodeState
): 'done' | 'current' | 'open' {
  if (state === 'solved' || state === 'done') return 'done';
  return state === 'current' ? 'current' : 'open';
}

export function PuzzlePackProgression(
  props: PuzzlePackProgressionProps
): JSX.Element {
  const { t } = useLingui();
  const solvedCount = createMemo(
    () => props.puzzles.filter((item) => item.state === 'solved').length
  );
  const earnedStars = createMemo(() =>
    props.puzzles.reduce((sum, item) => sum + (item.stars ?? 0), 0)
  );
  const states = createMemo(() =>
    props.puzzles.map((item) => toSegmentState(item.state))
  );
  return (
    <main class={styles['screen']} data-testid="puzzle-pack-progression">
      <header class={styles['header']}>
        <h1 class={styles['title']}>{props.title}</h1>
        <p class={styles['subtitle']}>{props.subtitle}</p>
      </header>
      <StandingProgressCard
        complete={
          props.puzzles.length > 0 && solvedCount() === props.puzzles.length
        }
        completeHeading={props.completeHeading}
        ariaLabel={t`Pack progress`}
        countText={t`${solvedCount()} of ${props.puzzles.length} solved`}
        rightMeta={
          <span class={styles['starCount']}>
            <StarGlyph earned styleClass={styles['starGlyph'] ?? ''} />
            {t`${earnedStars()} / ${props.puzzles.length * 3}`}
          </span>
        }
        segmentLabel={t`Pack progress`}
        states={states()}
        doneCount={solvedCount()}
        footer={
          <Button
            title={props.nextLabel}
            icon={PlayIcon}
            fullWidth
            size="lg"
            onClick={props.onContinue}
            dataSet={{ testid: 'pack-progression-continue' }}
          />
        }
      />
      <ul
        class={styles['puzzleGrid']}
        aria-label={t`Puzzles in ${props.title}`}
      >
        <For each={props.puzzles}>
          {(item) => (
            <PuzzleTileButton item={item} onSelect={props.onSelectPuzzle} />
          )}
        </For>
      </ul>
    </main>
  );
}

function railUpperState(
  prev: LessonProgressItem | undefined,
  current: LessonProgressItem
): 'done' | 'next' | undefined {
  if (prev?.state !== 'done') return undefined;
  if (current.state === 'done') return 'done';
  return current.state === 'current' ? 'next' : undefined;
}

function railLowerState(
  current: LessonProgressItem,
  next: LessonProgressItem | undefined
): 'done' | undefined {
  if (!next || current.state !== 'done') return undefined;
  return next.state === 'done' || next.state === 'current' ? 'done' : undefined;
}

function LessonRailRow(props: {
  lesson: LessonProgressItem;
  prev: LessonProgressItem | undefined;
  next: LessonProgressItem | undefined;
  onSelect: (id: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <li class={listStyles['lessonItem']}>
      <button
        type="button"
        class={listStyles['lessonButton']}
        data-state={props.lesson.state}
        aria-current={props.lesson.state === 'current' ? 'step' : undefined}
        data-testid={`lesson-step-${props.lesson.number}`}
        onClick={() => props.onSelect(props.lesson.id)}
      >
        <span class={listStyles['railCell']} aria-hidden="true">
          <Show when={props.prev !== undefined}>
            <span
              class={listStyles['railUpper']}
              data-lit={railUpperState(props.prev, props.lesson)}
            />
          </Show>
          <Show when={props.next !== undefined}>
            <span
              class={listStyles['railLower']}
              data-lit={railLowerState(props.lesson, props.next)}
            />
          </Show>
          <span class={listStyles['railNode']} data-state={props.lesson.state}>
            <Show
              when={props.lesson.state === 'done'}
              fallback={props.lesson.number}
            >
              <CheckIcon size="sm" tone="inherit" bold />
            </Show>
          </span>
        </span>
        <span class={listStyles['lessonText']}>
          <span class={listStyles['lessonName']}>{props.lesson.title}</span>
          <span class={listStyles['lessonObjective']}>
            {props.lesson.objective}
          </span>
        </span>
        <span class={listStyles['lessonTrail']}>
          <Show when={props.lesson.state === 'current'}>
            <span class={listStyles['upNextBadge']}>{t`Up next`}</span>
          </Show>
          <ChevronRightIcon size="sm" tone="inherit" />
        </span>
      </button>
    </li>
  );
}

function LessonSectionBlock(props: {
  section: LessonProgressSection;
  onSelect: (id: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  const done = () =>
    props.section.lessons.filter((lesson) => lesson.state === 'done').length;
  return (
    <section class={listStyles['section']}>
      <div class={listStyles['sectionHeader']}>
        <h2 class={listStyles['sectionTitle']}>{props.section.title}</h2>
        <span class={listStyles['sectionMeta']}>
          {t`${done()} / ${props.section.lessons.length}`}
        </span>
      </div>
      <ol class={listStyles['lessonList']}>
        <For each={props.section.lessons}>
          {(lesson, index) => (
            <LessonRailRow
              lesson={lesson}
              prev={props.section.lessons[index() - 1]}
              next={props.section.lessons[index() + 1]}
              onSelect={props.onSelect}
            />
          )}
        </For>
      </ol>
    </section>
  );
}

function LearnContinueFooter(props: {
  nextLesson: LessonProgressItem | undefined;
  onSelect: (id: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.nextLesson}
      fallback={
        <p class={styles['subtitle']}>
          {t`Choose any lesson below to practice again.`}
        </p>
      }
    >
      {(lesson) => (
        <Button
          title={t`Continue: ${lesson().title}`}
          icon={PlayIcon}
          fullWidth
          size="lg"
          onClick={() => props.onSelect(lesson().id)}
          dataSet={{ testid: 'learn-progression-continue' }}
        />
      )}
    </Show>
  );
}

export function LearnCourseProgression(
  props: LearnCourseProgressionProps
): JSX.Element {
  const { t } = useLingui();
  const allLessons = createMemo(() =>
    props.sections.flatMap((section) => section.lessons)
  );
  const doneCount = createMemo(
    () => allLessons().filter((lesson) => lesson.state === 'done').length
  );
  const nextLesson = createMemo(() =>
    allLessons().find((lesson) => lesson.state === 'current')
  );
  const pct = () =>
    allLessons().length === 0
      ? 0
      : Math.round((doneCount() / allLessons().length) * 100);
  const states = createMemo(() =>
    allLessons().map((lesson) => toSegmentState(lesson.state))
  );
  return (
    <main class={styles['screen']} data-testid="learn-course-progression">
      <header class={styles['header']}>
        <h1 class={styles['title']}>{props.title}</h1>
        <p class={styles['subtitle']}>{props.subtitle}</p>
      </header>
      <StandingProgressCard
        complete={
          allLessons().length > 0 && doneCount() === allLessons().length
        }
        completeHeading={t`Course complete!`}
        ariaLabel={t`Course progress`}
        countText={t`${doneCount()} of ${allLessons().length} lessons complete`}
        rightMeta={<span class={styles['standingSecondary']}>{pct()}%</span>}
        segmentLabel={t`Course progress`}
        states={states()}
        doneCount={doneCount()}
        footer={
          <LearnContinueFooter
            nextLesson={nextLesson()}
            onSelect={props.onSelectLesson}
          />
        }
      />
      <For each={props.sections}>
        {(section) => (
          <LessonSectionBlock
            section={section}
            onSelect={props.onSelectLesson}
          />
        )}
      </For>
    </main>
  );
}

function ContinuePackHero(props: {
  pack: PackHubItem;
  onOpen: (id: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  const fraction = () =>
    props.pack.total === 0 ? 0 : props.pack.solved / props.pack.total;
  return (
    <section class={styles['standingCard']} aria-label={t`Continue pack`}>
      <div class={listStyles['packHeroTop']}>
        <MiniBoardPreview kind={props.pack.previewKind} />
        <div class={styles['standingBody']}>
          <span class={listStyles['packEyebrow']}>{t`In progress`}</span>
          <h2 class={styles['standingTitle']}>{props.pack.title}</h2>
          <p class={styles['subtitle']}>{props.pack.description}</p>
          <div class={styles['standingMeta']}>
            <span class={styles['standingSecondary']}>
              {t`${props.pack.solved} of ${props.pack.total} solved`}
            </span>
            <span class={styles['starCount']}>
              <StarGlyph earned styleClass={styles['starGlyph'] ?? ''} />
              {t`${props.pack.stars} / ${props.pack.maxStars}`}
            </span>
          </div>
          <ProgressScaleBar fraction={fraction()} />
        </div>
      </div>
      <Button
        title={props.pack.solved > 0 ? t`Continue` : t`Start`}
        icon={PlayIcon}
        fullWidth
        size="lg"
        onClick={() => props.onOpen(props.pack.id)}
        dataSet={{ testid: 'packs-hub-continue' }}
      />
    </section>
  );
}

function PackHubRowBody(props: {
  pack: PackHubItem;
  complete: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const fraction = () =>
    props.pack.total === 0 ? 0 : props.pack.solved / props.pack.total;
  return (
    <span class={listStyles['packRowBody']}>
      <span class={listStyles['packRowHead']}>
        <span class={listStyles['packRowTitle']}>{props.pack.title}</span>
        <Show when={props.pack.difficulty}>
          {(label) => (
            <span
              class={listStyles['difficultyChip']}
              data-tone={props.pack.difficultyTone ?? 'easy'}
            >
              {label()}
            </span>
          )}
        </Show>
      </span>
      <span class={listStyles['packRowDesc']}>{props.pack.description}</span>
      <span class={listStyles['packRowStats']}>
        <span>{t`${props.pack.solved} of ${props.pack.total} solved`}</span>
        <Show when={props.pack.stars > 0}>
          <span class={styles['starCount']}>
            <StarGlyph earned styleClass={styles['starGlyph'] ?? ''} />
            {t`${props.pack.stars} / ${props.pack.maxStars}`}
          </span>
        </Show>
      </span>
      <ProgressScaleBar fraction={fraction()} complete={props.complete} />
    </span>
  );
}

function PackHubRow(props: {
  pack: PackHubItem;
  active: boolean;
  onOpen: (id: string) => void;
}): JSX.Element {
  const complete = () =>
    props.pack.total > 0 && props.pack.solved >= props.pack.total;
  const state = () =>
    complete() ? 'complete' : props.active ? 'active' : 'open';
  return (
    <li>
      <button
        type="button"
        class={listStyles['packRowButton']}
        data-state={state()}
        data-testid={`pack-row-${props.pack.id}`}
        onClick={() => props.onOpen(props.pack.id)}
      >
        <MiniBoardPreview kind={props.pack.previewKind} />
        <PackHubRowBody pack={props.pack} complete={complete()} />
        <span class={listStyles['packRowStatus']} aria-hidden="true">
          <Show
            when={complete()}
            fallback={<ChevronRightIcon size="sm" tone="inherit" />}
          >
            <span class={listStyles['completeBadge']}>
              <CheckIcon size="xs" tone="inherit" bold />
            </span>
          </Show>
        </span>
      </button>
    </li>
  );
}

export function PuzzlePacksHomeProgression(
  props: PuzzlePacksHomeProgressionProps
): JSX.Element {
  const { t } = useLingui();
  const totals = createMemo(() =>
    props.packs.reduce(
      (acc, pack) => ({
        solved: acc.solved + pack.solved,
        total: acc.total + pack.total,
        stars: acc.stars + pack.stars,
      }),
      { solved: 0, total: 0, stars: 0 }
    )
  );
  const activePack = createMemo(
    () =>
      props.packs.find((pack) => pack.solved > 0 && pack.solved < pack.total) ??
      props.packs.find((pack) => pack.solved < pack.total)
  );
  const completedPacks = () =>
    props.packs.filter((pack) => pack.solved >= pack.total).length;
  return (
    <main class={styles['screen']} data-testid="puzzle-packs-home-progression">
      <header class={styles['header']}>
        <div class={styles['headerRow']}>
          <h1 class={styles['title']}>{props.title}</h1>
          <span class={styles['summaryPill']}>
            <span>{t`${totals().solved} / ${totals().total} solved`}</span>
            <span class={styles['starCount']}>
              <StarGlyph earned styleClass={styles['starGlyph'] ?? ''} />
              {totals().stars}
            </span>
          </span>
        </div>
      </header>
      <Show when={activePack()}>
        {(pack) => <ContinuePackHero pack={pack()} onOpen={props.onOpenPack} />}
      </Show>
      <section class={listStyles['section']}>
        <div class={listStyles['sectionHeader']}>
          <h2 class={listStyles['sectionTitle']}>{t`Packs`}</h2>
          <span class={listStyles['sectionMeta']}>
            {t`${completedPacks()} of ${props.packs.length} complete`}
          </span>
        </div>
        <ul class={listStyles['packCardList']}>
          <For each={props.packs}>
            {(pack) => (
              <PackHubRow
                pack={pack}
                active={activePack()?.id === pack.id}
                onOpen={props.onOpenPack}
              />
            )}
          </For>
        </ul>
      </section>
    </main>
  );
}
