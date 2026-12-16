export const battleshipBoard = {
  fleetHit: [
    'Direct hit. Try the open squares right beside it.',
    'Nice hit. Probe around it to find direction.',
    "You've got a hit. Stay on that ship.",
  ],
  fleetLine: [
    'Two hits aligned. Follow that line along.',
    "You've found its direction. Keep checking that row.",
    'Stay along that line until the ship sinks.',
  ],
  fleetSunk: [
    'Ship sunk. Back out to open water.',
    'Nice sink. Now hunt for the remaining fleet.',
    "That one's down. Spread shots across open lanes.",
  ],
} as const;

export const battleshipMoments = {
  battleshipStart: [
    'Spread shots across open water to locate ships.',
    'A checkerboard search catches every ship eventually.',
    'Hunt wide first, then finish what you hit.',
  ],
  battleshipWin: [
    'Whole fleet sunk. Really sharp searching.',
    'Last ship down. Your search paid off cleanly.',
    'Clean sweep across the board. Well played.',
  ],
  battleshipLose: [
    'They found your fleet first. Close race.',
    'Your fleet went down. Ready for a fresh search?',
    'Hard luck. Their shots landed well this round.',
  ],
  battleshipIdle: [
    'Look for the widest open water left.',
    'Check if any earlier hits remain unfinished.',
    'Pick a square with plenty of room around it.',
  ],
} as const;
