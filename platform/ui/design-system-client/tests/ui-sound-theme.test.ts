import { describe, expect, spyOn, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createRecordingHaptics } from '@platform/device-shared/haptics';
import { isSoundId, sounds } from '@platform/sounds-shared/sounds.generated';
import { UI_CUES as SOUND_UI_CUES } from '@platform/sounds-shared/ui-cues';
import type { UiCue } from '@platform/ui-client/theme-context';
import { UI_CUES } from '@platform/ui-client/theme-context';
import { createEffect, createRoot, createSignal, flush } from 'solid-js';
import {
  cuePlaybackVolume,
  OUTCOME_QUIET_MS,
  quietMsAfter,
  TICK_QUIET_MS,
} from '../src/ui-cue-policy';
import {
  createPolicedCuePort,
  PASSIVE_UI_CUES,
  UI_HAPTIC_THEME,
  UI_SOUND_THEME,
  uiSoundFor,
} from '../src/ui-sound-theme';

function playedThrough(theme?: 'dark' | 'light') {
  const { clock } = createHarnessClock();
  const heard: string[] = [];
  const haptics = createRecordingHaptics();
  const cue = createPolicedCuePort(
    (sound) => heard.push(sound),
    clock,
    haptics,
    () => theme
  );
  return {
    heard,
    haptics,
    cue,
    advance: (ms: number) => clock.advance(ms),
    settle: () => Promise.resolve(),
  };
}

describe('the sound theme', () => {
  test('every cue of the design system maps to a valid generated sound family or intentional null silence', () => {
    expect([...SOUND_UI_CUES].sort()).toEqual([...UI_CUES].sort());
    expect(Object.keys(UI_SOUND_THEME).sort()).toEqual([...UI_CUES].sort());
    for (const cue of UI_CUES) {
      const sound = UI_SOUND_THEME[cue];
      if (sound === null) continue;
      expect(isSoundId(sound)).toBe(true);
      expect(sounds.get(sound).variants.length).toBeGreaterThanOrEqual(1);
    }
  });

  test('connectivity transitions are audible and directional pairs have distinct voices', () => {
    expect(UI_SOUND_THEME['connection-lost']).toBe('motif.connection.lost');
    expect(UI_SOUND_THEME['connection-restored']).toBe(
      'motif.connection.restored'
    );
    expect(UI_SOUND_THEME.back).toBe('ui.switch.back');
    expect(UI_SOUND_THEME.forward).toBe('ui.switch.soft');
    expect(UI_SOUND_THEME['toggle-on']).toBe('ui.switch.toggle-on');
    expect(UI_SOUND_THEME['toggle-off']).toBe('ui.switch.toggle-off');
    expect(UI_SOUND_THEME['step-up']).toBe('ui.switch.step-up');
    expect(UI_SOUND_THEME['step-down']).toBe('ui.switch.step-down');
    expect(UI_SOUND_THEME.commit).toBe('ui.switch.settle');
    expect(UI_SOUND_THEME.delete).toBe('ui.switch.destructive');
    expect(UI_SOUND_THEME.warning).toBe('ui.switch.warning');
    expect(UI_SOUND_THEME.error).toBe('ui.switch.error');
    expect(UI_SOUND_THEME['validation-success']).toBeNull();
    expect(UI_SOUND_THEME.press).not.toBeNull();
    expect(UI_SOUND_THEME['press-primary']).not.toBe(UI_SOUND_THEME.press);
    expect(UI_SOUND_THEME['press-destructive']).not.toBe(
      UI_SOUND_THEME['press-primary']
    );
  });

  test('theme overrides resolve differently between dark and light themes without feature edits', () => {
    expect(uiSoundFor('press', 'dark')).toBe('ui.switch.soft');
    expect(uiSoundFor('press', 'light')).toBe('ui.switch.detent');
    expect(uiSoundFor('press-secondary', 'light')).toBe('ui.switch.detent');
  });
});

describe('the moments around the person', () => {
  const AUDIBLE_MOMENTS = [
    'notification',
    'space-person-joined',
    'space-person-left',
    'friend-online',
    'friend-offline',
  ] as const satisfies readonly UiCue[];

  test('each audible presence moment has a sound of its own, told apart from the person own outcomes', () => {
    const bound = AUDIBLE_MOMENTS.map((cue) => UI_SOUND_THEME[cue]);
    expect(bound.every((id) => id !== null)).toBe(true);
    const unique = new Set(bound);
    expect(unique.size).toBe(AUDIBLE_MOMENTS.length);
    for (const own of ['space-joined', 'space-left', 'success'] as const) {
      expect(unique.has(UI_SOUND_THEME[own])).toBe(false);
    }
  });

  test('plays once per outcome window like every other outcome', () => {
    for (const cue of AUDIBLE_MOMENTS) {
      expect(quietMsAfter(cue)).toBe(OUTCOME_QUIET_MS);
    }
    expect(quietMsAfter('validation-error')).toBe(OUTCOME_QUIET_MS);
    expect(quietMsAfter('validation-success')).toBe(OUTCOME_QUIET_MS);
  });
});

