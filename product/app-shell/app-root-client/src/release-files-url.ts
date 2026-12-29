import { RELEASE_RECORDINGS_DIRECTORY } from '@platform/tts-shared/recording-files';
import {
  apiHost,
  webOrigin,
  websiteHosts,
} from '@product/product-identity-shared/brand-hosts';

export const COMPANION_AUDIO_PATH = '/api/tts/audio';

export function releaseFilesUrl(
  serverUrl: string,
  pageOrigin: string
): string | null {
  const released = [apiHost(), ...websiteHosts()];
  if (!released.includes(new URL(serverUrl).hostname)) return null;
  const page = new URL(pageOrigin);
  return websiteHosts().includes(page.hostname) ? page.origin : webOrigin();
}

export function companionRecordingsUrl(
  serverUrl: string,
  pageOrigin: string
): string {
  const files = releaseFilesUrl(serverUrl, pageOrigin);
  return files === null
    ? `${serverUrl}${COMPANION_AUDIO_PATH}`
    : `${files}/${RELEASE_RECORDINGS_DIRECTORY}`;
}
