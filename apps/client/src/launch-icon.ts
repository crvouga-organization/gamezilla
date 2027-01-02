import type { LaunchIconVariant } from '@platform/ui-shared/app-icon';

// The launch icon is switched among the variants pre-bundled in the
// native build (iOS alternate icons, Android activity aliases). Changing
// this constant ships through the next OTA update and takes effect on
// the next launch — no store build needed. A new icon design still
// requires a native build to add it as a variant.
export const LAUNCH_ICON_VARIANT: LaunchIconVariant = 'violet';
