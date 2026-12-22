import type { JSX } from '@solidjs/web';

/**
 * A copy of the board printed for a game on a first visit. The app shows it
 * where it draws that board itself, until its own artwork has downloaded.
 */
export function printedPicture(game: string): JSX.Element {
  return document
    .querySelector(
      `[data-fresh-landing-shell] [data-game="${game}"] [data-component="GameTile"]`
    )
    ?.cloneNode(true);
}
