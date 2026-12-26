export type CompetitorScreen = {
  readonly screenshot: string;
  readonly label: string;
  readonly story: string;
  readonly storyTitle: string;
};

export const COMPETITOR_CATALOG = 'docs/competitive-intelligence/images';

export const competitorScreens: readonly CompetitorScreen[] = [
  {
    screenshot: 'chess-com-ada7880e4a9b7090.webp',
    label: 'Chess.com play menu',
    story: 'screens-game-home--with-puzzles-and-settings',
    storyTitle: 'Screens/Space/Game home/Home · With puzzles and settings',
  },
  {
    screenshot: 'chess-com-1f8f38c8ca473af7.webp',
    label: 'Chess.com play menu, more open',
    story: 'screens-game-home--shared-choices',
    storyTitle: 'Screens/Space/Game home/Home · Shared choices',
  },
  {
    screenshot: 'chess-com-69b1daa29656156a.webp',
    label: 'Chess.com choose time',
    story: 'screens-matchmaking-home--choose-time-control',
    storyTitle: 'Screens/Space/Matchmaking/Home · Choose time control',
  },
  {
    screenshot: 'chess-com-778f8b0adad42ab5.webp',
    label: 'Chess.com game session setup',
    story: 'screens-game-sessions-setup--host-with-options',
    storyTitle: 'Screens/Space/Game sessions/Setup · Host with options',
  },
  {
    screenshot: 'chess-com-edb0474153ad2cfe.webp',
    label: 'Chess.com play a friend',
    story: 'screens-game-sessions-home--no-game',
    storyTitle: 'Screens/Space/Game sessions/Home · No game',
  },
  {
    screenshot: 'chess-com-72755a3c827a61f2.webp',
    label: 'Chess.com choose a bot',
    story: 'screens-game-sessions-setup--bot-table-many-bots',
    storyTitle: 'Screens/Space/Game sessions/Setup · Bot table many bots',
  },
  {
    screenshot: 'chess-com-626a897c73d4cf6e.webp',
    label: 'Chess.com game against a bot',
    story: 'screens-game-sessions-stage--against-bot',
    storyTitle: 'Screens/Space/Game sessions/Stage · Against bot',
  },
  {
    screenshot: 'chess-com-265bfcb947005777.webp',
    label: 'Chess.com bot game over',
    story: 'screens-game-sessions-result--you-win',
    storyTitle: 'Screens/Space/Game sessions/Result · You win',
  },
  {
    screenshot: 'chess-com-efdaaaf1dbf48d01.webp',
    label: 'Chess.com searching for an opponent',
    story: 'screens-matchmaking-searching--searching',
    storyTitle: 'Screens/Space/Matchmaking/Searching · Searching',
  },
  {
    screenshot: 'chess-com-7c1be49180fb2fe2.webp',
    label: 'Chess.com opponent found',
    story: 'screens-matchmaking-stage--no-moves-yet',
    storyTitle: 'Screens/Space/Matchmaking/Stage · No moves yet',
  },
  {
    screenshot: 'chess-com-04ffd4f02e44205c.webp',
    label: 'Chess.com matched game in play',
    story: 'screens-matchmaking-stage--matched',
    storyTitle: 'Screens/Space/Matchmaking/Stage · Matched',
  },
  {
    screenshot: 'chess-com-00d4f03f65e497c1.webp',
    label: 'Chess.com finished board',
    story: 'screens-games-chess-board--checkmated',
    storyTitle: 'Screens/Space/Boards/Chess/Board · Checkmated',
  },
  {
    screenshot: 'chess-com-d5dfc36c25881fb2.webp',
    label: 'Chess.com game-over result',
    story: 'screens-matchmaking-result--after-the-game',
    storyTitle: 'Screens/Space/Matchmaking/Result · After the game',
  },
  {
    screenshot: 'chess-com-f1f21c3028398e36.webp',
    label: 'Chess.com game review summary',
    story: 'screens-games-chess-review--report',
    storyTitle: 'Screens/Space/Companion/Game review · Report',
  },
  {
    screenshot: 'chess-com-63988e1240fadfa2.webp',
    label: 'Chess.com coach on one move',
    story: 'screens-games-chess-review--slip',
    storyTitle: 'Screens/Space/Companion/Game review · Slip',
  },
  {
    screenshot: 'chess-com-08571dda01624b20.webp',
    label: 'Chess.com coach beside the board',
    story: 'screens-games-chess-companion--last-move',
    storyTitle: 'Screens/Space/Companion/Playing a bot · Last move',
  },
  {
    screenshot: 'chess-com-823ac4d93628ed66.webp',
    label: 'Chess.com coach during a game',
    story: 'screens-games-chess-companion--hint-move',
    storyTitle: 'Screens/Space/Companion/Playing a bot · Hint move',
  },
  {
    screenshot: 'chess-com-ddb7dc5c06e07b0b.webp',
    label: 'Chess.com puzzle in play',
    story: 'screens-puzzle-feed-stage--solving',
    storyTitle: 'Screens/Space/Puzzle Practice/Puzzle Feed/Stage · Solving',
  },
  {
    screenshot: 'chess-com-ad1cea3799b96649.webp',
    label: 'Chess.com puzzle hint',
    story: 'screens-puzzle-feed-stage--ask-for-hint',
    storyTitle:
      'Screens/Space/Puzzle Practice/Puzzle Feed/Stage · Ask for hint',
  },
  {
    screenshot: 'chess-com-da7a221f4a3fb87d.webp',
    label: 'Chess.com puzzle hint on the board',
    story: 'screens-puzzle-feed-stage--hint',
    storyTitle: 'Screens/Space/Puzzle Practice/Puzzle Feed/Stage · Hint',
  },
  {
    screenshot: 'chess-com-780d96d41eab04a1.webp',
    label: 'Chess.com puzzle solved',
    story: 'screens-puzzle-feed-stage--correct-move',
    storyTitle:
      'Screens/Space/Puzzle Practice/Puzzle Feed/Stage · Correct move',
  },
  {
    screenshot: 'chess-com-3235253fd2c825fb.webp',
    label: 'Chess.com ratings list',
    story: 'screens-matchmaking-home--ratings',
    storyTitle: 'Screens/Space/Matchmaking/Home · Ratings',
  },
  {
    screenshot: 'flow-free-fbdf3ab04ce23cae.webp',
    label: 'Flow Free pack list',
    story: 'screens-puzzle-packs-home--populated',
    storyTitle: 'Screens/Space/Puzzle Practice/Puzzle Packs/Home · Populated',
  },
  {
    screenshot: 'flow-free-a3f2d9503bc246bd.webp',
    label: 'Flow Free puzzle grid in a pack',
    story: 'screens-games-numberlink-catalog--first-threads',
    storyTitle: 'Screens/Space/Boards/Numberlink/Catalog · First threads',
  },
  {
    screenshot: 'flow-free-30f8cf37501bb34f.webp',
    label: 'Flow Free puzzle in play',
    story: 'screens-games-numberlink-puzzle--fresh',
    storyTitle: 'Screens/Space/Boards/Numberlink/Puzzle · Fresh',
  },
  {
    screenshot: 'flow-free-04b7c4f9bf054a89.webp',
    label: 'Flow Free puzzle partly linked',
    story: 'screens-games-numberlink-puzzle--in-progress',
    storyTitle: 'Screens/Space/Boards/Numberlink/Puzzle · In progress',
  },
  {
    screenshot: 'flow-free-8732bea7a618649c.webp',
    label: 'Flow Free level complete',
    story: 'screens-games-numberlink-puzzle--next-puzzle',
    storyTitle: 'Screens/Space/Boards/Numberlink/Puzzle · Next puzzle',
  },
  {
    screenshot: 'unblock-me-c1a64f4fecf717b0.webp',
    label: 'Unblock Me puzzle list',
    story: 'screens-games-sokoban-catalog--first-warehouse',
    storyTitle: 'Screens/Space/Boards/Sokoban/Catalog · First warehouse',
  },
  {
    screenshot: 'unblock-me-291ad274675a207a.webp',
    label: 'Unblock Me puzzle in play',
    story: 'screens-games-sokoban-puzzle--fresh',
    storyTitle: 'Screens/Space/Boards/Sokoban/Puzzle · Fresh',
  },
  {
    screenshot: 'words-with-friends-25f5cc83021782a0.webp',
    label: 'Words With Friends games in progress',
    story: 'screens-history-games--populated',
    storyTitle: 'Screens/Space/History/Games · Populated',
  },
  {
    screenshot: 'words-with-friends-92a9149d40b14e57.webp',
    label: 'Words With Friends board in play',
    story: 'screens-games-word-tiles-board--your-turn',
    storyTitle: 'Screens/Space/Boards/Word Tiles/Board · Your turn',
  },
];