describe('people coming and going in a space', () => {
  test('are felt as well as heard, once per outcome window', async () => {
    for (const cue of ['space-person-joined', 'space-person-left'] as const) {
      const { heard, haptics, cue: play, settle } = playedThrough();
      play(cue);
      play(cue);
      await settle();
      expect(heard).toEqual([UI_SOUND_THEME[cue] ?? '']);
      expect(haptics.calls).toEqual(['selection']);
    }
  });
});

describe('the cue policy on a virtual clock', () => {
  test('plays the sound the theme gives the cue and matching haptic pulse', async () => {
    const { heard, haptics, cue, settle } = playedThrough();
    cue('success');
    await settle();
    expect(heard).toEqual([UI_SOUND_THEME.success ?? '']);
    expect(haptics.calls).toEqual(['success']);
  });

  test('intentionally silent cues emit zero sound', async () => {
    const { heard, cue, settle } = playedThrough();
    cue('modal-open');
    cue('tab');
    cue('validation-success');
    await settle();
    expect(heard).toEqual([]);
  });

  test('drops a repeat of the same cue inside its quiet time and plays it after', async () => {
    const { heard, cue, advance, settle } = playedThrough();
    cue('press');
    advance(quietMsAfter('press') - 1);
    cue('press');
    await settle();
    expect(heard).toHaveLength(1);
    advance(1);
    cue('press');
    await settle();
    expect(heard).toHaveLength(2);
  });

  test('keeps slider ticks sparser than presses', async () => {
    const { heard, cue, advance, settle } = playedThrough();
    cue('tick');
    advance(TICK_QUIET_MS - 1);
    cue('tick');
    await settle();
    expect(heard).toHaveLength(1);
    advance(1);
    cue('tick');
    await settle();
    expect(heard).toHaveLength(2);
    expect(TICK_QUIET_MS).toBeGreaterThan(quietMsAfter('press'));
  });

  test('plays an outcome once however many layers announce it', async () => {
    const { heard, cue, advance, settle } = playedThrough();
    cue('error');
    cue('error');
    advance(OUTCOME_QUIET_MS - 1);
    cue('error');
    await settle();
    expect(heard).toHaveLength(1);
    advance(1);
    cue('error');
    await settle();
    expect(heard).toHaveLength(2);
  });
});

describe('one gesture, one sound', () => {
  test('a suppressed cue remains available to the next gesture', async () => {
    const { heard, haptics, cue, advance, settle } = playedThrough();
    cue('success');
    cue('error');
    await settle();
    advance(100);
    cue('success');
    await settle();
    expect(heard).toEqual([
      UI_SOUND_THEME.error ?? '',
      UI_SOUND_THEME.success ?? '',
    ]);
    expect(haptics.calls).toEqual(['error', 'success']);
  });

  test('the heavier cue wins whichever came first', async () => {
    const { heard, cue, settle } = playedThrough();
    cue('success');
    cue('press');
    await settle();
    expect(heard).toEqual([UI_SOUND_THEME.success ?? '']);
  });

  test('cues of one weight keep the first, so a gesture never speaks twice', async () => {
    const { heard, cue, settle } = playedThrough();
    cue('press');
    cue('toggle-on');
    await settle();
    expect(heard).toEqual([UI_SOUND_THEME.press ?? '']);
  });

  test('cues in separate gestures each sound', async () => {
    const { heard, cue, advance, settle } = playedThrough();
    cue('press-primary');
    await settle();
    advance(400);
    cue('success');
    await settle();
    expect(heard).toEqual([
      UI_SOUND_THEME['press-primary'] ?? '',
      UI_SOUND_THEME.success ?? '',
    ]);
  });

  test('a gesture that makes no sound settles to nothing', async () => {
    const { heard, settle } = playedThrough();
    await settle();
    expect(heard).toEqual([]);
  });
});

// regression: ui-cue-theme-read-untracked
test('cues sent by an effect read the chosen theme without a warning', async () => {
  const { clock } = createHarnessClock();
  const heard: string[] = [];
  const [theme, setTheme] = createSignal<'light' | 'dark'>('light');
  const [arrivals, arrive] = createSignal(0);
  const play = (sound: string) => heard.push(sound);
  const cue = createPolicedCuePort(play, clock, undefined, theme);
  const announce = () => {
    cue('tab');
    cue('press');
  };
  const warned = spyOn(console, 'warn');
  const dispose = createRoot((dispose) => {
    createEffect(arrivals, announce);
    return dispose;
  });
  try {
    flush();
    await Promise.resolve();
    setTheme('dark');
    flush();
    await Promise.resolve();
    expect(heard).toEqual(['ui.switch.detent']);
    clock.advance(OUTCOME_QUIET_MS);
    arrive(1);
    flush();
    await Promise.resolve();
    expect(heard).toEqual(['ui.switch.detent', 'ui.switch.soft']);
    expect(warned.mock.calls.flat().map(String)).toEqual([]);
  } finally {
    warned.mockRestore();
    dispose();
  }
});

const SILENT_CHROME: readonly UiCue[] = [
  'tab',
  'modal-open',
  'modal-close',
  'menu-open',
  'expand',
  'collapse',
  'picker-open',
  'cancel',
  'info',
  'toast',
  'validation-success',
];

