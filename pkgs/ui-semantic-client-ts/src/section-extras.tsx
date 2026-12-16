import { Card } from '@pkgs/ui-root-client-ts/card';
import { Divider } from '@pkgs/ui-root-client-ts/divider';
import { Grid } from '@pkgs/ui-root-client-ts/grid';
import { ScreenBodyScrollView } from '@pkgs/ui-root-client-ts/screen-body-scroll-view';
import { ScrollView } from '@pkgs/ui-root-client-ts/scroll-view';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { type Content, Section } from './section-layout';
import {
  type ListingPurpose,
  listingPlan,
  type RegionPurpose,
  type Relationship,
  regionPlan,
  relatedPlan,
  type Tracking,
} from './structure-policy';

/** A self-contained step of a workflow, with an independent section landmark. */
export function Task(
  props: Pick<Content, 'children' | 'dataSet'>
): JSX.Element {
  return <Card dataSet={props.dataSet}>{props.children}</Card>;
}

/** Related units retain their document order as available space changes. */
export function Related(
  props: Content & { relationship: Relationship }
): JSX.Element {
  const plan = () => relatedPlan(props.relationship);
  return (
    <Grid
      columns={plan().columns}
      align={plan().align}
      gap={plan().gap}
      testId={props.testId}
      dataSet={props.dataSet}
    >
      {props.children}
    </Grid>
  );
}

type NamedRegion = 'moves' | 'candidates' | 'diagnostics';
type RegionProps = { children: JSX.Element; dataSet?: Tracking } & (
  | { purpose: NamedRegion; name: string }
  | { purpose: Exclude<RegionPurpose, NamedRegion>; name?: never }
);

/** An independent task within a larger workspace. Named regions remain reachable by keyboard. */
export function Region(props: RegionProps): JSX.Element {
  return (
    <ScrollView
      {...regionPlan(props.purpose)}
      aria-label={props.name}
      dataSet={
        props.purpose === 'moves'
          ? { ...props.dataSet, 'record-outline': 'true' }
          : props.dataSet
      }
    >
      {props.children}
    </ScrollView>
  );
}

/** The records of a directory keep their place as the user visits other pages. */
export function Records(props: {
  purpose: ListingPurpose;
  children: JSX.Element;
}): JSX.Element {
  return (
    <ScreenBodyScrollView {...listingPlan(props.purpose)}>
      {props.children}
    </ScreenBodyScrollView>
  );
}

const segments = {
  statechart: { group: 'statechart', relationship: 'dependency' },
  evidence: { group: 'chapter', relationship: 'supplement' },
  readings: { group: 'unit', relationship: 'supplement' },
  results: { group: 'sequence', relationship: 'supplement' },
  attribute: { group: 'unit', relationship: 'record' },
  participants: { group: null, relationship: 'supplement' },
} as const;

export function Supplementary(props: {
  readonly subject: keyof typeof segments;
  readonly children: JSX.Element;
}): JSX.Element {
  const plan = () => segments[props.subject];
  const contents = () =>
    plan().relationship === 'record' ? (
      <>
        {props.children}
        <Divider />
      </>
    ) : (
      <>
        <Divider
          orientation={
            plan().relationship === 'dependency' ? 'vertical' : 'horizontal'
          }
        />
        {props.children}
      </>
    );
  return (
    <Show when={plan().group} fallback={contents()}>
      {(group) => <Section purpose={group()}>{contents()}</Section>}
    </Show>
  );
}
