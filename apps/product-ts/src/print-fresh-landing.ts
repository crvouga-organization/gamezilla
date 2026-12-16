// @io-wall-ok process
import { FreshLandingHome } from '@libs/runtime-client-ts/fresh-landing-home';
import { renderMarkup } from '@pkgs/bun-test-solid-client-ts/render';
import { createComponent } from 'solid-js';

const ready = (container: HTMLElement): boolean =>
  container.querySelector('[data-testid="spaces-list-ready"]') !== null;

const output = {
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
