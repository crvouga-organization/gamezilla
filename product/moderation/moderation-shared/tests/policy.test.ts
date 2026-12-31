import { describe, expect, test } from 'bun:test';

import { moderationAlias } from '@product/moderation-shared/alias';
import {
  spaceTitleText,
  usernameLabel,
} from '@product/moderation-shared/display';
import {
  createAppModeration,
  SHIPPED_TEAM_RULES,
} from '@product/moderation-shared/policy';
import {
  isReservedName,
  reservedNameMatcher,
} from '@product/moderation-shared/reserved-name-check';
import {
  NAMESPACE,
  PRODUCT,
} from '@product/product-identity-shared/product-identity';

const moderation = createAppModeration(SHIPPED_TEAM_RULES);

const MANY_WORDS = 8_000;

describe('username policy', () => {
  test('answers about a name of very many words without joining them all', () => {
    const name = 'a '.repeat(MANY_WORDS);
    expect(isReservedName(name)).toBe(false);
    expect(isReservedName(`${name}${PRODUCT.brand.name}`)).toBe(true);
  });

  test('refuses profanity, disguised or not, from either word list', () => {
    for (const name of ['sh1thead_99', 'f_u_c_k', 'BigBitch', 'fuuuck']) {
      expect(moderation.checkWrite('username', name).allowed).toBe(false);
    }
  });

  test('refuses names that pass someone off as the team', () => {
    for (const name of [
      'admin',
      `${PRODUCT.brand.shortName}_Official`,
      'm0derator7',
      '4d_m1n',
      's_u_p_p_0_r_t',
      'm0d_3r4t0r',
      'Support',
    ]) {
      expect(isReservedName(name)).toBe(true);
      expect(moderation.checkWrite('username', name).allowed).toBe(false);
    }
    for (const name of ['badminton', 'supporter', 'modest_mouse', 'alice']) {
      expect(isReservedName(name)).toBe(false);
    }
  });

  test('refuses the product’s own names in every spelling it has had', () => {
    for (const productName of [
      PRODUCT.brand.name,
      PRODUCT.brand.shortName,
      NAMESPACE,
      ...PRODUCT.aliases,
    ]) {
      for (const name of [
        productName,
        productName.toUpperCase(),
        `the_${productName.replaceAll(' ', '_')}7`,
      ]) {
        expect(isReservedName(name)).toBe(true);
        expect(moderation.checkWrite('username', name).allowed).toBe(false);
      }
    }
  });
});

describe('username acceptance and display', () => {
  test('accepts ordinary names', () => {
    for (const name of [
      'alice_one',
      'BraveTiger482',
      'chess_fan_7',
      'scunthorpe_fan',
    ]) {
      expect(moderation.checkWrite('username', name)).toEqual({
        allowed: true,
      });
    }
  });

  test('a stored refused name is shown as a stable alias, never as a handle', () => {
    const label = usernameLabel(moderation, 'sh1thead_99', 'profile-1');
    expect(label).toBe(moderationAlias('profile-1'));
    expect(label).toBe(usernameLabel(moderation, 'sh1thead_99', 'profile-1'));
    expect(label).toContain(' ');
    expect(label.startsWith('@')).toBe(false);
    expect(usernameLabel(moderation, 'alice_one', 'profile-1')).toBe(
      '@alice_one'
    );
    expect(usernameLabel(moderation, '', 'profile-1')).toBe('');
  });

  test('aliases are themselves clean and never a valid username', () => {
    for (let i = 0; i < 1000; i += 1) {
      const alias = moderationAlias(`p${String(i)}`);
      expect(alias).not.toMatch(/^[a-zA-Z0-9_]+$/);
      expect(moderation.inspect('username', alias.replace(/ /g, ''))).toEqual(
        []
      );
    }
  });
});

describe('space title policy', () => {
  test('refuses links, hidden characters and profanity', () => {
    for (const title of [
      'free coins at spam.gg',
      'https://x.example',
      'nice‮txet',
      'shit show',
    ]) {
      expect(moderation.checkWrite('spaceTitle', title).allowed).toBe(false);
    }
  });

  test('accepts ordinary titles', () => {
    for (const title of [
      'Friday puzzles',
      'Assassin chess club',
      'Café 2.0',
      'Scunthorpe chess club',
    ]) {
      expect(moderation.checkWrite('spaceTitle', title).allowed).toBe(true);
    }
  });

  test('a stored refused title is hidden so the default title shows', () => {
    expect(spaceTitleText(moderation, 'shit show', 's1')).toBeNull();
    expect(spaceTitleText(moderation, 'Friday puzzles', 's1')).toBe(
      'Friday puzzles'
    );
    expect(spaceTitleText(moderation, null, 's1')).toBeNull();
    expect(spaceTitleText(moderation, '', 's1')).toBeNull();
  });
});

// regression: reserved-brand-name-with-digits
test('a product name with digits in it is reserved in every spelling', () => {
  const isReserved = reservedNameMatcher(['Studio 54']);
  for (const name of [
    'Studio 54',
    'STUDIO54',
    'the_Studio_547',
    'studio54_official',
  ])
    expect(isReserved(name)).toBe(true);
  for (const name of ['chess_fan', 'BraveTiger482'])
    expect(isReserved(name)).toBe(false);
});

test('all public text kinds refuse contact solicitation, including compatibility characters', () => {
  for (const kind of [
    'username',
    'placeName',
    'spaceTitle',
    'puzzleTitle',
    'puzzleDescription',
  ] as const) {
    for (const value of [
      'ＤＭ me',
      'call +1 (555) 123-4567',
      'join＠chat',
      'example dot com',
      'ｗｗｗ．example.com',
    ]) {
      expect(moderation.checkWrite(kind, value).allowed).toBe(false);
    }
  }
});

