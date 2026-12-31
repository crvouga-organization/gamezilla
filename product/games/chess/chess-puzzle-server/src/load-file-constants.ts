export const CHESS_LIBRARY_FILE = 'scripts/fixtures/chess-library.csv.zst';

export const CHESS_PUZZLES_LOAD_FILE_RELATIVE =
  'scripts/fixtures/chess-puzzles.load.csv';

export const CHESS_PUZZLES_LOAD_EXPORT_LIMIT = 2000;

export const CHESS_PUZZLES_LOAD_CSV_COLUMNS = [
  'id',
  'fen',
  'moves',
  'rating',
  'rating_deviation',
  'popularity',
  'nb_plays',
  'themes',
  'game_url',
  'opening_tags',
] as const;
