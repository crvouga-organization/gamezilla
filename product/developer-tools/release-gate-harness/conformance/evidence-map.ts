import type {
  EvidenceMap,
  Proof,
  ProofTable,
} from '@pkgs/conformance-shared-ts/proofs';

import { LINES } from './lines';

const ENVIRONMENTS: ProofTable = {
  "a phone's web browser": [
    { live: 'specs/journeys/critical-journeys.feature' },
    { spec: 'specs/journeys/critical-journeys.feature' },
    { kind: 'behavior' },
  ],
  "a tablet's web browser": [
    { spec: 'specs/app-shell/device-layouts.feature' },
    { kind: 'behavior' },
  ],
  "a computer's web browser": [
    { spec: 'specs/app-shell/device-layouts.feature' },
    { kind: 'behavior' },
  ],
  'touch and pointer': [
    { spec: 'specs/app-shell/device-layouts.feature' },
    { spec: 'specs/app-shell/accessibility.feature' },
  ],
  'portrait and landscape': [
    { spec: 'specs/app-shell/device-layouts.feature' },
  ],
  'keyboard and listening': [{ spec: 'specs/app-shell/accessibility.feature' }],
  online: [
    { spec: 'specs/sync-engine/notes-across-devices.feature' },
    { spec: 'specs/sync-engine/notes-arrive-quickly.feature' },
    { spec: 'specs/spaces/space-live-presence.feature' },
    { spec: 'specs/app-shell/connection-restore.feature' },
  ],
  offline: [
    { spec: 'specs/app-shell/offline-open.feature' },
    { spec: 'specs/sync-engine/notes-offline.feature' },
    { spec: 'specs/sync-engine/a-long-time-offline.feature' },
    { spec: 'specs/sync-engine/online-only-actions.feature' },
    { spec: 'specs/play/puzzle-offline.feature' },
    { spec: 'specs/billing/billing-offline-grace.feature' },
    { spec: 'specs/profile/offline-sign-in.feature' },
    { spec: 'specs/friends/social-needs-connection.feature' },
    { spec: 'specs/spaces/space-needs-connection.feature' },
  ],
  'an app one version behind': [
    { spec: 'specs/app-shell/app-updates.feature' },
    { spec: 'specs/sync-engine/notes-across-app-updates.feature' },
  ],
  English: [{ task: '@libs/release-gate-harness-ts#ci:i18n' }],
  UTC: [
    { spec: 'specs/play/daily-puzzle-limit.dmn' },
    { spec: 'specs/play/puzzle-limits-by-kind.feature' },
  ],
};

const PUBLIC_CONTRACTS: ProofTable = {
  'durable matchmaking outcomes': [
    { spec: 'specs/matchmaking/search-identity.feature' },
    { spec: 'specs/matchmaking/lasting-outcomes.feature' },
    { spec: 'specs/matchmaking/waits-after-time-away.feature' },
    { spec: 'specs/matchmaking/competing-waits.feature' },
  ],
  'private matched games': [
    { spec: 'specs/play/matched-game-turns.feature' },
    { spec: 'specs/play/matched-game-recovery.feature' },
    { spec: 'specs/play/matched-game-ownership.feature' },
    { spec: 'specs/play/matched-game-ready.openslo.yaml' },
  ],
  'reusable chessboard': [
    { spec: 'specs/chess/board-authority.feature' },
    { spec: 'specs/chess/board-sound.feature' },
    { spec: 'specs/chess/board-motion.feature' },
    { spec: 'specs/chess/board-accessibility.feature' },
    { spec: 'specs/chess/board-opening.feature' },
    { spec: 'specs/chess/board-feedback.feature' },
    { spec: 'specs/chess/board-interaction.feature' },
    { spec: 'specs/chess/board-special-moves.feature' },
    { spec: 'specs/chess/board-promotion.feature' },
    { spec: 'specs/chess/board-black-promotion.feature' },
    { spec: 'specs/chess/board-options.feature' },
    { spec: 'specs/chess/board-annotations.feature' },
    { spec: 'specs/chess/board-premoves.feature' },
    { spec: 'specs/chess/board-independence.feature' },
    { spec: 'specs/chess/puzzle-sound.feature' },
    { task: '@pkgs/chess-board-root-client-ts#test' },
    { task: '@pkgs/chess-board-root-harness-ts#test:contract' },
    { task: '@pkgs/chess-board-core-shared-ts#test' },
    { task: '@libs/game-session-client-ts#verify:board-contract' },
    { task: '@libs/game-matchmaking-client-ts#verify:board-contract' },
    { task: '@libs/chess-puzzle-client-ts#verify:board-contract' },
  ],
  'account privacy': [
    { spec: 'specs/profile/account-deletion.feature' },
    { spec: 'specs/profile/personal-data-export.feature' },
    { spec: 'specs/profile/personal-data-retention.feature' },
    { spec: 'specs/billing/deleted-account-payments.feature' },
    { spec: 'specs/app-shell/privacy-retention.feature' },
  ],
  'test worlds and checkpoints': [
    { spec: 'specs/developer-tools/test-world-views.feature' },
    { spec: 'specs/developer-tools/checkpoints.feature' },
  ],
  'data notebooks': [{ spec: 'specs/developer-tools/data-notebook.feature' }],
  'release checks': [{ spec: 'specs/developer-tools/release-check.feature' }],
  'space links': [
    { spec: 'specs/spaces/space-links.feature' },
    { spec: 'specs/spaces/space-guest-link-join.feature' },
  ],
  'app addresses': [
    { spec: 'specs/app-shell/app-addresses.feature' },
    { live: 'specs/app-shell/reaching-the-app.feature' },
  ],
  'older apps': [
    { spec: 'specs/app-shell/app-updates.feature' },
    { spec: 'specs/sync-engine/notes-across-app-updates.feature' },
  ],
  'health report': [
    { live: 'specs/app-shell/serving-people.feature' },
    { live: 'specs/app-shell/availability.openslo.yaml' },
  ],
};

