import {
  requestHref,
  tryParseUrl,
} from '@platform/http-client-shared/origin-href';
import { PUBLIC_ANSWERS_PATH } from '@platform/sync-engine-results-shared/public-answers-path';
import { COMPANION_AUDIO_PATH } from './release-files-url';

const API_PATH = /^\/api\//u;
const PATHS_FOR_EVERYONE = [PUBLIC_ANSWERS_PATH, COMPANION_AUDIO_PATH];

function isForEveryone(path: string): boolean {
  return PATHS_FOR_EVERYONE.some(
    (shared) => path === shared || path.startsWith(`${shared}/`)
  );
}

export function personalApiPath(input: RequestInfo | URL): string | null {
  const href = requestHref(input);
  const path = tryParseUrl(href)?.pathname ?? href;
  return API_PATH.test(path) && !isForEveryone(path) ? path : null;
}
