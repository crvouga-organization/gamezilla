import { abandonSignIn } from '@product/test-world-harness/auth-actions';
import { Given, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';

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
