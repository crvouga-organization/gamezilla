export function gamesSharingAllowance<Game>(
  games: readonly Game[]
): readonly Game[] {
  return games.length >= 2 ? games : [];
}
