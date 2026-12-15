export const battleshipBoard = {
  fleetSearch: [
    'Search on a checkerboard. Every ship crosses it.',
    'Aim where the most ships could still fit.',
    'Open water hides ships. Tight gaps rarely do.',
    'Spread your shots out while you hunt.',
    'Misses tell you where ships cannot be.',
    'The middle fits more ships than the edges.',
    'Big empty areas are the best targets.',
  ],
  fleetHit: [
    'A hit. Now try the squares beside it.',
    'Switch from hunting to finishing.',
    'Which way does that ship run?',
    'Check the four neighbors of that hit.',
    'Stay on that ship until it sinks.',
    'Hit. Finish this ship before hunting again.',
  ],
  fleetLine: [
    'Two in a row. Keep going down the line.',
    'You found its direction. Follow it.',
    'Try both ends of that line.',
    'If one end misses, turn around.',
    'That ship is almost found. Stay on the line.',
  ],
  fleetSunk: [
    'Ship down. Back to the search.',
    'One less ship. Which lengths are left?',
    'Sunk. Any stray hits nearby belong to another.',
    'Now hunt for the next one.',
    'With small ships gone, spread your shots wider.',
    'Sunk. Back to the checkerboard.',
  ],
} as const;

export const battleshipMoments = {
  battleshipStart: [
    'Hunt first, then finish what you hit.',
    'Find the fleet before they find yours.',
    'Start wide. Every ship is at least two long.',
    'Battle stations. Spread out your first shots.',
    'Checkerboard shots find every ship.',
    'Sink their fleet before they sink yours.',
  ],
  battleshipWin: [
    'Whole fleet sunk. Sharp searching.',
    'Last ship down. That hunt paid off.',
    'You found every ship first.',
    'Fleet cleared. Good game.',
    'Every ship found. Clean hunting.',
    'You cleared the sea first.',
  ],
  battleshipLose: [
    'They found your fleet first. Close race?',
    'Your ships are down. The next search is fresh.',
    'Sunk this time. Your fleet held on long.',
    'They got there first. Your search was close.',
    'Hard luck. Their shots fell well this time.',
  ],
  battleshipIdle: [
    'Where could the longest ship still fit?',
    'Pick the square with the most room around it.',
    'Any loose hits left to finish?',
    'Which open area could hold a ship?',
    'Follow up on any unsunk hits.',
  ],
} as const;
