import type { JSX } from '@solidjs/web';

export function printedPicture(game: string): JSX.Element {
  return document
    .querySelector(
      `[data-fresh-landing-shell] [data-game="${game}"] [data-component="GameTile"]`
    )
    ?.cloneNode(true);
}