const WHISPER_NAVIGATION: readonly UiCue[] = [
  'forward',
  'back',
  'page-forward',
  'page-back',
  'tick',
  'step-up',
  'step-down',
];

const ROUTINE_CONTROLS: readonly UiCue[] = [
  'press',
  'press-secondary',
  'pick',
  'choose',
  'picker-select',
  'commit',
  'toggle-on',
  'toggle-off',
  'check-on',
  'check-off',
];

const COMMON_OUTCOMES: readonly UiCue[] = [
  'space-joined',
  'space-left',
  'success',
  'copy',
  'delete',
  'archive',
  'connection-restored',
];

const ATTENTION_CUES: readonly UiCue[] = [
  'error',
  'warning',
  'validation-error',
  'notification',
  'connection-lost',
];

describe('loudness hierarchy', () => {
  test('every audible cue has a positive playback volume within (0, 1] and silent chrome is 0', () => {
    for (const cue of UI_CUES) {
      const volume = cuePlaybackVolume(cue);
      if (UI_SOUND_THEME[cue] === null) {
        expect(volume).toBe(0);
      } else {
        expect(volume).toBeGreaterThan(0);
        expect(volume).toBeLessThanOrEqual(1);
      }
    }
    for (const cue of SILENT_CHROME) {
      expect(cuePlaybackVolume(cue)).toBe(0);
    }
  });

  test('whisper navigation stays strictly below routine controls, primary presses, outcomes, and alerts', () => {
    const routine = cuePlaybackVolume('press');
    const primary = cuePlaybackVolume('press-primary');
    const outcome = cuePlaybackVolume('success');
    const alert = cuePlaybackVolume('warning');
    for (const cue of WHISPER_NAVIGATION) {
      expect(cuePlaybackVolume(cue)).toBeGreaterThan(0);
      expect(cuePlaybackVolume(cue)).toBeLessThan(routine);
      expect(cuePlaybackVolume(cue)).toBeLessThan(primary / 2);
      expect(cuePlaybackVolume(cue)).toBeLessThan(alert / 3);
    }
    expect(routine).toBeLessThan(primary);
    expect(primary).toBeLessThan(outcome);
    expect(outcome).toBeLessThan(alert);
  });

  test('routine non-mutating controls stay quieter than deliberate primary presses', () => {
    const primary = cuePlaybackVolume('press-primary');
    for (const cue of ROUTINE_CONTROLS) {
      expect(cuePlaybackVolume(cue)).toBeLessThan(primary);
    }
  });

  test('common everyday outcomes sit above primary presses and below attention alerts', () => {
    const primary = cuePlaybackVolume('press-primary');
    const alert = cuePlaybackVolume('warning');
    for (const cue of COMMON_OUTCOMES) {
      expect(cuePlaybackVolume(cue)).toBeGreaterThan(primary);
      expect(cuePlaybackVolume(cue)).toBeLessThan(alert);
    }
    for (const cue of ATTENTION_CUES) {
      expect(cuePlaybackVolume(cue)).toBeGreaterThan(
        cuePlaybackVolume('success')
      );
    }
  });
});

describe('haptic consistency and hierarchy', () => {
  test('every non-passive UI cue has a haptic mapping and only passive cues stay silent', () => {
    const passive = new Set<UiCue>(PASSIVE_UI_CUES);
    for (const cue of UI_CUES) {
      if (passive.has(cue)) {
        expect(UI_HAPTIC_THEME[cue]).toBeUndefined();
      } else {
        expect(UI_HAPTIC_THEME[cue]).toBeDefined();
      }
    }
  });

  test('symmetric paired UI cues share identical haptic sensation', () => {
    const pairs: readonly (readonly [UiCue, UiCue])[] = [
      ['toggle-on', 'toggle-off'],
      ['check-on', 'check-off'],
      ['expand', 'collapse'],
      ['step-up', 'step-down'],
      ['forward', 'back'],
      ['page-forward', 'page-back'],
      ['press', 'press-secondary'],
      ['space-joined', 'space-left'],
      ['space-person-joined', 'space-person-left'],
    ];
    for (const [a, b] of pairs) {
      expect(UI_HAPTIC_THEME[a]).toBe(UI_HAPTIC_THEME[b]);
    }
  });

  test('haptic weights increase from navigation through routine controls and primary actions to destructive actions', () => {
    const rank = {
      selection: 1,
      light: 2,
      medium: 3,
      heavy: 4,
      success: 5,
      warning: 5,
      error: 5,
    } as const;
    const weight = (cue: UiCue) => {
      const kind = UI_HAPTIC_THEME[cue];
      return kind === undefined ? 0 : rank[kind];
    };
    expect(weight('tab')).toBe(1);
    expect(weight('press')).toBeGreaterThan(weight('tab'));
    expect(weight('press-primary')).toBeGreaterThan(weight('press'));
    expect(weight('press-destructive')).toBeGreaterThan(
      weight('press-primary')
    );
    expect(weight('delete')).toBeGreaterThan(weight('press-primary'));
  });
});
