// @io-wall-ok process
import { publicDocuments } from '@libs/app-root-client-ts/public-documents';
import { FreshLandingHome } from '@libs/runtime-client-ts/fresh-landing-home';
import { renderMarkup } from '@pkgs/bun-test-solid-client-ts/render';
import { loadGamePictures } from '@pkgs/collab-ui-client-ts/game-picture';
import { createComponent } from 'solid-js';

const ready = (container: HTMLElement): boolean =>
  container.querySelector('[data-testid="spaces-list-ready"]') !== null;

await loadGamePictures();

const output = {
  documents: publicDocuments(),
  compact: await renderMarkup(
    () =>
      createComponent(FreshLandingHome, {
        viewport: { width: 390, height: 844 },
      }),
    ready
  ),
  wide: await renderMarkup(
    () =>
      createComponent(FreshLandingHome, {
        viewport: { width: 1440, height: 900 },
      }),
    ready
  ),
};

process.stdout.write(JSON.stringify(output));
process.exit(0);
