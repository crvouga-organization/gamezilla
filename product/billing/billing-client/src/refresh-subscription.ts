export type RefreshSubscriptionDeps = {
  readonly ask: () => Promise<boolean>;
  readonly refresh: () => void;
};

export async function refreshSubscription(
  deps: RefreshSubscriptionDeps
): Promise<boolean> {
  let confirmed: boolean;
  try {
    confirmed = await deps.ask();
  } catch {
    return false;
  }
  if (confirmed) deps.refresh();
  return confirmed;
}
