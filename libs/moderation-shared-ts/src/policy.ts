import type { StaticModerationCheck } from '@pkgs/moderation-shared-ts/check';
import {
  defineStaticCheck,
  predicateCheck,
} from '@pkgs/moderation-shared-ts/check';
import { linkCheck } from '@pkgs/moderation-shared-ts/link-check';
import type { Moderator } from '@pkgs/moderation-shared-ts/moderator';
import { createModerator } from '@pkgs/moderation-shared-ts/moderator';
import { obscenityCheck } from '@pkgs/moderation-shared-ts/obscenity-check';
import { defineModerationPolicy } from '@pkgs/moderation-shared-ts/policy';
import { unicodeSafetyCheck } from '@pkgs/moderation-shared-ts/unicode-safety-check';
import { containsBlockedTerm } from '@pkgs/word-filter-shared-ts/match';

import { moderationAlias } from './alias';
import {
  containsTargetedAbuse,
  hateSpeechCheck,
  normalizeModerationText,
  usernameHateCodeCheck,
} from './hate-and-harm-check';
import { reservedNameCheck } from './reserved-name-check';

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

export function moderationPolicy(rules: readonly TeamRule[]) {
  return defineModerationPolicy<ContentKind>({
    username: {
      checks: [
        unicodeSafety,
        solicitation,
        targetedAbuse,
        hateSpeechCheck,
        usernameHateCodeCheck,
        inHouseBlocklist,
        englishProfanity,
        reservedNameCheck,
        teamRulesCheck(rules, 'username'),
      ],
      mask: { kind: 'alias', alias: (subject) => moderationAlias(subject.id) },
    },
    spaceTitle: {
      checks: [
        unicodeSafety,
        solicitation,
        targetedAbuse,
        hateSpeechCheck,
        inHouseBlocklist,
        englishProfanity,
        teamRulesCheck(rules, 'spaceTitle'),
      ],
      mask: { kind: 'hide' },
    },
    puzzleTitle: {
      checks: [
        unicodeSafety,
        solicitation,
        targetedAbuse,
        hateSpeechCheck,
        inHouseBlocklist,
        englishProfanity,
        teamRulesCheck(rules, 'puzzleTitle'),
      ],
      mask: { kind: 'hide' },
    },
    placeName: {
      checks: [
        unicodeSafety,
        solicitation,
        targetedAbuse,
        hateSpeechCheck,
        inHouseBlocklist,
        englishProfanity,
        teamRulesCheck(rules, 'placeName'),
      ],
      mask: { kind: 'hide' },
    },
    puzzleDescription: {
      checks: [
        unicodeSafetyByLine,
        solicitation,
        targetedAbuse,
        hateSpeechCheck,
        inHouseBlocklist,
        englishProfanity,
        teamRulesCheck(rules, 'puzzleDescription'),
      ],
      mask: { kind: 'hide' },
    },
  });
}

export type AppModeration = Moderator<ContentKind>;

export function createAppModeration(rules: readonly TeamRule[]): AppModeration {
  return createModerator(moderationPolicy(rules));
}
