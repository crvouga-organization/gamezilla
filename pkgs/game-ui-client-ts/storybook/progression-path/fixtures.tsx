import type {
  ProgressionMark,
  ProgressionNode,
  ProgressionPathProps,
  ProgressionStretch,
  ProgressionTheme,
} from '../../src/progression-path.example';

type Handlers = Partial<Pick<ProgressionPathProps, 'onAction' | 'onOpenList'>>;

const quiet = {
  onAction: () => undefined,
  onOpenList: () => undefined,
};

function steps(
  prefix: string,
  count: number,
  markAt: (index: number) => ProgressionMark
): ProgressionNode[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-${index + 1}`,
    label: String(index + 1),
    mark: markAt(index),
  }));
}

function withHandlers(
  path: Omit<ProgressionPathProps, 'onAction' | 'onOpenList'>,
  handlers: Handlers
): ProgressionPathProps {
  return { ...path, ...quiet, ...handlers };
}

export function puzzleGrove(handlers: Handlers = {}): ProgressionPathProps {
  return withHandlers(
    {
      kind: 'puzzles',
      title: 'Puzzles',
      message: 'Feel the need for speed? How about a game of Puzzle Rush?',
      mood: 'curious',
      action: 'Solve puzzles',
      stretches: [
        {
          id: 'grove',
          theme: 'grove',
          nodes: steps('grove', 20, (index) => {
            if (index < 7) return 'done';
            if (index === 7) return 'current';
            return 'ahead';
          }),
        },
      ],
    },
    handlers
  );
}

export function puzzleClimb(handlers: Handlers = {}): ProgressionPathProps {
  return withHandlers(
    {
      kind: 'puzzles',
      title: 'Puzzles',
      message: 'The next stretch is still under the clouds.',
      action: 'Solve puzzles',
      stretches: [
        {
          id: 'grove-peek',
          theme: 'grove',
          nodes: [{ id: 'grove-20', label: '20', mark: 'done' }],
        },
        {
          id: 'stone',
          theme: 'stone',
          veiled: true,
          nodes: steps('stone', 20, () => 'locked'),
        },
      ],
    },
    handlers
  );
}

export function puzzleLocked(handlers: Handlers = {}): ProgressionPathProps {
  return withHandlers(
    {
      kind: 'puzzles',
      title: 'Puzzles',
      message: 'Later puzzles stay hidden until you reach them.',
      action: 'Solve puzzles',
      stretches: [
        {
          id: 'mist',
          theme: 'mist',
          veiled: true,
          nodes: steps('mist', 20, () => 'locked'),
        },
      ],
    },
    handlers
  );
}

const TIERS: readonly ProgressionTheme[] = ['keys', 'frost', 'coral', 'laurel'];

export function puzzleTiers(handlers: Handlers = {}): ProgressionPathProps {
  const stretches: ProgressionStretch[] = TIERS.map((theme) => ({
    id: theme,
    theme,
    nodes: steps(theme, 8, (index) => (index < 2 ? 'done' : 'ahead')),
  }));
  return withHandlers(
    {
      kind: 'puzzles',
      title: 'Puzzles',
      message: 'Each stretch has its own ground.',
      mood: 'curious',
      action: 'Solve puzzles',
      stretches,
    },
    handlers
  );
}

export function learnNow(handlers: Handlers = {}): ProgressionPathProps {
  return withHandlers(
    {
      kind: 'lessons',
      title: 'Learn',
      message: 'Learn how to move the king, the most important piece in chess.',
      mood: 'kind',
      action: 'Next lesson',
      caption: { title: 'Learn to play' },
      focus: 'current',
      stretches: [
        {
          id: 'play',
          theme: 'study',
          nodes: [
            { id: 'pawn', label: 'Pawns', mark: 'done', glyph: 'pawn' },
            {
              id: 'king',
              label: 'The king',
              mark: 'current',
              glyph: 'king',
              callout: 'Next',
            },
            { id: 'rook', label: 'Rooks', mark: 'ahead', glyph: 'rook' },
            { id: 'bishop', label: 'Bishops', mark: 'ahead', glyph: 'bishop' },
            { id: 'knight', label: 'Knights', mark: 'ahead', glyph: 'knight' },
            { id: 'queen', label: 'The queen', mark: 'ahead', glyph: 'queen' },
            { id: 'target', label: 'Check', mark: 'ahead', glyph: 'target' },
          ],
        },
      ],
    },
    handlers
  );
}

export function learnAhead(handlers: Handlers = {}): ProgressionPathProps {
  return withHandlers(
    {
      kind: 'lessons',
      title: 'Learn',
      message: 'Learn how to move the king, the most important piece in chess.',
      mood: 'kind',
      action: 'Next lesson',
      caption: { title: 'Learn to play' },
      focus: 'current',
      stretches: [
        {
          id: 'play',
          theme: 'study',
          nodes: [
            { id: 'pawn', label: 'Pawns', mark: 'done', glyph: 'pawn' },
            { id: 'capture', label: 'Captures', mark: 'done', glyph: 'pawn' },
            {
              id: 'king',
              label: 'The king',
              mark: 'current',
              glyph: 'king',
              callout: 'Next',
            },
          ],
        },
        {
          id: 'beginner',
          theme: 'study',
          intro: { eyebrow: 'Next section', title: 'Beginner' },
          nodes: [
            { id: 'rook', label: 'Rooks', mark: 'ahead', glyph: 'rook' },
            { id: 'bishop', label: 'Bishops', mark: 'ahead', glyph: 'bishop' },
            { id: 'knight', label: 'Knights', mark: 'ahead', glyph: 'knight' },
            { id: 'queen', label: 'The queen', mark: 'ahead', glyph: 'queen' },
            { id: 'mates', label: 'Checkmate', mark: 'ahead', glyph: 'target' },
          ],
        },
      ],
    },
    handlers
  );
}
