import type { MetricContract } from '@pkgs/observability-root-shared-ts/metric-contract';

export const PROBE_CHECKS = ['app-shell', 'api-ready', 'broker'] as const;

export type ProbeCheck = (typeof PROBE_CHECKS)[number];

export const PROBE_DIMENSION = 'app.probe';

export const PROBE_SUCCESS_METRIC: MetricContract = {
  name: 'synthetic.probe.success',
  description:
    'One sample per outside probe per run: 1 when the probe reached its target and every assertion held, 0 otherwise',
  type: 'gauge',
  unit: '{result}',
  dimensions: { [PROBE_DIMENSION]: PROBE_CHECKS },
  environmentScoped: true,
};

export const PROBE_DURATION_METRIC: MetricContract = {
  name: 'synthetic.probe.duration',
  description:
    'How long one outside probe took, from sending the request to the last byte of the answer',
  type: 'gauge',
  unit: 's',
  dimensions: { [PROBE_DIMENSION]: PROBE_CHECKS },
  environmentScoped: true,
};

export const PROBE_CERT_EXPIRY_METRIC: MetricContract = {
  name: 'synthetic.probe.certificate.expiry',
  description:
    'When the TLS certificate an outside probe was shown expires, in Unix seconds',
  type: 'gauge',
  unit: 's',
  dimensions: { [PROBE_DIMENSION]: PROBE_CHECKS },
  environmentScoped: true,
};
