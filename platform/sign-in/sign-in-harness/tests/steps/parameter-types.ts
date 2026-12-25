import { defineParameterType } from '@platform/gherkin-shared/registry';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';

const ACTOR_IDS: Readonly<Record<string, string>> = {
  Alice: 'alice',
  Bob: 'bob',
  Carol: 'carol',
  Dave: 'dave',
  Eve: 'eve',
  White: 'white',
  Black: 'black',
};

defineParameterType({
  name: 'actor',
  regexp: new RegExp(Object.keys(ACTOR_IDS).join('|')),
  transformer: (name: string) => {
    const id = ACTOR_IDS[name];
    if (id === undefined) throw new Error(`unknown actor "${name}"`);
    return id;
  },
});

defineParameterType({
  name: 'provider',
  regexp: /Google|Apple/,
  transformer: (text: string): OauthProviderId =>
    text === 'Apple' ? 'apple' : 'google',
});
