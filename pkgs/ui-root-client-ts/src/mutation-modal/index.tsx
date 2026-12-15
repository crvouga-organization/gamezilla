import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { createRenderEffect, untrack } from 'solid-js';
import type { MutationFace, MutationStepProps } from '../mutation-step/index';
import { useMutationStep } from '../mutation-step/index';
import { ResponsiveSurface } from '../responsive-surface/index';

export { resolveMutationSurfaceClose } from '../mutation-step/index';

export type MutationModalProps = MutationStepProps & {
  visible: boolean;
  form?: boolean;
  /** Stable surface-stack id; keeps this dialog above remounting underlays. */
  stackId?: string | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

/**
 * Confirm a change or submit a short form in one focused dialog. The frame
 * stays mounted through slow progress, retry and completion so focus stays
 * with the task. Closing the dialog leaves an operation in progress.
 */
export function MutationModal(props: MutationModalProps): JSX.Element {
  const step = useMutationStep(props);
  createRenderEffect(
    () => props.visible,
    (visible) => {
      if (visible && untrack(step.phase) !== 'loading') step.reset();
    }
  );
  const face = (): MutationFace => step.face();
  return (
    <ResponsiveSurface
      visible={props.visible}
      onClose={step.close}
      closable
      title={step.title(face())}
      presentation="modal"
      size="small"
      inset={!(props.form ?? 'children' in props)}
      stackId={props.stackId}
      cues={{
        get open() {
          return untrack(face) === 'idle' ? 'modal-open' : undefined;
        },
        get close() {
          return props.visible ? undefined : 'modal-close';
        },
      }}
      dataSet={{
        component: 'MutationModal',
        phase: face(),
        ...props.dataSet,
      }}
    >
      <step.Face face={face()} />
    </ResponsiveSurface>
  );
}
