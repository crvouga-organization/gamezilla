import type { PerfSnapshot } from '@libs/app-root-shared-ts/types';
import { EdgeBanner } from '@pkgs/ui-root-client-ts/dismissible-top-banner';
import { Divider } from '@pkgs/ui-root-client-ts/divider';
import { Pressable } from '@pkgs/ui-root-client-ts/pressable';
import { Narrative } from '@pkgs/ui-root-client-ts/semantic-content';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';

type MetricHealth = 'good' | 'fair' | 'poor';

function fpsHealth(fps: number): MetricHealth {
  if (fps >= 58) return 'good';
  if (fps >= 45) return 'fair';
  return 'poor';
}

function MetricChip(props: {
  readonly label: string;
  readonly value: string;
  readonly health?: MetricHealth | undefined;
}): JSX.Element {
  return (
    <StackHorizontal gap="xs" align="baseline">
      <Narrative purpose="detail">{props.label}</Narrative>
      <Narrative
        purpose="measurement"
        meaning={
          props.health === 'good'
            ? 'success'
            : props.health === 'fair'
              ? 'warning'
              : props.health === 'poor'
                ? 'failure'
                : undefined
        }
      >
        {props.value}
      </Narrative>
    </StackHorizontal>
  );
}

function ExpandedMetrics(props: {
  readonly snap: PerfSnapshot;
  readonly onHide: () => void;
}): JSX.Element {
  const heapLabel = () =>
    props.snap.heapMb === null ? '—' : `${String(props.snap.heapMb)}MB`;
  return (
    <StackVertical>
      <Divider />
      <StackVertical gap="xs" paddingX="md" paddingTop="sm" paddingBottom="sm">
        <StackHorizontal wrap gap="sm">
          <MetricChip label="slow%" value={String(props.snap.slowFramePct)} />
          <MetricChip label="LTn" value={String(props.snap.longTaskCount)} />
          <MetricChip label="heap" value={heapLabel()} />
        </StackHorizontal>
        <Show when={props.snap.longestScript}>
          {(script) => <Narrative purpose="detail">{script()}</Narrative>}
        </Show>
        <Show when={props.snap.inpTarget}>
          {(target) => <Narrative purpose="detail">{target()}</Narrative>}
        </Show>
        <Pressable
          self="start"
          paddingY="xs"
          testId="perf-hud-hide"
          onPress={() => props.onHide()}
          aria-label="Hide performance monitor"
        >
          <Narrative purpose="detail" meaning="active">
            {'Hide'}
          </Narrative>
        </Pressable>
      </StackVertical>
    </StackVertical>
  );
}

export type PerfHudOverlayViewProps = {
  /** The monitor is on. */
  readonly visible: boolean;
  /** The latest sampled metrics. */
  readonly snap: PerfSnapshot;
  /** Turn the monitor off from its expanded panel. */
  readonly onHide: () => void;
};

/**
 * The performance monitor's top banner, presentational: FPS, INP and the
 * longest task, expanding on press to frame, task and heap detail with
 * Hide. `PerfHudOverlay` samples the metrics and owns the preference.
 */
export function PerfHudOverlayView(
  props: PerfHudOverlayViewProps
): JSX.Element {
  const [expanded, setExpanded] = createSignal(false);

  const inpLabel = () =>
    props.snap.inpMs === null ? '—' : `${String(props.snap.inpMs)}ms`;
  const maxLtLabel = () =>
    props.snap.maxLongTaskMs === 0
      ? '—'
      : `${String(props.snap.maxLongTaskMs)}ms`;

  return (
    <EdgeBanner
      position="top"
      visible={props.visible}
      sheet="paper"
      testId="perf-hud"
    >
      <Pressable
        tint={false}
        direction="horizontal"
        align="center"
        gap="md"
        paddingX="md"
        paddingY="xs"
        width="full"
        onPress={() => setExpanded((v) => !v)}
        aria-label="Performance monitor"
        aria-expanded={expanded()}
      >
        <MetricChip
          label="FPS"
          value={String(props.snap.fps)}
          health={fpsHealth(props.snap.fps)}
        />
        <MetricChip label="INP" value={inpLabel()} />
        <MetricChip label="maxLT" value={maxLtLabel()} />
      </Pressable>
      <Show when={expanded()}>
        <ExpandedMetrics snap={props.snap} onHide={() => props.onHide()} />
      </Show>
    </EdgeBanner>
  );
}
