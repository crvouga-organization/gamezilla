type PublicBoard = { gameId: string; position: string };

const FEN =
  /^(?:[prnbqkPRNBQK1-8]{1,8}\/){7}[prnbqkPRNBQK1-8]{1,8} [wb] (?:-|[KQkq]{1,4}) (?:-|[a-h][36]) \d{1,6} \d{1,6}$/;
const CLASSIC = /^c4:1:[0-6]{0,42}$/;

export function publicBoard(position: string): string | null {
  if (CLASSIC.test(position)) return '4-' + position.slice(5);
  if (!FEN.test(position)) return null;
  const [ranks, ...fields] = position.split(' ');
  return [ranks?.replaceAll('/', '-'), ...fields].join('_');
}

export function readBoard(token: string): PublicBoard | null {
  if (!token || token.length > 128) return null;
  if (token.startsWith('4-') && !token.includes('_')) {
    const position = 'c4:1:' + token.slice(2);
    return CLASSIC.test(position) ? { gameId: 'connect-four', position } : null;
  }
  const [ranks, ...fields] = token.split('_');
  const position = [ranks?.replaceAll('-', '/'), ...fields].join(' ');
  return FEN.test(position) && publicBoard(position) === token
    ? { gameId: 'chess', position }
    : null;
}
