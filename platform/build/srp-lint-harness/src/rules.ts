export const SRP_RULE_IDS = [
  'SRP-PKG-NAME',
  'SRP-PKG-FILES',
  'SRP-PKG-DEPS',
  'SRP-PKG-COHESION',
  'SRP-PKG-PREFIX-CLUSTER',
  'SRP-MOD-EXPORTS',
  'SRP-MOD-IO-CAPS',
  'SRP-FN-BOOL-FLAG',
] as const;

export type SrpRuleId = (typeof SRP_RULE_IDS)[number];

export const SOURCE_EXT_RE = /\.[cm]?[jt]sx?$/;

export function isOwnedProductionModule(path: string): boolean {
  return (
    /^(?:src|scripts)\//.test(path) &&
    SOURCE_EXT_RE.test(path) &&
    !/\.(?:test|stories)\.[cm]?[jt]sx?$/.test(path) &&
    !/\.d\.[cm]?ts$/.test(path)
  );
}

export const SRP_THRESHOLDS = {
  maxPackageFiles: 20,
  maxPackageDependencies: 18,
  minFilesForCohesionCheck: 4,
  maxDisconnectedComponents: 2,
  minFilesPerPrefixCluster: 3,
  maxPrefixClusters: 1,
  maxModuleValueExports: 10,
  maxSrcIoCapabilities: 2,
  maxScriptIoCapabilities: 3,
} as const;

export const BANNED_CATCH_ALL_STEMS: ReadonlySet<string> = new Set([
  'tools',
  'utils',
  'util',
  'helpers',
  'helper',
  'common',
  'misc',
  'general',
  'stuff',
]);

export type SrpSourceFile = {
  readonly path: string;
  readonly text: string;
};

export type SrpManifest = {
  readonly exports?: unknown;
  readonly name?: string;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
};

export type SrpFinding = {
  readonly rule: SrpRuleId;
  readonly target: string;
  readonly message: string;
  readonly remedy: string;
};

export type SrpRatchet = Readonly<
  Record<string, Readonly<Partial<Record<SrpRuleId, number>>>>
>;

export type SrpPackageInput = {
  readonly pkg: string;
  readonly manifest: SrpManifest;
  readonly modules: readonly SrpSourceFile[];
};
