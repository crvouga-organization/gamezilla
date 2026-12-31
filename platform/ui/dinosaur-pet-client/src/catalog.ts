const pigment = [
  'stone',
  'pearl',
  'ink',
  'ocean',
  'mint',
  'sky',
  'berry',
  'peach',
  'lilac',
  'honey',
  'forest',
  'ember',
] as const;
export const featureKeys = [
  'eyeSize',
  'eyeGap',
  'eyeHeight',
  'eyeTilt',
  'browAngle',
  'browHeight',
  'snoutWidth',
  'snoutHeight',
  'snoutLength',
  'hornSize',
  'crestSize',
  'tailLength',
  'headSize',
  'build',
] as const;
export const partKeys = [
  'personality',
  'style',
  'species',
  'body',
  'accent',
  'eyes',
  'markings',
  'expression',
  'hat',
  'neck',
  'toy',
  'backdrop',
] as const;
export const choices = {
  personality: ['easygoing', 'bouncy', 'proud', 'sleepy', 'curious', 'shy'],
  style: ['soft', 'classic', 'bold'],
  species: [
    'rex',
    'triceratops',
    'stegosaurus',
    'brontosaurus',
    'raptor',
    'dragon',
  ],
  body: pigment,
  accent: pigment,
  eyes: ['umber', 'hazel', 'jade', 'ice', 'violet', 'ruby'],
  markings: ['plain', 'dots', 'stripes', 'heartPatch', 'stars', 'scars'],
  expression: [
    'calm',
    'happy',
    'wink',
    'sleepy',
    'excited',
    'curious',
    'fierce',
  ],
  hat: ['none', 'sprout', 'crown', 'party', 'flower', 'cap', 'beanie', 'horns'],
  neck: ['none', 'scarf', 'bow', 'bell', 'bandana', 'armor'],
  toy: ['none', 'balloon', 'star', 'leaf', 'heart', 'die'],
  backdrop: ['mist', 'dawn', 'dusk', 'lagoon', 'orchid', 'lava', 'night'],
} as const;

export type Features = Partial<
  Record<(typeof featureKeys)[number], number | undefined>
>;
export type Part = keyof typeof choices;
export type DinosaurParts = {
  [K in Part]: (typeof choices)[K][number];
} & { features?: Features | undefined };
export const NEUTRAL_DINOSAUR: DinosaurParts = {
  personality: 'easygoing',
  style: 'classic',
  species: 'rex',
  body: 'stone',
  accent: 'stone',
  eyes: 'umber',
  markings: 'plain',
  expression: 'calm',
  hat: 'none',
  neck: 'none',
  toy: 'none',
  backdrop: 'mist',
};
export const DINOSAUR_PRESETS: readonly DinosaurParts[] = [
  {
    ...NEUTRAL_DINOSAUR,
    personality: 'bouncy',
    style: 'soft',
    species: 'triceratops',
    body: 'peach',
    accent: 'berry',
    eyes: 'hazel',
    markings: 'dots',
    expression: 'happy',
    hat: 'flower',
    neck: 'bow',
    backdrop: 'dawn',
  },
  {
    ...NEUTRAL_DINOSAUR,
    personality: 'proud',
    style: 'bold',
    species: 'raptor',
    body: 'ink',
    accent: 'ember',
    eyes: 'ruby',
    markings: 'scars',
    expression: 'fierce',
    neck: 'armor',
    backdrop: 'lava',
  },
  {
    ...NEUTRAL_DINOSAUR,
    personality: 'curious',
    species: 'brontosaurus',
    body: 'ocean',
    accent: 'mint',
    eyes: 'jade',
    markings: 'stripes',
    expression: 'curious',
    hat: 'sprout',
    neck: 'scarf',
    backdrop: 'lagoon',
  },
  {
    ...NEUTRAL_DINOSAUR,
    style: 'soft',
    personality: 'shy',
    species: 'dragon',
    body: 'lilac',
    accent: 'sky',
    eyes: 'violet',
    markings: 'stars',
    expression: 'wink',
    hat: 'crown',
    neck: 'bell',
    toy: 'heart',
    backdrop: 'orchid',
  },
  {
    ...NEUTRAL_DINOSAUR,
    style: 'bold',
    species: 'stegosaurus',
    body: 'forest',
    accent: 'honey',
    eyes: 'hazel',
    markings: 'stripes',
    neck: 'bandana',
    backdrop: 'night',
  },
  {
    ...NEUTRAL_DINOSAUR,
    style: 'soft',
    body: 'mint',
    accent: 'honey',
    eyes: 'jade',
    hat: 'sprout',
    expression: 'happy',
    neck: 'scarf',
    backdrop: 'dawn',
  },
];

export function dinosaurPreset(style: DinosaurParts['style']): DinosaurParts {
  const preset = DINOSAUR_PRESETS.find((item) => item.style === style);
  return { ...(preset ?? NEUTRAL_DINOSAUR) };
}

export function sameDinosaurLook(a: DinosaurParts, b: DinosaurParts): boolean {
  return (
    partKeys.every((key) => a[key] === b[key]) &&
    featureKeys.every(
      (key) => (a.features?.[key] ?? 0) === (b.features?.[key] ?? 0)
    )
  );
}

export function nextPreset(current: DinosaurParts): DinosaurParts {
  const index = DINOSAUR_PRESETS.findIndex((look) =>
    sameDinosaurLook(current, look)
  );
  return DINOSAUR_PRESETS[index + 1] ?? DINOSAUR_PRESETS[0] ?? current;
}

export function shuffleLook(draw: () => number): DinosaurParts {
  const look = { ...NEUTRAL_DINOSAUR };
  for (const key of partKeys) {
    const items = choices[key];
    const value = items[Math.floor(draw() * items.length)];
    if (value === undefined)
      throw new RangeError('Expected a random number in [0, 1)');
    Object.assign(look, { [key]: value });
  }
  return look;
}
