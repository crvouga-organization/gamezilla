// @io-wall-ok build
export const OBSERVATION_FIELDS = [
  'access-end',
  'action',
  'alive',
  'answering',
  'attemptid',
  'battleship-rounds',
  'billing-available',
  'code',
  'complete',
  'control',
  'correct',
  'credit-cents',
  'debugger-client',
  'documentid',
  'draws',
  'harness-part',
  'inbox-answer',
  'inbox-state',
  'inbox-unread',
  'inbox-urgency',
  'kind',
  'leave',
  'left',
  'losses',
  'moves',
  'mutation',
  'notice',
  'offer',
  'outcome',
  'packrevisionid',
  'panel-id',
  'period-end',
  'phase',
  'place',
  'policyVersion',
  'proven',
  'pushes',
  'puzzle',
  'reason',
  'removed',
  'revisionid',
  'round',
  'score',
  'screen',
  'sensitive',
  'solved',
  'sourceid',
  'stage',
  'state',
  'status',
  'steering',
  'target',
  'testid',
  'tier',
  'tool',
  'unshared',
  'view-id',
  'window-action',
  'window-part',
  'wins',
] as const;
export const OBSERVATION_SUBJECTS = [
  'CompanionReviewReport',
  'DenialModal',
  'FriendsRowsSection',
  'GameHistoryScreen',
  'GameSessionContent',
  'LocalDatabaseBootErrorScreen',
  'RootErrorBoundary',
] as const;

export type ObservationData = Readonly<
  Partial<Record<(typeof OBSERVATION_FIELDS)[number], string>>
> & {
  readonly component?: (typeof OBSERVATION_SUBJECTS)[number];
};

export type ComponentDataSet = Record<string, string>;

export type ComponentDataAttrs = Record<`data-${string}`, string>;

export function componentIdsEnabled(
  env: Readonly<Record<string, unknown>>
): boolean {
  const hooks = env['VITE_TEST_HOOKS'];
  return hooks === '1' || (hooks !== '0' && env['DEV'] === true);
}

export const COMPONENT_IDS_ENABLED = componentIdsEnabled(import.meta.env);

// componentIdsEnabled already returns false when VITE_TEST_HOOKS is '0'.
export const TEST_PROBES_ENABLED = COMPONENT_IDS_ENABLED;

export function componentId(name: string): string | undefined {
  return COMPONENT_IDS_ENABLED ? name : undefined;
}

export function componentDataAttrs(
  name: string,
  incoming: ComponentDataSet | undefined
): ComponentDataAttrs {
  if (!COMPONENT_IDS_ENABLED) return dataAttrs(incoming);
  return { 'data-component': name, ...dataAttrs(incoming) };
}

export function dataAttrs(
  incoming: ComponentDataSet | undefined
): ComponentDataAttrs {
  if (incoming === undefined) return {};
  const out: ComponentDataAttrs = {};
  for (const [key, value] of Object.entries(incoming)) {
    out[`data-${key}`] = value;
  }
  return out;
}
