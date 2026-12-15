export type PackId =
  | 'interface'
  | 'ui'
  | 'impact'
  | 'casino'
  | 'rpg'
  | 'digital'
  | 'scifi';

export const PACKS: Readonly<
  Record<PackId, { readonly name: string; readonly url: string }>
> = {
  interface: {
    name: 'Kenney Interface Sounds',
    url: 'https://kenney.nl/assets/interface-sounds',
  },
  ui: {
    name: 'Kenney UI Audio',
    url: 'https://kenney.nl/assets/ui-audio',
  },
  impact: {
    name: 'Kenney Impact Sounds',
    url: 'https://kenney.nl/assets/impact-sounds',
  },
  casino: {
    name: 'Kenney Casino Audio',
    url: 'https://kenney.nl/assets/casino-audio',
  },
  rpg: {
    name: 'Kenney RPG Audio',
    url: 'https://kenney.nl/assets/rpg-audio',
  },
  digital: {
    name: 'Kenney Digital Audio',
    url: 'https://kenney.nl/assets/digital-audio',
  },
  scifi: {
    name: 'Kenney Sci-Fi Sounds',
    url: 'https://kenney.nl/assets/sci-fi-sounds',
  },
};

export type SampleLayer = {
  readonly pack: PackId;
  readonly file: string;
  readonly offsetMs?: number;
  readonly gain?: number;
  readonly rate?: number;
  readonly maxMs?: number;
};

export type CuratedSpec = {
  readonly samples: readonly SampleLayer[];
  readonly synthGain?: number;
  readonly synthOffsetMs?: number;
};

export const PACK_ROOTS: Readonly<Record<PackId, string>> = {
  interface: 'interface-sounds/addons/kenney_interface_sounds',
  ui: 'ui-audio/addons/kenney_ui_audio',
  impact: 'impact-sounds/Audio',
  casino: 'kenney-extra/Audio (295 files)/Casino sounds (50 sounds)',
  rpg: 'kenney-extra/Audio (295 files)/RPG sounds (50 sounds)',
  digital: 'digital-audio/Audio',
  scifi: 'sci-fi-sounds/addons/kenney sci-fi sounds',
};

export function layer(
  pack: PackId,
  fileName: string,
  options: Omit<SampleLayer, 'pack' | 'file'> = {}
): SampleLayer {
  return { pack, file: `${PACK_ROOTS[pack]}/${fileName}`, ...options };
}

