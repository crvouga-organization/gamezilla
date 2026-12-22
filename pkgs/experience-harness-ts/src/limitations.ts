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
  'runtime/find-a-game': needs(
    'journey',
    'No recorded walkthrough searches for a game by name yet. The rendered application scenarios cover it.'
  ),
  'runtime/play-from-lobby': needs(
    'journey',
    'No recorded walkthrough starts a game from the lobby yet. The rendered application scenarios and the press count cover it.'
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
