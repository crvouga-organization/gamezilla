import type { Driver } from '@platform/ui-testing-shared/driver';
import type { ContentJourneySection } from '@product/game-puzzle-harness/content-journey-device';
import {
  openContentLibrary,
  openContentSpace,
} from './content-library-navigation';
import type { JourneyHost } from './journey-types';

export function openNumberlinkLibrary(
  ui: Driver,
  section: ContentJourneySection
): Promise<void> {
  return openContentLibrary(ui, 'numberlink', section);
}

export function openNumberlinkSpace(
  host: Pick<JourneyHost, 'openLink' | 'act'>,
  link: string,
  section: ContentJourneySection
): Promise<void> {
  return openContentSpace(host, link, 'numberlink', section);
}