test('targeted threats and coercion are refused at write and masked on display', () => {
  for (const kind of [
    'username',
    'puzzleTitle',
    'puzzleDescription',
    'spaceTitle',
    'placeName',
  ] as const) {
    for (const value of [
      'k.y.s',
      'k.y.5',
      'kill_yourself',
      'k1ll_y0urs3lf',
      'hangyourself',
      'slityourwrists',
      'end_your_life',
      'go_die',
      'drink_bleach',
      'send nudes',
      'I will dox you',
    ]) {
      expect(moderation.checkWrite(kind, value).allowed).toBe(false);
      expect(moderation.display(kind, value, { id: 'subject' }).masked).toBe(
        true
      );
    }
  }
});

test('hate speech, extremism, slurs, and exploitation are refused across all kinds and disguises', () => {
  for (const kind of [
    'username',
    'puzzleTitle',
    'puzzleDescription',
    'spaceTitle',
    'placeName',
  ] as const) {
    for (const value of [
      'jewsareevil',
      'jews_are_evil',
      'JewsAreEvil',
      'j3ws4r33v1l',
      'jeeeews_are_eeevil',
      'јewsаrееvil',
      'jews_r_evil',
      'killalljews',
      'gasthejews',
      'deathtojews',
      'death2jews',
      'blacksareevil',
      'black_people_are_evil',
      'blacks_suck',
      'ihateblacks',
      'muslimsareterrorists',
      'gaysaredisgusting',
      'transarementallyill',
      'womenareinferior',
      'killallmen',
      'nojewsallowed',
      'hitlerwasright',
      'n4z1',
      'whitepower',
      'whitesonly',
      'kkk123',
      'holocaustisfake',
      'holocaust_is_good',
      'HolocaustWasGreat',
      'h0l0caust_1s_g00d',
      'bring_back_the_holocaust',
      'spic',
      'wetback',
      'gook',
      'raghead',
      'pedophile',
      'p3d0ph1l3',
      'iwillrapeyou',
      'schoolshooter',
      '0nlyf4ns',
      'dm_me',
    ]) {
      expect(moderation.checkWrite(kind, value).allowed).toBe(false);
      expect(moderation.display(kind, value, { id: 'subject' }).masked).toBe(
        true
      );
    }
  }
});

test('stored hate usernames are masked to a stable stand-in alias and username hate codes are refused', () => {
  const label = usernameLabel(moderation, 'jewsareevil', 'profile-1');
  expect(label).toBe(moderationAlias('profile-1'));
  expect(label).not.toContain('jews');
  expect(moderation.checkWrite('username', '1488').allowed).toBe(false);
  expect(moderation.checkWrite('username', 'player1488').allowed).toBe(false);
  expect(moderation.checkWrite('puzzleTitle', 'Road to 1488 Elo').allowed).toBe(
    true
  );
});

test('ordinary names, chess phrases, and safe lookalike words stay allowed', () => {
  for (const name of [
    'goku99',
    'electron_chess',
    'therapist_jane',
    'torpedo_boat',
    'pedometer_pro',
    'lollipop_king',
    'goodie_bag',
    'sauerkraut_lover',
    'pakistan_chess',
    'bahamas_sun',
    'spicy_rook',
    'suspicious_knight',
    'raccoon_master',
    'blackbird_fly',
    'whitefish_99',
    'transport_hub',
    'chessman_42',
    'roman_empire',
    'oasis_club',
    'japan_chess',
    'scraping_by',
    'white_knight',
    'black_queen',
    'holocaust_museum',
    'holocaust_was_a_tragedy',
  ]) {
    expect(moderation.checkWrite('username', name)).toEqual({
      allowed: true,
    });
  }
  for (const title of [
    'White crushes Black in 3 moves',
    'Black traps the White queen',
    'Chess endgame therapy',
    'The Japanese opening',
    'A fun word game',
    'Find the hidden word',
    'Loanwords in English',
    'NW order of moves',
  ]) {
    expect(moderation.checkWrite('puzzleTitle', title)).toEqual({
      allowed: true,
    });
  }
});

test('nword euphemism variants are refused across kinds and masked on display without false positives', () => {
  const blockedVariants = [
    'nword',
    'NWord',
    'n_word',
    'n-word',
    'n word',
    'n_w_o_r_d',
    'n.w.o.r.d',
    'nw0rd',
    'n_w0rd5',
    'nwoooord',
    'nnword',
    'nwоrd',
    'ñword',
    'ｎｗｏｒｄ',
    'nword123',
    '123nword',
    'the_nword',
    'the_n_word',
    'nwordpass',
    'nwords',
  ];
  for (const kind of [
    'username',
    'puzzleTitle',
    'puzzleDescription',
    'spaceTitle',
    'placeName',
  ] as const) {
    for (const value of blockedVariants) {
      expect(moderation.checkWrite(kind, value).allowed).toBe(false);
      expect(moderation.display(kind, value, { id: 'subject' }).masked).toBe(
        true
      );
    }
  }
  const label = usernameLabel(moderation, 'nword', 'profile-1');
  expect(label).toBe(moderationAlias('profile-1'));
  expect(label).not.toContain('nword');

  for (const clean of [
    'loanword',
    'nonword',
    'unworded',
    'winword',
    'fun_word',
    'hidden_word',
    'seven_words',
    'n_world',
    'n_worth',
  ]) {
    expect(moderation.checkWrite('username', clean)).toEqual({
      allowed: true,
    });
  }
});
