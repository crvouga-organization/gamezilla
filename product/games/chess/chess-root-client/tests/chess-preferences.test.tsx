import { describe, expect, test } from 'bun:test';
import {
  assertGameSettings,
  type GameSettingsRow,
} from '@product/game-menu-client/game-settings';
import { chessGameClient } from '../src/chess-game-client';
import { chessPresentation } from '../src/chess-game-presentation';
import { chessSettings } from '../src/chess-settings';

function preferenceName(preference: { readonly name: string }): string {
  return preference.name;
}

function rowPreferences(row: GameSettingsRow): [string, string[]] {
  return [
    row.key,
    row.opens.kind === 'preferences'
      ? row.opens.preferences.map(preferenceName)
      : [],
  ];
}

describe("chess's settings", () => {
  test('are declared by the game client and accepted by the platform', () => {
    expect(chessGameClient.id).toBe('chess');
    expect(() => {
      assertGameSettings('chess', chessSettings);
    }).not.toThrow();
  });

  test('group ten preferences into a board row and a moves row', () => {
    expect(chessSettings.rows.map(rowPreferences)).toEqual([
      [
        'board',
        [
          'board-theme',
          'piece-set',
          'coordinates',
          'coordinate-placement',
          'last-move',
          'legal-moves',
        ],
      ],
      ['moves', ['confirm-moves', 'premoves', 'auto-queen', 'animation']],
    ]);
  });

  test('reports material advantage and captured pieces on seats', () => {
    const fen =
      'rnb1kbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3';
    expect(chessPresentation.frame.seats.stat(fen, 'white')?.value).toBe('+9');
    expect(chessPresentation.frame.seats.stat(fen, 'black')).toBeNull();
    expect(chessPresentation.frame.seats.facts(fen, 'white', [])).toEqual([
      '♛',
    ]);
    expect(chessPresentation.frame.seats.facts(fen, 'black', [])).toEqual([]);
  });
});
