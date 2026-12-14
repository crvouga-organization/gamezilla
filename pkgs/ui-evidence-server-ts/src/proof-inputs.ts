type Failure = { readonly label: string; readonly problems: readonly string[] };
type Conformance = {
  readonly product: string;
  readonly readiness: string;
  readonly revision: string | null;
  readonly checks: number;
  readonly failures: readonly Failure[];
  readonly failedRequirements: readonly Failure[];
};
type Statement = { readonly id: string; readonly statement: string | null };
type Evidence = {
  readonly kind: string;
  readonly name: string | null;
  readonly classification: string | null;
  readonly bounds: string | null;
};
type Assurance = {
  readonly assumptions: readonly Statement[];
  readonly claims: readonly (Statement & {
    readonly classification: string;
    readonly limitations: readonly string[];
    readonly evidence: readonly Evidence[];
  })[];
};
type Finding = {
  readonly id: string;
  readonly impact: string | null;
  readonly nodes: number | null;
};
type Scan = { readonly shot: string; readonly findings: readonly Finding[] };
type Gap = {
  readonly id: string;
  readonly description: string | null;
  readonly next: string | null;
};
type Unused = {
  readonly affectedFiles: number;
  readonly unusedFiles: number;
  readonly unusedExports: number;
  readonly unusedTypes: number;
  readonly dependencyCycles: number;
};

export type ProofBundle = {
  readonly specs: {
    readonly counts: {
      readonly feature: number;
      readonly dmn: number;
      readonly openSlo: number;
    };
    readonly baseRef: string;
    readonly changed: readonly string[] | null;
    readonly report: Conformance | null;
  };
  readonly formal: readonly {
    readonly package: string;
    readonly tla: number;
    readonly lean: number;
    readonly certificate: Assurance | null;
  }[];
  readonly guardrails: {
    readonly rules: number;
    readonly mechanisms: number;
    readonly analyzers: number;
    readonly gaps: readonly Gap[];
  } | null;
  readonly visual: {
    readonly screenshots: readonly string[];
    readonly videos: readonly string[];
    readonly accessibility: readonly {
      readonly path: string;
      readonly scans: readonly Scan[] | null;
    }[];
    readonly missing: readonly {
      readonly path: string;
      readonly shots: readonly string[] | null;
    }[];
  };
  readonly architecture: {
    readonly graphs: readonly string[];
    readonly infraMap: string | null;
    readonly unused: Unused | null;
  };
};
