import {
  CheckCheckIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  DoorOpenIcon,
  LockIcon,
  LogOutIcon,
  PlusIcon,
  SmartphoneIcon,
  UserIcon,
  UserPlusIcon,
} from '@pkgs/ui-root-client-ts/icons';
import { MenuRowActionMark } from '@pkgs/ui-root-client-ts/menu-row';
import type { JSX } from '@solidjs/web';

const entryTasks = {
  claimSeat: () => <UserIcon size="md" />,
  leaveSeat: () => <LogOutIcon size="md" />,
  localPlayer: () => <SmartphoneIcon size="md" />,
  openSeat: () => <DoorOpenIcon size="md" />,
  closeSeat: () => <LockIcon size="md" />,
  visit: () => <ChevronRightIcon size="md" />,
  completed: () => <CircleCheckIcon size="md" tone="success" bold />,
  create: () => <PlusIcon size="md" />,
  offerDraw: () => <CheckCheckIcon size="md" />,
  invite: () => <MenuRowActionMark icon={UserPlusIcon} />,
};

export function EntryOperation(props: {
  operation: keyof typeof entryTasks;
}): JSX.Element {
  return <>{entryTasks[props.operation]()}</>;
}
