import type { BundledPuzzlePack } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { lesson } from './numberlink-crossroads';
export const signals: BundledPuzzlePack = {
  id: 'numberlink-signals',
  title: 'Signals',
  description: 'Follow one-way gates and numbered waypoints.',
  puzzles: [
    lesson(
      [
        '01',
        'Westbound',
        'Start at the right-hand 1 and follow the arrow west.',
        'NL1:A1AB/4/C2B/C3;gate=B1:w',
        4,
        [
          [2, 1, 0],
          [3, 7, 6, 10, 14, 15, 11],
          [8, 4, 5, 9, 13, 12],
        ],
        'Medium',
      ],
      'numberlink-signals'
    ),
    lesson(
      [
        '02',
        'Three diamonds',
        'Visit the diamonds for pair 1 in order, starting at either end of the chain.',
        'NL1:1AA1/4/B1BC/2C1;lock=A@B2,A@C2,A@D2',
        4,
        [
          [1, 0, 4, 5, 6, 7, 3, 2],
          [8, 12, 13, 9, 10],
          [11, 15, 14],
        ],
        'Medium',
      ],
      'numberlink-signals'
    ),
    lesson(
      [
        '03',
        'South station',
        'Follow the arrow through the waypoint for pair 2.',
        'NL1:A1BC/A3/B3/2C1;gate=C2:s;lock=B@B3',
        4,
        [
          [0, 1, 5, 4],
          [2, 6, 10, 9, 13, 12, 8],
          [3, 7, 11, 15, 14],
        ],
        'Medium',
      ],
      'numberlink-signals'
    ),
    lesson(
      [
        '04',
        'Trade winds',
        'The westbound gate leads straight across the seam.',
        'NL1:1A2/1B2/BC2/C2A;gate=A2:w;wrap=x',
        4,
        [
          [1, 0, 3, 2, 6, 10, 14, 15],
          [5, 4, 7, 11, 8],
          [9, 13, 12],
        ],
        'Hard',
      ],
      'numberlink-signals'
    ),
    lesson(
      [
        '05',
        'Orbit',
        'Both axes wrap. Find the diamond for pair 1.',
        'NL1:A2B/1AC1/4/BC2;lock=A@D2;wrap=xy',
        4,
        [
          [0, 4, 7, 11, 8, 9, 5],
          [3, 15, 12],
          [6, 10, 14, 2, 1, 13],
        ],
        'Hard',
      ],
      'numberlink-signals'
    ),
  ],
};
export const seams: BundledPuzzlePack = {
  id: 'numberlink-seams',
  title: 'Beyond the edge',
  description: 'Wrap paths through cutouts, portals, bridges and hexes.',
  puzzles: [
    lesson(
      [
        '01',
        'Across the divide',
        'Take pair 1 across the left edge on the bottom row.',
        'NL1:4/1AB1/C2C/2BA;wrap=x',
        4,
        [
          [5, 9, 13, 12, 15],
          [6, 10, 14],
          [8, 4, 0, 1, 2, 3, 7, 11],
        ],
        'Medium',
      ],
      'numberlink-seams'
    ),
    lesson(
      [
        '02',
        'High jump',
        'Send pair 2 through the top edge.',
        'NL1:A2B/4/1C2/CB1A;wrap=y',
        4,
        [
          [0, 4, 5, 6, 7, 11, 10, 14, 15],
          [3, 2, 1, 13],
          [9, 8, 12],
        ],
        'Medium',
      ],
      'numberlink-seams'
    ),
    lesson(
      [
        '03',
        'The well',
        'Skip the two cutouts and link the top and bottom.',
        'NL1:ABC1/4/1C2/A2B;holes=B2,C2;wrap=y',
        4,
        [
          [0, 4, 8, 12],
          [1, 13, 14, 15],
          [2, 3, 7, 11, 10, 9],
        ],
        'Medium',
      ],
      'numberlink-seams'
    ),
    lesson(
      [
        '04',
        'Double jump',
        'Pair 1 uses the portal. Pair 2 crosses the seam twice.',
        'NL1:2AB/2CA/4/2CB;teleport=B1,C3;wrap=x',
        4,
        [
          [2, 1, 10, 11, 7],
          [3, 0, 4, 8, 12, 15],
          [6, 5, 9, 13, 14],
        ],
        'Hard',
      ],
      'numberlink-seams'
    ),
    lesson(
      [
        '05',
        'Flyover',
        'Cross both lanes of the bridge before wrapping vertically.',
        'NL1:4/3A/B1C1/A1BC;bridge=B2;wrap=y',
        4,
        [
          [7, 3, 2, 6, 5, 4, 0, 12],
          [8, 9, 5, 1, 13, 14],
          [10, 11, 15],
        ],
        'Hard',
      ],
      'numberlink-seams'
    ),
    lesson(
      [
        '06',
        'Honeycomb belt',
        'Try a diagonal step through the left edge of the hex grid.',
        'NL1:1A1B/2C1/1C1A/1B2;hex=1;wrap=x',
        4,
        [
          [1, 0, 7, 11],
          [3, 2, 5, 4, 8, 12, 15, 14, 13],
          [6, 10, 9],
        ],
        'Hard',
      ],
      'numberlink-seams'
    ),
  ],
};
