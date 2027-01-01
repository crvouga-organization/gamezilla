export type PrivacyTask = 'privacy' | 'export' | 'delete' | 'receipt';

export type PrivacyRoute = {
  readonly task: PrivacyTask;
  readonly fromAccount: boolean;
  readonly accountId?: string;
};

/** A linked export stays scoped to that owner, regardless of search options. */
export function privacyRoute(
  params: Record<string, string | undefined>
): PrivacyRoute {
  const accountId = params['accountId'];
  if (accountId !== undefined)
    return { task: 'export', fromAccount: false, accountId };
  const task = params['task'];
  if (task === 'export' || task === 'delete')
    return { task, fromAccount: params['from'] === 'account' };
  return {
    task: task === 'receipt' ? 'receipt' : 'privacy',
    fromAccount: false,
  };
}
