import type { Clock } from '@platform/clock-shared/types';
import type { HapticKind, HapticsPort } from '@platform/device-shared/haptics';
import { semanticWeightFor } from '@platform/sounds-shared/semantic-sound';
import type { PlaySoundOptions } from '@platform/sounds-shared/sound-engine';
import type { SoundThemeId } from '@platform/sounds-shared/sound-presets';
import {
  type FeedbackEventId,
  type SoundId,
  sounds,
} from '@platform/sounds-shared/sounds.generated';
import type { UiCue, UiCuePort } from '@platform/ui-client/theme-context';
import { untrack } from 'solid-js';
import { createUiCuePort } from './ui-cue-policy';

export function uiSoundFor(cue: UiCue, theme?: SoundThemeId): SoundId | null {
  return sounds.eventIdFor(`ui.${cue}`, theme);
}

export const UI_SOUND_THEME: Readonly<Record<UiCue, SoundId | null>> = {
  press: sounds.eventIdFor('ui.press'),
  'press-primary': sounds.eventIdFor('ui.press-primary'),
  'press-secondary': sounds.eventIdFor('ui.press-secondary'),
  'press-destructive': sounds.eventIdFor('ui.press-destructive'),
  tab: sounds.eventIdFor('ui.tab'),
  forward: sounds.eventIdFor('ui.forward'),
  back: sounds.eventIdFor('ui.back'),
  'page-forward': sounds.eventIdFor('ui.page-forward'),
  'page-back': sounds.eventIdFor('ui.page-back'),
  'modal-open': sounds.eventIdFor('ui.modal-open'),
  'modal-close': sounds.eventIdFor('ui.modal-close'),
  'menu-open': sounds.eventIdFor('ui.menu-open'),
  expand: sounds.eventIdFor('ui.expand'),
  collapse: sounds.eventIdFor('ui.collapse'),
  pick: sounds.eventIdFor('ui.pick'),
  choose: sounds.eventIdFor('ui.choose'),
  'toggle-on': sounds.eventIdFor('ui.toggle-on'),
  'toggle-off': sounds.eventIdFor('ui.toggle-off'),
  'check-on': sounds.eventIdFor('ui.check-on'),
  'check-off': sounds.eventIdFor('ui.check-off'),
  tick: sounds.eventIdFor('ui.tick'),
  commit: sounds.eventIdFor('ui.commit'),
  'step-up': sounds.eventIdFor('ui.step-up'),
  'step-down': sounds.eventIdFor('ui.step-down'),
  'picker-open': sounds.eventIdFor('ui.picker-open'),
  'picker-select': sounds.eventIdFor('ui.picker-select'),
  'validation-error': sounds.eventIdFor('ui.validation-error'),
  'validation-success': sounds.eventIdFor('ui.validation-success'),
  success: sounds.eventIdFor('ui.success'),
  error: sounds.eventIdFor('ui.error'),
  warning: sounds.eventIdFor('ui.warning'),
  info: sounds.eventIdFor('ui.info'),
  confirm: sounds.eventIdFor('ui.confirm'),
  cancel: sounds.eventIdFor('ui.cancel'),
  retry: sounds.eventIdFor('ui.retry'),
  toast: sounds.eventIdFor('ui.toast'),
  copy: sounds.eventIdFor('ui.copy'),
  delete: sounds.eventIdFor('ui.delete'),
  'drop-accepted': sounds.eventIdFor('ui.drop-accepted'),
  'drop-rejected': sounds.eventIdFor('ui.drop-rejected'),
  archive: sounds.eventIdFor('ui.archive'),
  'space-joined': sounds.eventIdFor('ui.space-joined'),
  'space-left': sounds.eventIdFor('ui.space-left'),
  'friend-request-sent': sounds.eventIdFor('ui.friend-request-sent'),
  'friend-request-accepted': sounds.eventIdFor('ui.friend-request-accepted'),
  'friend-request-declined': sounds.eventIdFor('ui.friend-request-declined'),
  notification: sounds.eventIdFor('ui.notification'),
  'connection-lost': sounds.eventIdFor('ui.connection-lost'),
  'connection-restored': sounds.eventIdFor('ui.connection-restored'),
  'space-person-joined': sounds.eventIdFor('ui.space-person-joined'),
  'space-person-left': sounds.eventIdFor('ui.space-person-left'),
  'friend-online': sounds.eventIdFor('ui.friend-online'),
  'friend-offline': sounds.eventIdFor('ui.friend-offline'),
};

export const PASSIVE_UI_CUES = ['friend-online', 'friend-offline'] as const;

export const UI_HAPTIC_THEME: Readonly<Partial<Record<UiCue, HapticKind>>> = {
  tab: 'selection',
  forward: 'selection',
  back: 'selection',
  'page-forward': 'selection',
  'page-back': 'selection',
  'menu-open': 'selection',
  'picker-open': 'selection',
  'modal-close': 'selection',
  expand: 'selection',
  collapse: 'selection',
  pick: 'selection',
  choose: 'selection',
  'picker-select': 'selection',
  tick: 'selection',
  'step-up': 'selection',
  'step-down': 'selection',
  cancel: 'selection',
  'space-person-joined': 'selection',
  'space-person-left': 'selection',
  press: 'light',
  'press-secondary': 'light',
  'toggle-on': 'light',
  'toggle-off': 'light',
  'check-on': 'light',
  'check-off': 'light',
  commit: 'light',
  'modal-open': 'light',
  copy: 'light',
  info: 'light',
  toast: 'light',
  archive: 'light',
  retry: 'light',
  'space-joined': 'light',
  'space-left': 'light',
  'friend-request-sent': 'light',
  'friend-request-declined': 'light',
  'press-primary': 'medium',
  'drop-accepted': 'medium',
  notification: 'medium',
  'connection-restored': 'medium',
  'press-destructive': 'heavy',
  delete: 'heavy',
  success: 'success',
  'validation-success': 'success',
  confirm: 'success',
  'friend-request-accepted': 'success',
  warning: 'warning',
  'drop-rejected': 'warning',
  'connection-lost': 'warning',
  error: 'error',
  'validation-error': 'error',
};

function cueWeight(cue: UiCue, theme?: SoundThemeId): number {
  const family = sounds.forEvent(`ui.${cue}`, theme);
  return family === null ? 0 : semanticWeightFor(`ui.${cue}`);
}

export function createPolicedCuePort(
  play: (
    sound: SoundId,
    options?: PlaySoundOptions,
    event?: FeedbackEventId
  ) => void,
  clock: Clock,
  haptics?: HapticsPort,
  theme?: () => SoundThemeId | undefined
): UiCuePort {
  const currentTheme = () => untrack(() => theme?.());
  return createUiCuePort({
    now: () => clock.now(),
    play: (cue, options) => {
      const event: FeedbackEventId = `ui.${cue}`;
      const sound = uiSoundFor(cue, currentTheme());
      if (sound !== null) {
        play(sound, options, event);
      }
      const haptic = UI_HAPTIC_THEME[cue];
      if (haptic !== undefined && haptics !== undefined) {
        haptics[haptic]();
      }
    },
    weight: (cue) => cueWeight(cue, currentTheme()),
  });
}
