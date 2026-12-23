import { abandonSignIn } from '@product/app-harness/auth-actions';
import { Given, When } from '@product/app-harness/define';
import type { Actor } from '@product/app-harness/parameter-types';

type Provider = 'google' | 'apple';

Given(
  '{actor} has abandoned signing in with {provider}',
  async (w, actor: Actor, provider: Provider) => {
    await w.s.apply(abandonSignIn, actor, provider);
  }
);

When(
  '{actor} abandons signing in with {provider}',
  async (w, actor: Actor, provider: Provider) => {
    await w.s.apply(abandonSignIn, actor, provider);
  }
);
