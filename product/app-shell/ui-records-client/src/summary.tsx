import { MetricStrip } from '@pkgs/ui-root-client-ts/metric-strip';
import { PendingActivity } from '@pkgs/ui-root-client-ts/spinner';
import type { JSX } from '@solidjs/web';

export type Fact = {
  readonly label: string;
  readonly value: string;
  readonly testId?: string | undefined;
};
type Figure = Omit<Fact, 'label' | 'value'> & {
  readonly label: JSX.Element;
  readonly value: string | number;
  readonly detail?: JSX.Element;
  readonly valueTestId?: string;
};
type SummaryProps = { readonly label: string; readonly testId?: string } & (
  | { readonly state: 'ready'; readonly figures: readonly Figure[] }
  | {
      readonly state: 'pending';
      readonly figures: readonly { readonly label: JSX.Element }[];
    }
);
/** Report the requested figures once they are ready and preserve their identity while loading. */
export function Summary(props: SummaryProps): JSX.Element {
  const values = () =>
    props.state === 'ready'
      ? props.figures
      : props.figures.map((figure) => ({
          label: figure.label,
          value: <PendingActivity scope="operation" />,
        }));
  return (
    <MetricStrip
      aria-label={props.label}
      metrics={values()}
      dataSet={props.testId === undefined ? {} : { testid: props.testId }}
    />
  );
}
