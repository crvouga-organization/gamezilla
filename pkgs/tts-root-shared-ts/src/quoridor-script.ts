export const quoridorBoard = {
  pathRace: [
    'Even race. Count both shortest paths.',
    'Same distance. The next wall matters.',
    'Neck and neck. Walls will decide this.',
    'Who gets there first without a wall?',
    'Sideways steps usually waste a turn.',
    'Tied race. Be first to use walls well.',
  ],
  pathAhead: [
    'Your path is shorter. Keep walking.',
    'You lead the race. Do not stop to build.',
    'Ahead by steps. Make them spend walls.',
    'Shorter route. Stay on it.',
    'Leading. Keep the way behind you closed.',
  ],
  pathBehind: [
    'They are ahead. Look for a detour to force.',
    'Behind in the race. Count every step.',
    'Find the route with the fewest steps left.',
    'A jump could swing the race.',
  ],
  pathWin: [
    'You can reach the goal this move.',
    'One step wins it. Take it.',
    'The finish is right there.',
    'This move ends the race.',
  ],
  pathBlock: [
    'They win next move unless you wall them.',
    'Block now. Their goal is one step away.',
    'Close that last step with a wall.',
    'Only a wall saves this one.',
  ],
  pathJump: [
    'A jump is open. It skips a whole step.',
    'Use their pawn as a stepping stone.',
    'Jumping could shorten your route.',
    'Check where the jump lands you.',
  ],
  pathWalls: [
    'A good wall costs them more than you.',
    'Which wall adds the most to their path?',
    'Count their detour before you place it.',
    'Walls are precious. Make this one count.',
    'Two walls can make a long corridor.',
    'Save some walls for the endgame.',
    'Place walls that block their shortest route.',
  ],
} as const;

export const quoridorMoments = {
  quoridorStart: [
    'Race to the far side. Save your walls.',
    'Shortest path wins. Walls slow them down.',
    'Walk first. Build walls when they matter.',
    'Ten walls each. Spend them wisely.',
    'Count paths every turn. Walls change everything.',
    'March forward. Walls are for later.',
  ],
  quoridorHillStart: [
    'Race for the hill in the middle.',
    'Everyone wants the center. Watch every route.',
    'Five walls each. Use them on the leader.',
  ],
  quoridorWin: [
    'You crossed first. Smart route.',
    'Race won. Your walls did their job.',
    'You got there first. Good game.',
    'Every step counted. Well raced.',
    'First across. Great race.',
    'You read the board well. Race won.',
  ],
  quoridorHillWin: [
    'You took the hill first.',
    'King of the hill. Well raced.',
    'Center reached. Nice routing.',
  ],
  quoridorLose: [
    'They reached it first. Close race?',
    'Their route held up. Count walls earlier next time.',
    'Beaten to the finish. The next race is fresh.',
    'Their walls slowed you down. Tough to beat.',
    'Close race. You made them work for it.',
  ],
  quoridorIdle: [
    'Count both paths, then decide.',
    'Move, or build a wall?',
    'Which wall makes their path longest?',
    'Who is ahead right now?',
    'Is a wall worth a turn here?',
  ],
} as const;
