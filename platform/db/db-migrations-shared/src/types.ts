export type MigrationEngine = 'postgres' | 'sqlite';

export type MigrationPhase =
  | 'expand'
  | 'contract'
  | 'data'
  | 'mixed'
  | 'unknown';

export type LintSeverity = 'error' | 'warning';

export type MigrationDirective = {
  readonly transactional: boolean;
  readonly phase?: MigrationPhase;
  readonly nolint: readonly string[];
  readonly description?: string;
};

export type MigrationFile = {
  readonly filename: string;
  readonly version: string;
  readonly name: string;
  readonly contents: string;
};

export type Migration = MigrationFile & {
  readonly hash: string;
  readonly statements: readonly string[];
  readonly directive: MigrationDirective;
  readonly phase: MigrationPhase;
};

export type ManifestEntry = {
  readonly version: string;
  readonly filename: string;
  readonly hash: string;
};

export type Manifest = {
  readonly version: 1;
  readonly entries: readonly ManifestEntry[];
  readonly digest: string;
};

export type AppliedMigration = {
  readonly version: string;
  readonly name: string;
  readonly hash: string;
  readonly appliedAt: number;
};

export type LintDiagnostic = {
  readonly code: string;
  readonly severity: LintSeverity;
  readonly message: string;
  readonly migration?: string;
  readonly statementIndex?: number;
  readonly statement?: string;
};

export type MigrationStatusState = 'pending' | 'applied' | 'dirty' | 'missing';

export type MigrationStatusEntry = {
  readonly version: string;
  readonly name: string;
  readonly state: MigrationStatusState;
  readonly hash?: string;
  readonly appliedHash?: string;
};

export type StatusProblem = {
  readonly kind: 'dirty' | 'missing' | 'non-linear';
  readonly version: string;
  readonly message: string;
};
