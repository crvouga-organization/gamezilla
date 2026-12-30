import { moduleCohesionFindings } from './module-cohesion';
import { packageCohesionFindings } from './package-cohesion';
import type { SrpFinding, SrpPackageInput } from './rules';

export function measurePackageSrpFindings(
  input: SrpPackageInput
): readonly SrpFinding[] {
  return [
    ...packageCohesionFindings(input),
    ...moduleCohesionFindings(input.modules),
  ];
}

export function evaluatePackageSrp(input: SrpPackageInput): readonly string[] {
  return measurePackageSrpFindings(input).map(
    ({ target, rule, message, remedy }) =>
      `${target}: ${rule} ${message} (${remedy})`
  );
}
