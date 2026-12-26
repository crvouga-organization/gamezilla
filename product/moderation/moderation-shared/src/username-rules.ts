import type { AppModeration, TeamRule } from './policy';

const usernameRules = new WeakMap<AppModeration, readonly string[]>();

export function usernameRuleSnapshot(moderation: AppModeration) {
  return usernameRules.get(moderation);
}

export function rememberUsernameRules(
  moderation: AppModeration,
  rules: readonly TeamRule[]
) {
  usernameRules.set(
    moderation,
    Object.freeze(
      rules.filter((rule) => rule.kind === 'username').map((rule) => rule.name)
    )
  );
}