export const CURATED_UI: Readonly<Record<string, CuratedSpec>> = {
  'navigation.click': {
    samples: [layer('interface', 'click_002.wav', { maxMs: 90 })],
  },
  'navigation.clickPrimary': {
    samples: [layer('interface', 'select_002.wav', { maxMs: 120 })],
    synthGain: 0.25,
  },
  'navigation.clickSecondary': {
    samples: [layer('interface', 'click_003.wav', { maxMs: 85 })],
  },
  'navigation.clickDestructive': {
    samples: [layer('interface', 'click_005.wav', { rate: 0.85, maxMs: 110 })],
    synthGain: 0.35,
  },
  'navigation.tabSwitch': {
    samples: [layer('interface', 'switch_002.wav', { maxMs: 110 })],
  },
  'navigation.pageForward': {
    samples: [
      layer('interface', 'maximize_004.wav', { rate: 1.15, maxMs: 130 }),
    ],
  },
  'navigation.pageBack': {
    samples: [
      layer('interface', 'minimize_004.wav', { rate: 1.15, maxMs: 130 }),
    ],
  },
  'navigation.back': {
    samples: [layer('interface', 'back_002.wav', { maxMs: 110 })],
  },
  'navigation.forward': {
    samples: [layer('interface', 'select_006.wav', { maxMs: 110 })],
  },
  'navigation.modalOpen': {
    samples: [layer('interface', 'open_001.wav', { maxMs: 220 })],
    synthGain: 0.2,
  },
  'navigation.modalClose': {
    samples: [layer('interface', 'close_001.wav', { maxMs: 200 })],
  },
  'navigation.dropdownOpen': {
    samples: [layer('interface', 'open_003.wav', { maxMs: 160 })],
  },
  'navigation.dropdownSelect': {
    samples: [layer('interface', 'select_001.wav', { maxMs: 100 })],
  },
  'navigation.accordionExpand': {
    samples: [layer('interface', 'maximize_006.wav', { maxMs: 170 })],
  },
  'navigation.accordionCollapse': {
    samples: [layer('interface', 'minimize_006.wav', { maxMs: 160 })],
  },
  'forms.checkboxOn': {
    samples: [layer('interface', 'switch_006.wav', { maxMs: 95 })],
  },
  'forms.checkboxOff': {
    samples: [layer('interface', 'switch_007.wav', { maxMs: 95 })],
  },
  'forms.radioSelect': {
    samples: [layer('interface', 'select_003.wav', { maxMs: 90 })],
  },
  'forms.toggleOn': {
    samples: [layer('interface', 'toggle_001.wav', { maxMs: 110 })],
  },
  'forms.toggleOff': {
    samples: [layer('interface', 'toggle_002.wav', { maxMs: 110 })],
  },
  'forms.sliderTick': {
    samples: [layer('interface', 'tick_001.wav', { maxMs: 45 })],
    synthGain: 0.4,
  },
  'forms.sliderCommit': {
    samples: [layer('interface', 'drop_002.wav', { maxMs: 95 })],
  },
  'forms.validationSuccess': {
    samples: [
      layer('interface', 'confirmation_001.wav', { gain: 0.55, maxMs: 240 }),
    ],
    synthGain: 0.65,
  },
  'forms.validationError': {
    samples: [layer('interface', 'error_002.wav', { gain: 0.6, maxMs: 250 })],
    synthGain: 0.5,
  },
  'forms.pickerOpen': {
    samples: [layer('interface', 'open_002.wav', { maxMs: 180 })],
  },
  'forms.pickerSelect': {
    samples: [layer('interface', 'select_004.wav', { maxMs: 115 })],
  },
  'forms.stepperUp': {
    samples: [layer('ui', 'switch15.wav', { rate: 1.15, maxMs: 85 })],
  },
  'forms.stepperDown': {
    samples: [layer('ui', 'switch15.wav', { rate: 0.88, maxMs: 85 })],
  },
  'feedback.success': {
    samples: [
      layer('interface', 'confirmation_002.wav', { gain: 0.45, maxMs: 320 }),
    ],
    synthGain: 0.8,
  },
  'feedback.successSubtle': {
    samples: [layer('interface', 'pluck_002.wav', { gain: 0.5, maxMs: 200 })],
    synthGain: 0.68,
  },
  'feedback.failureSubtle': {
    samples: [layer('interface', 'error_001.wav', { gain: 0.5, maxMs: 240 })],
    synthGain: 0.65,
  },
  'feedback.warning': {
    samples: [
      layer('interface', 'question_002.wav', { gain: 0.42, maxMs: 320 }),
    ],
    synthGain: 0.82,
  },
  'feedback.error': {
    samples: [layer('interface', 'error_006.wav', { gain: 0.62, maxMs: 340 })],
    synthGain: 0.62,
  },
  'feedback.info': {
    samples: [layer('interface', 'glass_003.wav', { gain: 0.45, maxMs: 260 })],
    synthGain: 0.72,
  },
  'feedback.confirmation': {
    samples: [
      layer('interface', 'confirmation_003.wav', { gain: 0.55, maxMs: 240 }),
    ],
    synthGain: 0.55,
  },
  'feedback.cancel': {
    samples: [layer('interface', 'close_003.wav', { gain: 0.62, maxMs: 220 })],
    synthGain: 0.5,
  },
  'feedback.retry': {
    samples: [
      layer('interface', 'maximize_003.wav', { gain: 0.55, maxMs: 220 }),
    ],
    synthGain: 0.6,
  },
  'misc.uploadComplete': {
    samples: [
      layer('interface', 'confirmation_004.wav', { gain: 0.45, maxMs: 300 }),
    ],
    synthGain: 0.8,
  },
  'misc.archive': {
    samples: [layer('rpg', 'bookClose.ogg', { gain: 0.75, maxMs: 260 })],
    synthGain: 0.42,
  },
  'misc.delete': {
    samples: [
      layer('interface', 'minimize_008.wav', { gain: 0.65, maxMs: 240 }),
    ],
    synthGain: 0.5,
  },
};
