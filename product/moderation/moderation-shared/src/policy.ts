import type { StaticModerationCheck } from '@platform/text-safety-shared/check';
import {
  defineStaticCheck,
  predicateCheck,
} from '@platform/text-safety-shared/check';
import { linkCheck } from '@platform/text-safety-shared/link-check';
import type { Moderator } from '@platform/text-safety-shared/moderator';
import { createModerator } from '@platform/text-safety-shared/moderator';
import { obscenityCheck } from '@platform/text-safety-shared/obscenity-check';
import { defineModerationPolicy } from '@platform/text-safety-shared/policy';
import { unicodeSafetyCheck } from '@platform/text-safety-shared/unicode-safety-check';
import { containsBlockedTerm } from '@platform/word-filter-shared/match';
import { moderationAlias } from './alias';
import {
  containsTargetedAbuse,
  hateSpeechCheck,
  normalizeModerationText,
  usernameHateCodeCheck,
} from './hate-and-harm-check';
import { reservedNameCheck } from './reserved-name-check';
import { rememberUsernameRules } from './username-rules';

const unicodeSafety = unicodeSafetyCheck({ id: 'unicode.safety', version: 1 });

const inHouseBlocklist = predicateCheck({
  id: 'profanity.blocklist',
  version: 1,
  code: 'profanity',
  matches: containsBlockedTerm,
});

const englishProfanity = obscenityCheck({
  id: 'profanity.obscenity',
  version: 1,
});

const links = linkCheck({ id: 'spam.link', version: 1 });

const ADULT_OR_CONTACT_PROMO_PATTERN =
  /onlyfans|fansly|chaturbate|pornhub|xvideos|xnxx|xhamster|brazzers|redtube|youporn|stripchat/;

const solicitation = predicateCheck({
  id: 'safety.contact',
  version: 2,
  code: 'link',
  matches: (text) => {
    const normalized = text.normalize('NFKC').toLowerCase();
    const collapsed = normalizeModerationText(text).collapsed;
    return (
      /@|(?:\p{Nd}[\s()+._-]*){7}|(?:^|[^a-z])(?:dm|text|message|call)[\s._-]+me(?:$|[^a-z])|(?:^|[^a-z])(?:telegram|snapchat|whatsapp|discord)(?:$|[^a-z])|\b\w+\s+(?:dot|\[\.\])\s+(?:com|net|org|gg|io)\b/u.test(
        normalized
      ) ||
      ADULT_OR_CONTACT_PROMO_PATTERN.test(collapsed) ||
      links.inspect(normalized) !== null
    );
  },
});

const targetedAbuse = predicateCheck({
  id: 'safety.targeted-abuse',
  version: 2,
  code: 'harassment',
  matches: containsTargetedAbuse,
});

const unicodeSafetyByLine = defineStaticCheck({
  id: 'unicode.safety-multiline',
  version: 1,
  inspect: (text) => unicodeSafety.inspect(text.replace(/[\t\n\r]+/g, ' ')),
});

export type ContentKind =
  | 'username'
  | 'spaceTitle'
  | 'puzzleTitle'
  | 'puzzleDescription'
  | 'placeName';

export type TeamRule = {
  readonly kind: ContentKind;
  readonly name: string;
  readonly sinceMs: number;
};

export const SHIPPED_TEAM_RULES: readonly TeamRule[] = [];

export function teamRuleKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function teamRulesCheck(
  rules: readonly TeamRule[],
  kind: ContentKind
): StaticModerationCheck {
  const names = new Set(
    rules.filter((rule) => rule.kind === kind).map((r) => teamRuleKey(r.name))
  );
  return predicateCheck({
    id: 'team.no-longer-allowed',
    version: 1,
    code: 'no_longer_allowed',
    matches: (text) => names.has(teamRuleKey(text)),
  });
}

const COMMON_TEXT_CHECKS: readonly StaticModerationCheck[] = [
  solicitation,
  targetedAbuse,
  hateSpeechCheck,
  inHouseBlocklist,
  englishProfanity,
];

const WARM_SAMPLE = 'Quiet Rook 12';

export const MODERATION_WARM_STEPS: readonly (() => void)[] = [
  unicodeSafety,
  ...COMMON_TEXT_CHECKS,
  reservedNameCheck,
].map((check) => () => {
  check.inspect(WARM_SAMPLE);
});

function textKindChecks(
  unicodeCheck: StaticModerationCheck,
  rules: readonly TeamRule[],
  kind: ContentKind,
  extra: readonly StaticModerationCheck[] = []
): readonly StaticModerationCheck[] {
  return [
    unicodeCheck,
    ...COMMON_TEXT_CHECKS,
    ...extra,
    teamRulesCheck(rules, kind),
  ];
}

function moderationPolicy(rules: readonly TeamRule[]) {
  return defineModerationPolicy<ContentKind>({
    username: {
      checks: textKindChecks(unicodeSafety, rules, 'username', [
        usernameHateCodeCheck,
        reservedNameCheck,
      ]),
      mask: { kind: 'alias', alias: (subject) => moderationAlias(subject.id) },
    },
    spaceTitle: {
      checks: textKindChecks(unicodeSafety, rules, 'spaceTitle'),
      mask: { kind: 'hide' },
    },
    puzzleTitle: {
      checks: textKindChecks(unicodeSafety, rules, 'puzzleTitle'),
      mask: { kind: 'hide' },
    },
    placeName: {
      checks: textKindChecks(unicodeSafety, rules, 'placeName'),
      mask: { kind: 'hide' },
    },
    puzzleDescription: {
      checks: textKindChecks(unicodeSafetyByLine, rules, 'puzzleDescription'),
      mask: { kind: 'hide' },
    },
  });
}

export type AppModeration = Moderator<ContentKind>;

export function createAppModeration(rules: readonly TeamRule[]): AppModeration {
  const moderation = createModerator(moderationPolicy(rules));
  rememberUsernameRules(moderation, rules);
  return moderation;
}
