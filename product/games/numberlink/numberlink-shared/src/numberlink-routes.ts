import type { BundledPuzzlePack } from '@platform/turn-game-shared/game-puzzle-packs';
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
export const overpasses: BundledPuzzlePack = {
  id: 'numberlink-overpasses',
  title: 'Overpasses',
  description: 'Cross straight through both lanes of each bridge.',
  puzzles: [
    lesson(
      [
        '01',
        'Two lanes',
        'Send one path north to south and another east to west.',
        'NL1:A1BC/B3/2C1/1A2;bridge=B2',
        4,
        [
          [0, 1, 5, 9, 8, 12, 13],
          [2, 6, 5, 4],
          [3, 7, 11, 15, 14, 10],
        ],
        'Easy',
      ],
      'numberlink-overpasses'
    ),
    lesson(
      [
        '02',
        'Missing corner',
        'Keep the top left empty and cross near the bottom right.',
        'NL1:4/2AB/B3/C1AC;bridge=C3;holes=A1',
        4,
        [
          [6, 10, 14],
          [7, 3, 2, 1, 5, 4, 8],
          [12, 13, 9, 10, 11, 15],
        ],
        'Medium',
      ],
      'numberlink-overpasses'
    ),
    lesson(
      [
        '03',
        'Roadblock',
        'A short wall separates two paths on the left.',
        'NL1:A2B/B3/1CAC/4;bridge=C2;walls=A2-A3',
        4,
        [
          [0, 1, 2, 6, 10],
          [3, 7, 6, 5, 4],
          [9, 8, 12, 13, 14, 15, 11],
        ],
        'Medium',
      ],
      'numberlink-overpasses'
    ),
    lesson(
      [
        '04',
        'Flying junction',
        'Use both bridge lanes and a jump to the far corner.',
        'NL1:A2B/4/1AC1/1CB1;bridge=B2;teleport=C1,D4',
        4,
        [
          [0, 1, 5, 9],
          [3, 2, 15, 14],
          [10, 11, 7, 6, 5, 4, 8, 12, 13],
        ],
        'Hard',
      ],
      'numberlink-overpasses'
    ),
  ],
};
export const honeycomb: BundledPuzzlePack = {
  id: 'numberlink-honeycomb',
  title: 'Honeycomb',
  description: 'Explore diagonal routes on a six-neighbor grid.',
  puzzles: [
    lesson(
      [
        '01',
        'First slant',
        'Look for a diagonal step beside the top edge.',
        'NL1:2A1/A2B/2BC/2C1;hex=1',
        4,
        [
          [2, 1, 0, 4],
          [7, 3, 6, 5, 9, 8, 12, 13, 10],
          [11, 15, 14],
        ],
        'Easy',
      ],
      'numberlink-honeycomb'
    ),
    lesson(
      [
        '02',
        'Clipped comb',
        'Follow the long way around the two missing corners.',
        'NL1:2A1/ABC1/2C1/2B1;hex=1;holes=A1,D4',
        4,
        [
          [2, 1, 4],
          [5, 9, 8, 12, 13, 14],
          [6, 3, 7, 11, 10],
        ],
        'Medium',
      ],
      'numberlink-honeycomb'
    ),
    lesson(
      [
        '03',
        'Wax wall',
        'Use a diagonal to skirt the wall in the second row.',
        'NL1:2A1/B1A1/B1C1/C3;hex=1;walls=B2-C2',
        4,
        [
          [2, 3, 7, 6],
          [4, 0, 1, 5, 9, 8],
          [10, 11, 15, 14, 13, 12],
        ],
        'Medium',
      ],
      'numberlink-honeycomb'
    ),
    lesson(
      [
        '04',
        'Hive tunnel',
        'Link the adjacent ones by taking a detour through the portal.',
        'NL1:1AA1/4/1BC1/B2C;hex=1;teleport=A2,D3',
        4,
        [
          [1, 0, 4, 11, 7, 3, 6, 5, 2],
          [9, 8, 12],
          [10, 13, 14, 15],
        ],
        'Hard',
      ],
      'numberlink-honeycomb'
    ),
  ],
};
export const silhouettes: BundledPuzzlePack = {
  id: 'numberlink-silhouettes',
  title: 'Silhouettes',
  description: 'Trace the outline of each cutout.',
  puzzles: [
    lesson(
      [
        '01',
        'Rounded corners',
        'Use the middle two columns to reach the top and bottom.',
        'NL1:2A1/B1AC/2C1/2B1;holes=A1,A4,D1,D4',
        4,
        [
          [2, 1, 5, 6],
          [4, 8, 9, 13, 14],
          [7, 11, 10],
        ],
        'Easy',
      ],
      'numberlink-silhouettes'
    ),
    lesson(
      [
        '02',
        'Hollow center',
        'Connect the top pair around the gap.',
        'NL1:4/A2A/BBCC/4;holes=B2,C2',
        4,
        [
          [4, 0, 1, 2, 3, 7],
          [8, 12, 13, 9],
          [10, 14, 15, 11],
        ],
        'Medium',
      ],
      'numberlink-silhouettes'
    ),
    lesson(
      [
        '03',
        'Staircase',
        'Work inward from the bottom edge.',
        'NL1:3A/1A1B/2B1/C2C;holes=A1,B1,A2',
        4,
        [
          [3, 2, 6, 5],
          [7, 11, 10],
          [12, 8, 9, 13, 14, 15],
        ],
        'Medium',
      ],
      'numberlink-silhouettes'
    ),
    lesson(
      [
        '04',
        'Hourglass',
        'Leave room for a turn between the two straight sides.',
        'NL1:A2B/4/1CC1/A2B;holes=B1,C1,B4,C4',
        4,
        [
          [0, 4, 8, 12],
          [3, 7, 11, 15],
          [9, 5, 6, 10],
        ],
        'Hard',
      ],
      'numberlink-silhouettes'
    ),
  ],
};
export const portals: BundledPuzzlePack = {
  id: 'numberlink-portals',
  title: 'Portals',
  description: 'Travel between matching letters to fill distant cells.',
  puzzles: [
    lesson(
      [
        '01',
        'Corner jump',
        'Jump from one corner to its opposite.',
        'NL1:4/A1B1/1CB1/1AC1;teleport=A1,D4',
        4,
        [
          [4, 8, 12, 13],
          [6, 2, 3, 7, 11, 10],
          [9, 5, 1, 0, 15, 14],
        ],
        'Easy',
      ],
      'numberlink-portals'
    ),
    lesson(
      [
        '02',
        'Divided rim',
        'The wall closes the direct route across the top.',
        'NL1:A3/B1BC/2A1/3C;teleport=D1,A4;walls=B1-C1',
        4,
        [
          [0, 1, 5, 9, 13, 14, 10],
          [4, 8, 12, 3, 2, 6],
          [7, 11, 15],
        ],
        'Medium',
      ],
      'numberlink-portals'
    ),
    lesson(
      [
        '03',
        'Side door',
        'Pass the gap by traveling between the outer columns.',
        'NL1:4/2A1/BC2/1BCA;holes=B2;teleport=A2,D3',
        4,
        [
          [6, 7, 3, 2, 1, 0, 4, 11, 15],
          [8, 12, 13],
          [9, 10, 14],
        ],
        'Medium',
      ],
      'numberlink-portals'
    ),
    lesson(
      [
        '04',
        'Double transfer',
        'Use both pairs of portals on one path.',
        'NL1:4/A1AB/CB2/1C2;teleport=A1,D4,D1,A4',
        4,
        [
          [4, 5, 6],
          [7, 11, 10, 9],
          [8, 12, 3, 2, 1, 0, 15, 14, 13],
        ],
        'Hard',
      ],
      'numberlink-portals'
    ),
  ],
};
export const routePacks = [
  signals,
  seams,
  overpasses,
  honeycomb,
  silhouettes,
  portals,
] as const;
