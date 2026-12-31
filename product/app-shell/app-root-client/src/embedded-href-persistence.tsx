import { createSteadyEffect } from '@platform/clock-client/steady';
import { useKv } from '@platform/kv-client/solid';
import { writeEmbeddedHref } from '@product/app-root-shared/embedded-href';
import { useLocation } from '@solidjs/router';
import type { JSX } from '@solidjs/web';

function locationHref(pathname: string, search: string, hash: string): string {
  return `${pathname}${search}${hash}`;
}

export function EmbeddedHrefPersistence(): JSX.Element {
  const kv = useKv();
  const location = useLocation();
  createSteadyEffect(
    () => locationHref(location.pathname, location.search, location.hash),
    (href) => {
      void writeEmbeddedHref(kv, href);
    }
  );
  return null;
}
