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
  'auth/passkey': needs(
    'service',
    'The isolated stack is served from 127.0.0.1, where browsers make no passkeys. The sign-in harness plays every rule with a real signature and a real server.'
  ),
  'billing/payment-provider-switch': needs(
    'service',
    'The isolated application starts one provider. Migration, portal routing and duplicate renewal checks require two providers in one environment.'
  ),
  'billing/payments': needs(
    'deployment',
    'The production payment boundary must be audited separately. Walkthroughs use only local test payments.'
  ),
  'app-shell/connected-services': needs(
    'deployment',
    'External service availability is an independent environment check.'
  ),
  'app-shell/data-copies': needs(
    'deployment',
    'Recovery point age requires the backup inventory of the target environment.'
  ),
  'app-shell/declared-environment': needs(
    'deployment',
    'Detecting manual drift requires a deployment inventory and its declared configuration.'
  ),
  'app-shell/environment-release': needs(
    'deployment',
    'Release preparation and notification delivery belong to the release pipeline.'
  ),
  'app-shell/privacy-retention': needs(
    'service',
    'Verify deletion and retained progress by restoring an isolated backup.'
  ),
  'app-shell/request-records': needs(
    'service',
    'Inspect service request records separately. Browser console logs do not establish server retention.'
  ),
};
