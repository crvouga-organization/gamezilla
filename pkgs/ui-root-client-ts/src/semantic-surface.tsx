import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { untrack } from 'solid-js';
import { type SurfacePurpose, surfacePlan } from './private-surface-policy';
import { ResponsiveSurface } from './responsive-surface/index';

export type SurfaceProps = {
  purpose: SurfacePurpose;
  visible: boolean;
  title: JSX.Element;
  onClose: () => void;
  name?: string | undefined;
  taskId?: string | undefined;
  closeDataSet?: ComponentDataSet | undefined;
  dataSet?: ComponentDataSet | undefined;
  children: JSX.Element;
  step?: { initial: boolean; active: boolean };
  pending?: boolean | undefined;
};

export function Surface(props: SurfaceProps): JSX.Element {
  const plan = () => surfacePlan[props.purpose];
  return (
    <ResponsiveSurface
      visible={props.visible}
      onClose={props.onClose}
      title={props.title}
      label={props.name}
      kind={plan().kind}
      size={plan().size}
      presentation={plan().presentation}
      height={plan().height}
      maxHeight={plan().maxHeight}
      closable={!props.pending}
      stackId={props.taskId}
      cues={
        props.step === undefined
          ? undefined
          : {
              get open() {
                return props.step?.initial ? 'modal-open' : undefined;
              },
              get close() {
                return untrack(() => props.step?.active)
                  ? undefined
                  : 'modal-close';
              },
            }
      }
      closeDataSet={props.closeDataSet}
      dataSet={props.dataSet}
    >
      {props.children}
    </ResponsiveSurface>
  );
}
