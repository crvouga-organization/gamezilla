// @io-wall-ok process
import { publicDocuments } from '@product/app-client/public-documents';
import { FreshLandingHome } from '@product/runtime-client/fresh-landing-home';
import { renderMarkup } from '@platform/bun-test-solid-client/render';
import { loadGamePictures } from '@platform/collab-ui-client/game-picture';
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
