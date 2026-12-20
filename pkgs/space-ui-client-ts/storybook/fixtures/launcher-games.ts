import type { SpaceLauncherGame } from '../../src/space-launcher/index';

export const SPACE_EXAMPLE_LAUNCHER_GAMES: readonly SpaceLauncherGame[] = [
  {
    key: 'chess',
    name: 'Chess',
    players: { counts: [2], bots: true },
  },
  {
    key: 'connect-four',
    name: 'Connect Four',
    players: { counts: [2], bots: true },
  },
  {
    key: 'battleship',
    name: 'Battleship',
    players: { counts: [2], bots: true },
  },
  {
    key: 'pong',
    name: 'Pong',
    players: { counts: [2], bots: true },
  },
  {
    key: 'quoridor',
    name: 'Quoridor',
    players: { counts: [2, 4], bots: true },
  },
  {
    key: 'word-tiles',
    name: 'Word Tiles',
    players: { counts: [2, 3, 4], bots: false },
  },
  {
    key: 'light-cycles',
    name: 'Light Cycles',
    players: { counts: [2, 3, 4], bots: false },
  },
  {
    key: 'hearts',
    name: 'Hearts',
    players: { counts: [4], bots: true },
  },
  {
    key: 'numberlink',
    name: 'Numberlink',
    players: { counts: [1], bots: false },
  },
  {
    key: 'sokoban',
    name: 'Sokoban',
    players: { counts: [1], bots: false },
  },
];
