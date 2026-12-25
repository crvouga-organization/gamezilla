import type {
  EvidenceMap,
  Proof,
  ProofTable,
} from '@platform/conformance-shared/proofs';

import { LINES } from './lines';

const ENVIRONMENTS: ProofTable = {
  "a phone's web browser": [
    { live: 'product/journeys/specs/critical-journeys.feature' },
    { spec: 'product/journeys/specs/critical-journeys.feature' },
    { kind: 'behavior' },
  ],
  "a tablet's web browser": [
    { spec: 'product/app-shell/specs/device-layouts.feature' },
    { kind: 'behavior' },
  ],
  "a computer's web browser": [
    { spec: 'product/app-shell/specs/device-layouts.feature' },
    { kind: 'behavior' },
  ],
  'touch and pointer': [
    { spec: 'product/app-shell/specs/device-layouts.feature' },
    { spec: 'product/app-shell/specs/accessibility.feature' },
  ],
  'portrait and landscape': [
    { spec: 'product/app-shell/specs/device-layouts.feature' },
  ],
  'keyboard and listening': [
    { spec: 'product/app-shell/specs/accessibility.feature' },
  ],
  online: [
    { spec: 'platform/sync-engine/specs/notes-across-devices.feature' },
    { spec: 'platform/sync-engine/specs/notes-arrive-quickly.feature' },
    { spec: 'product/spaces/specs/space-live-presence.feature' },
    { spec: 'product/app-shell/specs/connection-restore.feature' },
  ],
  offline: [
    { spec: 'product/app-shell/specs/offline-open.feature' },
    { spec: 'platform/sync-engine/specs/notes-offline.feature' },
    { spec: 'platform/sync-engine/specs/a-long-time-offline.feature' },
    { spec: 'platform/sync-engine/specs/online-only-actions.feature' },
    { spec: 'product/play/specs/puzzle-offline.feature' },
    { spec: 'product/billing/specs/billing-offline-grace.feature' },
    { spec: 'product/profile/specs/offline-sign-in.feature' },
    { spec: 'product/friends/specs/social-needs-connection.feature' },
    { spec: 'product/spaces/specs/space-needs-connection.feature' },
  ],
  'an app one version behind': [
    { spec: 'product/app-shell/specs/app-updates.feature' },
    { spec: 'platform/sync-engine/specs/notes-across-app-updates.feature' },
  ],
  English: [{ task: '@product/release-gate-harness#ci:i18n' }],
  UTC: [
    { spec: 'product/play/specs/daily-puzzle-limit.dmn' },
    { spec: 'product/play/specs/puzzle-limits-by-kind.feature' },
  ],
};

const PUBLIC_CONTRACTS: ProofTable = {
  'durable matchmaking outcomes': [
    { spec: 'platform/matchmaking/specs/search-identity.feature' },
    { spec: 'platform/matchmaking/specs/lasting-outcomes.feature' },
    { spec: 'platform/matchmaking/specs/waits-after-time-away.feature' },
    { spec: 'platform/matchmaking/specs/competing-waits.feature' },
  ],
  'private matched games': [
    { spec: 'product/play/specs/matched-game-turns.feature' },
    { spec: 'product/play/specs/matched-game-recovery.feature' },
    { spec: 'product/play/specs/matched-game-ownership.feature' },
    { spec: 'product/play/specs/matched-game-ready.openslo.yaml' },
  ],
  'reusable chessboard': [
    { spec: 'product/games/chess/specs/board-authority.feature' },
    { spec: 'product/games/chess/specs/board-sound.feature' },
    { spec: 'product/games/chess/specs/board-motion.feature' },
    { spec: 'product/games/chess/specs/board-accessibility.feature' },
    { spec: 'product/games/chess/specs/board-opening.feature' },
    { spec: 'product/games/chess/specs/board-feedback.feature' },
    { spec: 'product/games/chess/specs/board-interaction.feature' },
    { spec: 'product/games/chess/specs/board-special-moves.feature' },
    { spec: 'product/games/chess/specs/board-promotion.feature' },
    { spec: 'product/games/chess/specs/board-black-promotion.feature' },
    { spec: 'product/games/chess/specs/board-options.feature' },
    { spec: 'product/games/chess/specs/board-annotations.feature' },
    { spec: 'product/games/chess/specs/board-premoves.feature' },
    { spec: 'product/games/chess/specs/board-independence.feature' },
    { spec: 'product/games/chess/specs/puzzle-sound.feature' },
    { task: '@product/chess-board-client#test' },
    { task: '@product/chess-board-harness#test:contract' },
    { task: '@product/chess-board-core-shared#test' },
    { task: '@product/game-session-client#verify:board-contract' },
    { task: '@product/game-matchmaking-client#verify:board-contract' },
    { task: '@product/chess-puzzle-client#verify:board-contract' },
  ],
  'account privacy': [
    { spec: 'product/profile/specs/account-deletion.feature' },
    { spec: 'product/profile/specs/personal-data-export.feature' },
    { spec: 'product/profile/specs/personal-data-retention.feature' },
    { spec: 'product/billing/specs/deleted-account-payments.feature' },
    { spec: 'product/app-shell/specs/privacy-retention.feature' },
  ],
  'test worlds and checkpoints': [
    { spec: 'product/developer-tools/specs/test-world-views.feature' },
    { spec: 'product/developer-tools/specs/checkpoints.feature' },
  ],
  'data notebooks': [
    { spec: 'product/developer-tools/specs/data-notebook.feature' },
  ],
  'release checks': [
    { spec: 'product/developer-tools/specs/release-check.feature' },
  ],
  'space links': [
    { spec: 'product/spaces/specs/space-links.feature' },
    { spec: 'product/spaces/specs/space-guest-link-join.feature' },
  ],
  'app addresses': [
    { spec: 'product/app-shell/specs/app-addresses.feature' },
    { live: 'product/app-shell/specs/reaching-the-app.feature' },
  ],
  'older apps': [
    { spec: 'product/app-shell/specs/app-updates.feature' },
    { spec: 'platform/sync-engine/specs/notes-across-app-updates.feature' },
  ],
  'health report': [
    { live: 'product/app-shell/specs/serving-people.feature' },
    { live: 'product/app-shell/specs/availability.openslo.yaml' },
  ],
};

const RELEASE_GATES: ProofTable = {
  'dependency vulnerabilities': [
    { task: '@platform/workspace-cli-harness#ci:audit' },
  ],
  'dependency consistency': [
    { task: '@platform/workspace-cli-harness#ci:syncpack' },
  ],
  'leaked secrets': [
    { task: '@platform/workspace-cli-harness#verify:secrets' },
  ],
  'settings the app needs': [
    { task: '@product/infra-secrets-shared#test' },
    { live: 'product/app-shell/specs/connected-services.feature' },
  ],
  'release artifact limits': [{ task: '@apps/stack#verify:worker-bundle' }],
  'retirement of old app versions': [
    { task: '@apps/stack#verify:worker-retirement' },
  ],
  'database evolution': [
    { task: '@product/app-shell-server#verify:schema-evolution' },
  ],
  'infrastructure policy': [{ task: '@product/infra-shared#lint' }],
  'workflow validity': [
    { task: '@platform/workspace-cli-harness#verify:actionlint' },
  ],
  'type safety': [{ task: 'tc' }],
  lint: [
    { task: 'lint' },
    { task: '@platform/workspace-cli-harness#verify:root-lint' },
  ],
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
  'product/app-shell/specs/accessibility.feature',
  'product/games/chess/specs/puzzle-assistant-accessibility.feature',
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
