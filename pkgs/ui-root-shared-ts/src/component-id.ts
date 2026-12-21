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

const env: Readonly<Record<string, unknown>> = import.meta.env;

export const COMPONENT_IDS_ENABLED: boolean =
  env['VITE_TEST_HOOKS'] === '1' ||
  (env['DEV'] === true && env['VITE_TEST_HOOKS'] !== '0');

export const TEST_PROBES_ENABLED =
  COMPONENT_IDS_ENABLED && env['VITE_TEST_HOOKS'] !== '0';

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
