import type { SpaceGame } from '../../src/space-types';

export type ExampleLauncherGame = Pick<SpaceGame, 'key' | 'name' | 'players'>;

export const SPACE_EXAMPLE_LAUNCHER_GAMES: readonly ExampleLauncherGame[] = [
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
    players: { counts: [2, 3, 4], bots: true },
  },
  {
    key: 'light-cycles',
    name: 'Light Cycles',
    players: { counts: [2, 3, 4], bots: true },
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
