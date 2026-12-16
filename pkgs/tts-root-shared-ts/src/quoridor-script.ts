export const quoridorBoard = {
  pathWin: [
    'You can reach the goal on this move.',
    'One step finishes the race. Take it.',
    'The finish line is right in front of you.',
  ],
  pathBlock: [
    "They're one step away. Block them with a wall.",
    'Close that route now before they cross.',
    'Only a wall stops them from winning next.',
  ],
  pathJump: [
    'A jump is open. It saves a step.',
    'Use their pawn as a bridge to advance.',
    'Check where that jump moves your route ahead.',
  ],
} as const;

export const quoridorMoments = {
  quoridorStart: [
    'Race across the board and save walls wisely.',
    'Shortest path wins. Save walls for key turns.',
    'Advance early and count both routes each turn.',
  ],
  quoridorHillStart: [
    'Race for the center hill. Watch every route.',
    'Control the approach and save walls for leaders.',
    'Five walls each. Spend them where they count.',
  ],
  quoridorWin: [
    'You crossed first. Really smart routing.',
    'Race won. Your walls did their job.',
    'Clean path to the finish. Well played.',
  ],
  quoridorHillWin: [
    'You reached the hill first. Well raced.',
    'Center taken cleanly. Nice wall timing.',
    'First to the hill. Great match.',
  ],
  quoridorLose: [
    'They reached the finish first. Close race.',
    'Their walls held up. Ready for another run?',
    'Tough finish. You kept the race close.',
  ],
  quoridorIdle: [
    'Count both shortest routes before deciding.',
    'Check whether moving or walling gains more.',
    'See which wall adds the biggest detour.',
  ],
} as const;
