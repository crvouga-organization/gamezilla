import type { JSX } from '@solidjs/web';
import { SpaceSessionStatusProvider, SpaceShell } from '../src/space-shell';

export {
  ClaimSpaceShell,
  SpaceShellClaimFrame,
  type SpaceShellSlot,
} from '../src/private-ownership';

export function VisitSession(props: {
  readonly access: 'active' | 'mirror' | 'following';
  readonly paused?: boolean;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <SpaceSessionStatusProvider
      following={props.access === 'following'}
      paused={props.paused === true}
      readOnly={props.access !== 'active'}
      content={null}
    >
      {props.children}
    </SpaceSessionStatusProvider>
  );
}

export function GameVisit(props: {
  readonly back: () => void;
  readonly backLabel?: string;
  readonly backDisabled?: boolean;
  readonly members?: () => void;
  readonly leave?: () => void;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <SpaceShell
      spaceName="Game"
      onBack={props.back}
      backLabel={props.backLabel}
      backDisabled={props.backDisabled}
      onMembers={props.members}
      onLeave={props.leave}
    >
      {props.children}
    </SpaceShell>
  );
}
