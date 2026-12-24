import {
  GamePreferencesDevice,
  type SavedPreference,
} from '@product/game-menu-client/game-preferences-device';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type { JSX } from '@solidjs/web';

export function renderInDevice(
  ui: () => JSX.Element,
  saved?: readonly SavedPreference[]
) {
  return renderWithI18n(() => (
    <GamePreferencesDevice saved={saved}>{ui()}</GamePreferencesDevice>
  ));
}
