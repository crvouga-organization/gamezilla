type PublicBoard = { gameId: string; position: string };

const MEN = '(?:[prnbqkPRNBQK1-8]{1,8}/){7}[prnbqkPRNBQK1-8]{1,8} [wb]';
const COUNTS = '(?:-|[a-h][36]) \\d{1,6} \\d{1,6}';
const FEN = new RegExp(`^${MEN} (?:-|[KQkq]{1,4}) ${COUNTS}$`);
const CHESS960 = new RegExp(
  `^${MEN} (?:-|[A-Ha-h]{1,4}) ${COUNTS} 960:\\d{1,3}$`
);
const CLASSIC = /^c4:1:[0-6]{0,42}$/;

function isChess(position: string): boolean {
  return FEN.test(position) || CHESS960.test(position);
}

export function publicBoard(position: string): string | null {
  if (CLASSIC.test(position)) return '4-' + position.slice(5);
  if (!isChess(position)) return null;
  const [ranks, ...fields] = position.replace(' 960:', ' 960-').split(' ');
  return [ranks?.replaceAll('/', '-'), ...fields].join('_');
}

export function readBoard(token: string): PublicBoard | null {
  if (!token || token.length > 128) return null;
  if (token.startsWith('4-') && !token.includes('_')) {
    const position = 'c4:1:' + token.slice(2);
    return CLASSIC.test(position) ? { gameId: 'connect-four', position } : null;
  }
  const [ranks, ...fields] = token.split('_');
  const position = [ranks?.replaceAll('-', '/'), ...fields]
    .join(' ')
    .replace(' 960-', ' 960:');
  return isChess(position) && publicBoard(position) === token
    ? { gameId: 'chess', position }
    : null;
}
