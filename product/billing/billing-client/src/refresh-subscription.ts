export type RefreshSubscriptionDeps = {
  readonly ask: () => Promise<boolean>;
  readonly refresh: () => Promise<void>;
};

export async function refreshSubscription(
  deps: RefreshSubscriptionDeps
): Promise<boolean> {
  try {
    if (!(await deps.ask())) return false;
    await deps.refresh();
    return true;
  } catch {
    return false;
  }
}
