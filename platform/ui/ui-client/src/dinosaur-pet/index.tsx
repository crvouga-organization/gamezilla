import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import {
  DinosaurDesigner as Designer,
  type DesignerProps,
  DinosaurFace as Face,
  DinosaurPet as Pet,
  type PetProps,
  PetSettings,
} from '@platform/dinosaur-pet-client/solid';
import type { JSX } from '@solidjs/web';
import { useOptionalReducedMotion } from '../theme-context';
import { usePetLabels } from './labels';
import './pet-theme.css';

export type { DinosaurParts } from '@platform/dinosaur-pet-client/solid';

function Settings(props: { children: JSX.Element }): JSX.Element {
  const labels = usePetLabels();
  const reducedMotion = useOptionalReducedMotion();
  return (
    <PetSettings
      value={{ labels, reducedMotion, visibility: webPageLifecycle }}
    >
      {props.children}
    </PetSettings>
  );
}
export function DinosaurPet(props: PetProps): JSX.Element {
  return (
    <Settings>
      <Pet {...props} />
    </Settings>
  );
}
export function DinosaurFace(props: Parameters<typeof Face>[0]): JSX.Element {
  const reducedMotion = useOptionalReducedMotion();
  return (
    <PetSettings value={{ reducedMotion, visibility: webPageLifecycle }}>
      <Face {...props} />
    </PetSettings>
  );
}
export function DinosaurDesigner(props: DesignerProps): JSX.Element {
  return (
    <Settings>
      <Designer {...props} />
    </Settings>
  );
}
