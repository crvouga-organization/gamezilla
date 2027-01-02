import { KEPT_DOCUMENTS_DIR } from '@product/observability-cli-server/kept-documents';

export const ALERT_QUERY_LAUNCHER =
  'product/infrastructure/infra-secrets-server/scripts/obs.ts';

export function alertObsCommand(
  args: readonly string[],
  inherited: Readonly<Record<string, string | undefined>>
): {
  readonly entry: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
} {
  const jobDir = inherited['RUNNER_TEMP'];
  return {
    entry: ALERT_QUERY_LAUNCHER,
    args,
    env: {
      ...inherited,
      NO_COLOR: '1',
      ...(jobDir ? { [KEPT_DOCUMENTS_DIR]: `${jobDir}/obs-documents` } : {}),
    },
  };
}
