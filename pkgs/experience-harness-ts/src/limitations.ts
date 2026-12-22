type GapKind =
  | 'service'
  | 'fixture'
  | 'component'
  | 'journey'
  | 'security'
  | 'deployment';
type Limitation = { kind: GapKind; reason: string };
function needs(kind: GapKind, reason: string): Limitation {
  return { kind, reason };
}
export const limitations: Readonly<Record<string, Limitation>> = {
  'auth/stolen-sign-ins': needs(
    'security',
    'Account protection belongs to the isolated authentication checks. No replay of stolen sign-ins in a recording.'
  ),
  'billing/payment-provider-switch': needs(
    'service',
    'The isolated application starts one provider. Migration, portal routing and duplicate renewal checks require two providers in one environment.'
  ),
  'billing/payments': needs(
    'deployment',
    'The production payment boundary must be audited separately. Walkthroughs use only local test payments.'
  ),
  'games/finding-an-opponent-slow-search': needs(
    'journey',
    'No recording waits half a minute with an empty queue yet. The specification and the waiting stories cover each state.'
  ),
  'games/matched-game-away-claim': needs(
    'journey',
    'No recording keeps an opponent away for a whole minute yet. The specification and the live match stories cover each state.'
  ),
  'games/matched-game-casual': needs(
    'journey',
    'No recording chooses a casual game before the search yet. The specification and the result stories cover each state.'
  ),
  'hearts/hearts-matched-turn-limit': needs(
    'journey',
    'No recording leaves a matched Hearts table yet. The specification and the live match stories cover each state.'
  ),
  'runtime/connected-services': needs(
    'deployment',
    'External service availability is an independent environment check.'
  ),
  'runtime/data-copies': needs(
    'deployment',
    'Recovery point age requires the backup inventory of the target environment.'
  ),
  'runtime/declared-environment': needs(
    'deployment',
    'Detecting manual drift requires a deployment inventory and its declared configuration.'
  ),
  'runtime/environment-release': needs(
    'deployment',
    'Release preparation and notification delivery belong to the release pipeline.'
  ),
  'runtime/privacy-retention': needs(
    'service',
    'Verify deletion and retained progress by restoring an isolated backup.'
  ),
  'runtime/request-records': needs(
    'service',
    'Inspect service request records separately. Browser console logs do not establish server retention.'
  ),
};
