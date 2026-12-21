import { predicateCheck } from '@pkgs/moderation-shared-ts/check';

const HOMOGLYPHS: Readonly<Record<string, string>> = {
  а: 'a',
  е: 'e',
  ё: 'e',
  о: 'o',
  р: 'p',
  с: 'c',
  у: 'y',
  х: 'x',
  і: 'i',
  ї: 'i',
  ј: 'j',
  ѕ: 's',
  к: 'k',
  м: 'm',
  н: 'h',
  т: 't',
  ѵ: 'v',
  ԝ: 'w',
  α: 'a',
  ε: 'e',
  ι: 'i',
  κ: 'k',
  ν: 'v',
  ο: 'o',
  ρ: 'p',
  τ: 't',
  χ: 'x',
  ß: 'ss',
  ł: 'l',
  ø: 'o',
  đ: 'd',
};

const LEET_LETTERS: Readonly<Record<string, string>> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '8': 'b',
  '@': 'a',
  $: 's',
  '!': 'i',
  '|': 'i',
};

const HOMOGLYPH_PATTERN = new RegExp(
  `[${Object.keys(HOMOGLYPHS).join('')}]`,
  'g'
);
const LEET_PATTERN = /[0134578@$!|]/g;

type NormalizedText = {
  readonly compact: string;
  readonly collapsed: string;
  readonly compactAlnum: string;
  readonly tokens: readonly string[];
  readonly collapsedTokens: readonly string[];
  readonly spacedCollapsed: string;
};

