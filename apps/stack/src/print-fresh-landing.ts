// @io-wall-ok process

import { renderMarkup } from '@platform/bun-test-solid-client/render';
import { publicDocuments } from '@product/app-root-client/public-documents';
import { FreshLandingHome } from '@product/app-shell-client/fresh-landing-home';
import { loadGamePictures } from '@product/collab-ui-client/game-picture';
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

process.stdout.write(JSON.stringify(output), () => process.exit(0));
