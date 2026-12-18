import type {
  LearnCourseProgressionProps,
  LessonProgressItem,
  PuzzlePackProgressionProps,
  PuzzlePacksHomeProgressionProps,
} from '../../src/progression-path.example';

const noop = () => undefined;

const GUIDED_LESSONS: readonly LessonProgressItem[] = [
  {
    id: 'l-1',
    number: 1,
    title: 'Advance your pawn',
    objective: 'Use your turn to move one square.',
    state: 'done',
  },
  {
    id: 'l-2',
    number: 2,
    title: 'Block a crossing',
    objective: 'Preview and place a wall across two paths.',
    state: 'done',
  },
  {
    id: 'l-3',
    number: 3,
    title: 'Reach your goal',
    objective: 'Win by reaching your destination.',
    state: 'current',
  },
  {
    id: 'l-4',
    number: 4,
    title: 'Jump an opponent',
    objective: 'Leap straight over an adjacent opposing pawn.',
    state: 'upcoming',
  },
];

const SKILL_CHECK_LESSONS: readonly LessonProgressItem[] = [
  {
    id: 'l-5',
    number: 5,
    title: 'Diagonal sidestep',
    objective: 'Jump diagonally when a wall blocks the square behind.',
    state: 'upcoming',
  },
  {
    id: 'l-6',
    number: 6,
    title: 'Place a vertical wall',
    objective: 'Use a vertical wall to seal a side corridor.',
    state: 'upcoming',
  },
  {
    id: 'l-7',
    number: 7,
    title: 'Design a detour',
    objective: 'Force the longer route while keeping a path open.',
    state: 'upcoming',
  },
  {
    id: 'l-8',
    number: 8,
    title: 'Defend your lane',
    objective: 'Spend a wall only when it gains more steps than moving.',
    state: 'upcoming',
  },
  {
    id: 'l-9',
    number: 9,
    title: 'Endgame race',
    objective: 'Count tempos and reach the far edge first.',
    state: 'upcoming',
  },
];

export function dockPackInProgress(): PuzzlePackProgressionProps {
  return {
    title: 'Dock',
    subtitle: 'Twelve warehouse puzzles, in order.',
    nextLabel: 'Play Dock 05',
    onContinue: noop,
    onSelectPuzzle: noop,
    puzzles: [
      { id: 'dock-1', number: 1, title: 'Dock 01', state: 'solved', stars: 3 },
      { id: 'dock-2', number: 2, title: 'Dock 02', state: 'solved', stars: 3 },
      { id: 'dock-3', number: 3, title: 'Dock 03', state: 'solved', stars: 2 },
      { id: 'dock-4', number: 4, title: 'Dock 04', state: 'solved', stars: 3 },
      { id: 'dock-5', number: 5, title: 'Dock 05', state: 'current' },
      { id: 'dock-6', number: 6, title: 'Dock 06', state: 'open' },
      { id: 'dock-7', number: 7, title: 'Dock 07', state: 'open' },
      { id: 'dock-8', number: 8, title: 'Dock 08', state: 'open' },
      { id: 'dock-9', number: 9, title: 'Dock 09', state: 'open' },
      { id: 'dock-10', number: 10, title: 'Dock 10', state: 'open' },
      { id: 'dock-11', number: 11, title: 'Dock 11', state: 'open' },
      {
        id: 'dock-12',
        number: 12,
        title: 'Dock 12',
        state: 'open',
        capstone: true,
      },
    ],
  };
}

export function dockPackCompleted(): PuzzlePackProgressionProps {
  const starPattern: readonly (1 | 2 | 3)[] = [
    3, 3, 3, 2, 3, 3, 2, 3, 3, 3, 3, 3,
  ];
  return {
    title: 'Dock',
    subtitle: 'Twelve warehouse puzzles, in order.',
    nextLabel: 'Next pack: Freight yard',
    completeHeading: 'Pack complete!',
    onContinue: noop,
    onSelectPuzzle: noop,
    puzzles: starPattern.map((stars, index) => ({
      id: `dock-${index + 1}`,
      number: index + 1,
      title: `Dock ${String(index + 1).padStart(2, '0')}`,
      state: 'solved' as const,
      stars,
      capstone: index === starPattern.length - 1,
    })),
  };
}

export function quoridorCourseInProgress(): LearnCourseProgressionProps {
  return {
    title: 'Classic Quoridor classroom',
    subtitle: 'Learn the rules and core tactics, one step at a time.',
    onSelectLesson: noop,
    sections: [
      { id: 'guided', title: 'Guided lessons', lessons: GUIDED_LESSONS },
      { id: 'checks', title: 'Skill checks', lessons: SKILL_CHECK_LESSONS },
    ],
  };
}

export function quoridorCourseCompleted(): LearnCourseProgressionProps {
  const base = quoridorCourseInProgress();
  return {
    ...base,
    sections: base.sections.map((section) => ({
      ...section,
      lessons: section.lessons.map((lesson) => ({
        ...lesson,
        state: 'done' as const,
      })),
    })),
  };
}

export function puzzlePacksHub(): PuzzlePacksHomeProgressionProps {
  return {
    title: 'Play puzzles',
    onOpenPack: noop,
    packs: [
      {
        id: 'warm-up',
        title: 'Warm up',
        description: 'One step at a time.',
        difficulty: 'Easy',
        difficultyTone: 'easy',
        solved: 4,
        total: 4,
        stars: 12,
        maxStars: 12,
        previewKind: 'strip',
      },
      {
        id: 'starter',
        title: 'Counting starter pack',
        description: 'Five short counts to learn the rules.',
        difficulty: 'Medium',
        difficultyTone: 'medium',
        solved: 2,
        total: 5,
        stars: 5,
        maxStars: 15,
        previewKind: 'grid-sm',
      },
      {
        id: 'long-count',
        title: 'The long count',
        description: 'Past twenty, with no room to spare.',
        difficulty: 'Hard',
        difficultyTone: 'hard',
        solved: 0,
        total: 12,
        stars: 0,
        maxStars: 36,
        previewKind: 'grid-lg',
      },
    ],
  };
}