const RELEASE_GATES: ProofTable = {
  'dependency vulnerabilities': [{ task: '@libs/tools-harness-ts#ci:audit' }],
  'dependency consistency': [{ task: '@libs/tools-harness-ts#ci:syncpack' }],
  'leaked secrets': [{ task: '@libs/tools-harness-ts#verify:secrets' }],
  'settings the app needs': [
    { task: '@libs/secrets-shared-ts#test' },
    { live: 'specs/app-shell/connected-services.feature' },
  ],
  'release artifact limits': [
    { task: '@apps/product-ts#verify:worker-bundle' },
  ],
  'retirement of old app versions': [
    { task: '@apps/product-ts#verify:worker-retirement' },
  ],
  'database evolution': [
    { task: '@libs/runtime-server-ts#verify:schema-evolution' },
  ],
  'infrastructure policy': [{ task: '@libs/infra-shared-ts#lint' }],
  'workflow validity': [{ task: '@libs/tools-harness-ts#verify:actionlint' }],
  'type safety': [{ task: 'tc' }],
  lint: [{ task: 'lint' }, { task: '@libs/tools-harness-ts#verify:root-lint' }],
};

const line = (id: keyof typeof LINES): Proof => ({ line: id });

const PRODUCTION_READINESS: ProofTable = {
  'specification validity': [
    line('manifest'),
    line('decision-analysis'),
    line('objective-validity'),
  ],
  'implementation conformance': [line('decision-conformance')],
  'permission enforcement': [
    line('permission-enforcement'),
    line('permission-coverage'),
  ],
  'assembled system acceptance': [
    line('acceptance'),
    line('journeys'),
    line('product-routes'),
  ],
  'accessibility conformance': [line('accessibility')],
  'production-safe synthetics': [line('synthetics')],
  'quality objectives': [line('harness-objectives'), line('live-objectives')],
  'release engineering gates': [line('release-gates')],
  completeness: [
    line('capabilities'),
    line('permission-coverage'),
    line('adapters'),
    line('conformance-verifications'),
  ],
};

const ACCESSIBILITY: readonly string[] = [
  'specs/app-shell/accessibility.feature',
  'specs/chess/puzzle-assistant-accessibility.feature',
];

export const RELEASE_GATE_TASKS: readonly string[] = [
  ...new Set(
    Object.values(RELEASE_GATES).flatMap((proofs) =>
      proofs.flatMap((proof) => ('task' in proof ? [proof.task] : []))
    )
  ),
];

export const EVIDENCE_MAP: EvidenceMap = {
  environments: ENVIRONMENTS,
  'public contracts': PUBLIC_CONTRACTS,
  'release gates': RELEASE_GATES,
  'production readiness': PRODUCTION_READINESS,
  lines: Object.fromEntries(
    Object.entries(LINES).map(([id, definition]) => [
      id,
      id === 'release-gates'
        ? RELEASE_GATE_TASKS.map((task) => ({ task }))
        : definition.feeds,
    ])
  ),
  accessibility: ACCESSIBILITY,
};