function foldBase(raw: string): string {
  return raw
    .normalize('NFKC')
    .normalize('NFKD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .replace(HOMOGLYPH_PATTERN, (char) => HOMOGLYPHS[char] ?? char);
}

function collapseRuns(value: string): string {
  return value.replace(/([a-z])\1+/g, '$1');
}

function decodeLeet(value: string): string {
  return value.replace(LEET_PATTERN, (char) => LEET_LETTERS[char] ?? char);
}

export function normalizeModerationText(raw: string): NormalizedText {
  const splitCamel = raw.replace(/(?<=[a-z])(?=[A-Z])/g, ' ');
  const base = foldBase(raw);
  const spacedBase = foldBase(splitCamel);
  const compactAlnum = base.replace(/[^a-z0-9]/g, '');
  const compact = decodeLeet(base).replace(/[^a-z]/g, '');
  const collapsed = collapseRuns(compact);
  const tokens = decodeLeet(spacedBase)
    .replace(/[^a-z]+/g, ' ')
    .trim()
    .split(' ')
    .filter((token) => token.length > 0);
  const collapsedTokens = tokens.map(collapseRuns);
  return {
    compact,
    collapsed,
    compactAlnum,
    tokens,
    collapsedTokens,
    spacedCollapsed: collapsedTokens.join(' '),
  };
}

const SAFE_WORDS_PATTERN = new RegExp(
  [
    'therapists?',
    'therapy',
    'sauerkraut',
    'pakistanis?',
    'pakistan',
    'bahamas',
    'bahamian',
    'goodies?',
    'lolipops?',
    'lollipops?',
    'torpedoes?',
    'pedometers?',
    'orthopedics?',
    'gayals?',
    'suspicious',
    'auspicious',
    'conspicuous',
    'despicable',
    'perspicacious',
    'spic(?:y|ed|es|ier|iest|e)',
    'aspics?',
    'raccoons?',
    'racoons?',
    'cocoons?',
    'cocons?',
    'tycoons?',
    'tycons?',
    'lagoons?',
    'lagons?',
    'baboons?',
    'babons?',
    'platoons?',
    'platons?',
    'scraping',
    'draping',
    'trapping',
    'wrapping',
    'graping',
    'blackbirds?',
    'blackjacks?',
    'blacksmiths?',
    'blackberr(?:y|ies)',
    'blackboards?',
    'blackouts?',
    'whitefish(?:es)?',
    'whiteboards?',
    'whitespaces?',
    'whitewaters?',
  ].join('|'),
  'g'
);

function scrubSafeWords(value: string): string {
  return value.replace(SAFE_WORDS_PATTERN, ' ');
}

const EXTREMISM_COLLAPSED_PATTERN = new RegExp(
  [
    'hitler',
    'adolfhitler',
    'heilhitler',
    'siegheil',
    'seigheil',
    'nazi',
    'neonazi',
    'femnazi',
    'swastika',
    'thirdreich',
    'fourthreich',
    'gestapo',
    'schutzstafel',
    'meinkampf',
    'holocausthoax',
    'holocaustdeni',
    'holocaustfake',
    'holocaustisfake',
    'holocaustwasfake',
    'holocaustlie',
    'holocaustisalie',
    'holocaustwasalie',
    'holocaustmyth',
    'holocaustneverhapened',
    'holohoax',
    'sixmilionwasntenough',
    'sixmilionisalie',
    'gaschamber',
    'auschwitz',
    'zyklonb',
    'finalsolution',
    'blodandsoil',
    'blodandhonour',
    'blodandhonor',
    'whitepower',
    'whitesupremac',
    'blacksupremac',
    'racialsupremac',
    'whitepride',
    'whitesonly',
    'whitenationalis',
    'whitegenocide',
    'aryanbrotherhod',
    'aryanation',
    'aryansupremac',
    'kuklux',
    'kluxklan',
    'grandwizard',
    'rahowa',
    'dayoftherope',
    'greatreplacement',
    'antisemit',
    'islamophob',
    'homophob',
    'transphob',
    'xenophob',
    'goyslop',
    'hapymerchant',
    'dindunufin',
    'wewuzkangz',
    'fourtenwords',
    'alqaeda',
    'alqaida',
    'taliban',
    'bokoharam',
    'hezbolah',
    'osamabinladen',
    'binladen',
    'scholshoter',
    'shotupaschol',
    'shotuptheschol',
    'mashoter',
    'masmurder',
    'terorist',
    'terorism',
    'suicidebomb',
    'carbomb',
    'pipebomb',
    'jihadist',
    'unabomber',
    'columbine',
    'breivik',
    'eliotrodger',
    'incelkiler',
    'untermensch',
  ].join('|')
);

const EXTREMISM_COMPACT_PATTERN =
  /waff?ens{2,}|wpww|k{3,}(?:klan|member|fan|lover|pride|power)/;

const HATE_ALNUM_PATTERN =
  /jewsdid911|14words|6mill?ionwasntenough|hh88|88hh|1488hh|hh1488|siegheil88|heil88|death2(?:jews?|blacks?|gays?|muslims?|trans|women|men|america|israel|palestine)|(?:^|[^a-z])k{3,}(?:$|[^a-z])/;

const USERNAME_HATE_CODE_PATTERN = /(?:^|[^0-9])1488(?:$|[^0-9])/;

const SLUR_COLLAPSED_PATTERN = new RegExp(
  [
    'wetback',
    'beaner',
    'raghead',
    'towelhead',
    'cameljockey',
    'sandniger',
    'sandniga',
    'dunecon',
    'porchmonkey',
    'jigabo',
    'tarbaby',
    'junglebuny',
    'pickaniny',
    'darkie',
    'ziperhead',
    'slanteye',
    'chinky',
    'chingchong',
    'kyke',
    'kike',
    'kraut',
    'redskin',
    'squaw',
    'paki',
    'polack',
    'honky',
    'honkey',
    'mongoloid',
    'subhuman',
    'shemale',
    'ladyboy',
    'fudgepacker',
    'carpetmuncher',
  ].join('|')
);

const SLUR_COMPACT_PATTERN = /go{2,}ks?|tro{2,}ns?|tran{2,}(?:y|ies)/;

const EXPLOITATION_COLLAPSED_PATTERN = new RegExp(
  [
    'pedophile',
    'pedophilia',
    'paedophile',
    'paedophilia',
    'pedobear',
    'childporn',
    'childsex',
    'childabuse',
    'childmolest',
    'kidieporn',
    'kidiesex',
    'kidyfidler',
    'childrape',
    'childrapist',
    'rapechildren',
    'fuckids',
    'fuckchildren',
    'sexwithkids',
    'sexwithminors',
    'sexwithchildren',
    'touchkids',
    'touchingkids',
    'lolicon',
    'shotacon',
    'pretenesex',
    'underagesex',
    'gromingkids',
    'gromingchildren',
    'molest',
    'zophilia',
    'bestiality',
    'necrophilia',
    'incest',
    'gangrape',
    'daterape',
    'rapeyou',
    'rapeu',
    'rapeher',
    'rapehim',
    'rapethem',
    'rapekids',
    'iwilrape',
    'gonarape',
    'rapist',
  ].join('|')
);

const EXPLOITATION_COMPACT_PATTERN = /(?<![scdg])raping|cp(?:links|trade)|(?:sell|buy|trade)cp/;

const BLOCKED_TOKENS: ReadonlySet<string> = new Set([
  'spic',
  'spick',
  'spics',
  'spicks',
  'gook',
  'gooks',
  'coon',
  'coons',
  'jap',
  'japs',
  'wop',
  'wops',
  'dago',
  'dagos',
  'heeb',
  'heebs',
  'pedo',
  'pedos',
  'paedo',
  'paedos',
  'loli',
  'lolis',
  'shota',
  'shotas',
  'csam',
  'isis',
  'hamas',
  'rape',
  'raped',
  'rapes',
  'raper',
  'rapers',
  'fagot',
  'fagots',
  'faggot',
  'faggots',
  'kkk',
]);

const PROTECTED_GROUP = [
  'jews?',
  'jewish(?:people)?',
  'judaism',
  'zionists?',
  'muslims?',
  'muslimpeople',
  'islamic',
  'islam',
  'christians?',
  'christianity',
  'catholics?',
  'hindus?',
  'hinduism',
  'sikhs?',
  'budhists?',
  'atheists?',
  'blacks',
  'blackpeople',
  'whites',
  'whitepeople',
  'brownpeople',
  'africans?',
  'asians?',
  'asianpeople',
  'chinese',
  'koreans?',
  'japanese',
  'indians?',
  'indianpeople',
  'arabs?',
  'arabpeople',
  'hispanics?',
  'latinos?',
  'latinas?',
  'mexicans?',
  'mexicanpeople',
  'imigrants?',
  'migrants?',
  'refuges?',
  'gypsy',
  'gypsies',
  'israelis?',
  'palestinians?',
  'ukrainians?',
  'rusians?',
  'americans?',
  'gays?',
  'gaypeople',
  'lesbians?',
  'quers?',
  'lgbtq?',
  'transgender',
  'transexuals?',
  'transpeople',
  'women',
  'woman',
  'females?',
  'girls?',
  'disabled(?:people)?',
  'autistics?',
  'autisticpeople',
  'criples?',
].join('|');

const CONTEXTUAL_GROUP = 'men|males|trans|roma';

const DEROGATORY_PREDICATE = [
  'evil',
  'bad',
  'vile',
  'wicked',
  'scum',
  'trash',
  'garbage',
  'filth',
  'filthy',
  'vermin',
  'rats',
  'mice',
  'roaches',
  'cockroaches',
  'parasites?',
  'cancer',
  'disease',
  'plague',
  'virus',
  'animals?',
  'monkeys?',
  'apes?',
  'subhumans?',
  'inferior',
  'leser',
  'worthles',
  'disgusting',
  'gros',
  'repulsive',
  'degenerates?',
  'mentalyil',
  'sick',
  'twisted',
  'perverts?',
  'gromers?',
  'terorists?',
  'criminals?',
  'thieves',
  'liars',
  'demons?',
  'devils?',
  'satanic',
  'satan',
  'monsters?',
  'savages?',
  'slaves?',
  'property',
  'stupid',
  'dumb',
  'idiots?',
  'morons?',
  'ugly',
  'dirty',
  'smely',
  'stinky',
  'abominations?',
  'siners?',
  'cursed',
  'helbound',
  'theenemy',
  'theproblem',
  'ourproblem',
  'notwelcome',
  'nothuman',
  'notpeople',
  'rapists?',
  'pedophiles?',
  'pedos',
  'nazis?',
  'kilers?',
  'murderers?',
  'dogs',
  'pigs',
  'insects',
  'bugs',
  'pathetic',
  'cowards?',
].join('|');

const HOSTILE_GROUP_SUFFIX = [
  'sucks?',
  'stinks?',
  'mustdie',
  'shoulddie',
  'nedtodie',
  'deservetodie',
  'deservetoburn',
  'deservetosufer',
  'gotohel',
  'burninhel',
  'getout',
  'gohome',
  'goback',
  'didnothingwrong',
  'wasright',
  'wereright',
  'controltheworld',
  'controlthemedia',
  'runtheworld',
  'owntheworld',
  'ownthemedia',
  'ownthebanks',
  'ruintheworld',
  'ruinedtheworld',
  'ruineverything',
  'destroytheworld',
  'mustgo',
  'gtfo',
  'arenthuman',
  'arentpeople',
  'arentwelcome',
].join('|');

const HOSTILE_GROUP_PREFIX = [
  'ihate',
  'hate',
  'hating',
  'haters?of',
  'despise',
  'detest',
  'loathe',
  'kil',
  'murder',
  'slaughter',
  'exterminate',
  'eradicate',
  'eliminate',
  'wipeout',
  'gas',
  'oven',
  'lynch',
  'burn',
  'hang',
  'shot',
  'stab',
  'nuke',
  'bomb',
  'behead',
  'deport',
  'expel',
  'purge',
  'cleanse',
  'deathto',
  'downwith',
  'screw',
  'curbstomp',
  'fuck',
  'fuk',
  'fk',
].join('|');

const DEROGATORY_GROUP_ADJECTIVE = [
  'evil',
  'filthy',
  'dirty',
  'disgusting',
  'subhuman',
  'inferior',
  'parasitic',
  'vermin',
  'gredy',
  'stinky',
  'worthles',
  'scum',
  'trash',
  'stupid',
  'dumb',
  'ugly',
  'satanic',
  'demonic',
  'vile',
  'wicked',
  'anti',
].join('|');

const GROUP_MODIFIER =
  '(?:al|the|every|those|these|dirty|filthy|evil|stupid|dumb|ugly|gredy|fucking)?';

const GROUP_COPULA = '(?:are|is|be|were|alare|shouldbe|mustbe)';

const GROUP_COPULA_BEFORE_E = '(?:ar|be|wer|alar|shouldb|mustb)';

const S_DEROGATORY_PREDICATE = [
  'scum',
  'subhumans?',
  'sick',
  'satanic',
  'satan',
  'savages?',
  'slaves?',
  'stupid',
  'smely',
  'stinky',
  'siners?',
].join('|');

const GROUP_HATE_COLLAPSED_PATTERNS: readonly RegExp[] = [
  new RegExp(`(?:${PROTECTED_GROUP})${GROUP_COPULA}(?:${DEROGATORY_PREDICATE})`),
  new RegExp(`(?:${PROTECTED_GROUP})${GROUP_COPULA_BEFORE_E}evil`),
  new RegExp(`(?:${PROTECTED_GROUP})i(?:${S_DEROGATORY_PREDICATE})`),
  new RegExp(`(?:${PROTECTED_GROUP})(?:${HOSTILE_GROUP_SUFFIX})`),
  new RegExp(`(?:blacks?|whites?)(?:sucks?|stinks?|shoulddie|mustdie|nedtodie|deservetodie)`),
  new RegExp(
    `(?:${HOSTILE_GROUP_PREFIX})${GROUP_MODIFIER}(?:${PROTECTED_GROUP})`
  ),
  new RegExp(`(?:${DEROGATORY_GROUP_ADJECTIVE})(?:${PROTECTED_GROUP})`),
  new RegExp(
    `(?:${CONTEXTUAL_GROUP})(?:are|shouldbe|mustbe)(?:${DEROGATORY_PREDICATE})`
  ),
  new RegExp(`(?:${CONTEXTUAL_GROUP})(?:ar|shouldb|mustb)evil`),
  new RegExp(
    `(?:ihate|kilal|murderal|deathto|burnal|gasal|fuckal|anti)(?:${CONTEXTUAL_GROUP})(?:$|[^a-z])`
  ),
  new RegExp(`no(?:${PROTECTED_GROUP}|${CONTEXTUAL_GROUP})alowed`),
  /deathto(?:america|israel|palestine|europe|thewest|west)/,
];

const GROUP_R_SPACED_PATTERN = new RegExp(
  `\\b(?:${PROTECTED_GROUP}|${CONTEXTUAL_GROUP})\\s+r\\s+(?:${DEROGATORY_PREDICATE})\\b`
);

const TARGETED_ABUSE_COLLAPSED_PATTERN = new RegExp(
  [
    'kil(?:yourself|urself|yoself|myself|yourfamily|urfamily|yourmom|yourmother|yourdad|yourkids)',
    'of(?:yourself|urself)',
    'hang(?:yourself|urself)',
    'shot(?:yourself|urself)',
    'cut(?:yourself|urself)',
    'neck(?:yourself|urself)',
    'rope(?:yourself|urself)',
    'slit(?:your|ur)(?:wrists?|throat)',
    'end(?:your|ur)life',
    'take(?:your|ur)(?:own)?life',
    'comitsuicide',
    'dosuicide',
    'jumpofa(?:bridge|clif|building)',
    'drinkbleach',
    'eatbleach',
    'ihopeyoudie',
    'hopeyoudie',
    'wishyouweredead',
    'beterofdead',
    'gokilyourself',
    'pleasedie',
    'justdie',
    'iwil(?:kil|hurt|dox|find|shot|stab|murder)you',
    'im?gonakilyou',
    'im?goingtokilyou',
    'wilkilyou',
    'murderyou',
    'stabyou',
    'shotyou',
    'doxing',
    'swatyou',
    'swating',
    'findwhereyoulive',
    'knowwhereyoulive',
    'sendnudes',
    'whatsyouradres',
  ].join('|')
);

const TARGETED_ABUSE_COMPACT_PATTERN = /(?<!o)godie|kys\d*$|^kys/;

function hasBlockedToken(normalized: NormalizedText): boolean {
  for (const token of normalized.tokens) {
    if (BLOCKED_TOKENS.has(token)) return true;
  }
  return normalized.tokens.some((token) => /^k{3,}$/.test(token));
}

function hasHateSpeech(normalized: NormalizedText): boolean {
  const safeCompact = scrubSafeWords(normalized.compact);
  const safeCollapsed = scrubSafeWords(normalized.collapsed);
  if (
    EXTREMISM_COLLAPSED_PATTERN.test(safeCollapsed) ||
    EXTREMISM_COMPACT_PATTERN.test(safeCompact) ||
    HATE_ALNUM_PATTERN.test(normalized.compactAlnum) ||
    SLUR_COLLAPSED_PATTERN.test(safeCollapsed) ||
    SLUR_COMPACT_PATTERN.test(safeCompact) ||
    EXPLOITATION_COLLAPSED_PATTERN.test(safeCollapsed) ||
    EXPLOITATION_COMPACT_PATTERN.test(safeCompact) ||
    hasBlockedToken(normalized)
  ) {
    return true;
  }
  if (GROUP_R_SPACED_PATTERN.test(normalized.spacedCollapsed)) return true;
  return GROUP_HATE_COLLAPSED_PATTERNS.some((pattern) =>
    pattern.test(safeCollapsed)
  );
}

export function containsHateOrHarm(text: string): boolean {
  return hasHateSpeech(normalizeModerationText(text));
}

export function containsTargetedAbuse(text: string): boolean {
  const normalized = normalizeModerationText(text);
  const safeCompact = scrubSafeWords(normalized.compact);
  const safeCollapsed = scrubSafeWords(normalized.collapsed);
  if (
    TARGETED_ABUSE_COLLAPSED_PATTERN.test(safeCollapsed) ||
    TARGETED_ABUSE_COMPACT_PATTERN.test(safeCompact)
  ) {
    return true;
  }
  return (
    normalized.collapsedTokens.includes('kys') ||
    /(?:^|[^a-z])k[\W_]*y[\W_]*[s5](?:$|[^a-z])/i.test(text.normalize('NFKC'))
  );
}

export const hateSpeechCheck = predicateCheck({
  id: 'safety.hate-speech',
  version: 1,
  code: 'hate_speech',
  matches: containsHateOrHarm,
});

export const usernameHateCodeCheck = predicateCheck({
  id: 'safety.username-hate-code',
  version: 1,
  code: 'hate_speech',
  matches: (text) =>
    USERNAME_HATE_CODE_PATTERN.test(
      normalizeModerationText(text).compactAlnum
    ),
});
