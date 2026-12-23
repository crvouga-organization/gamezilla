export function puzzleAvailabilityMessage(
  connectivity: 'online' | 'offline'
): string {
  return connectivity === 'online'
    ? 'This puzzle is not available. Choose another available puzzle.'
    : 'Reconnect to get this puzzle. Your saved attempts are kept.';
}
