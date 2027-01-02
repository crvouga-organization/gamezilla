import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { createMessageRouter } from '@platform/message-shared/router';
import type { RoomActor, RoomState } from '@platform/room-shared/types';

export type SpaceDeviceControl = {
  readonly clientId: string;
  readonly token: string;
};
export type SpaceDeviceControls = Readonly<Record<string, SpaceDeviceControl>>;
const nonempty = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;
function isControl(value: unknown): value is SpaceDeviceControl {
  return (
    isPlainRecord(value) &&
    nonempty(value['clientId']) &&
    nonempty(value['token'])
  );
}
function parseControls(value: unknown): SpaceDeviceControls {
  if (!isPlainRecord(value)) return {};
  const controls: Record<string, SpaceDeviceControl> = {};
  for (const [memberId, control] of Object.entries(value))
    if (isControl(control)) controls[memberId] = control;
  return controls;
}
export function isSpaceDeviceRoster(
  value: unknown
): value is readonly RoomActor[] {
  return (
    Array.isArray(value) &&
    value.every(
      (actor) =>
        isPlainRecord(actor) &&
        nonempty(actor['id']) &&
        nonempty(actor['clientId'])
    )
  );
}
export function initialSpaceDeviceToken(clientId: string): string {
  return `initial:${clientId}`;
}

const attrs = createAttrNamespace('space', 'device-control');
export const SpaceDeviceControlAttr = {
  initialized: attrs.array('initialized', (value): readonly string[] =>
    Array.isArray(value) ? value.filter(nonempty) : []
  ),
  released: attrs.array('released', (value): readonly string[] =>
    Array.isArray(value) ? value.filter(nonempty) : []
  ),
  controls: attrs.json('controls', parseControls),
  roster: attrs.array('roster', (value): readonly RoomActor[] =>
    isSpaceDeviceRoster(value) ? value : []
  ),
} as const;

export function spaceDeviceControlFor(
  state: RoomState,
  memberId: string
): SpaceDeviceControl | undefined {
  const controls = state[SpaceDeviceControlAttr.controls.key];
  if (
    !isPlainRecord(controls) ||
    !Object.prototype.propertyIsEnumerable.call(controls, memberId)
  )
    return undefined;
  const control = controls[memberId];
  return isControl(control) ? control : undefined;
}

export const spaceDeviceEvtNs = createMessageNamespace('space-device-evt');
export const SpaceDeviceControlChanged = spaceDeviceEvtNs(
  'control-changed',
  (value): value is { memberId: string; clientId: string; token: string } =>
    isPlainRecord(value) && nonempty(value['memberId']) && isControl(value)
);
export const SpaceDeviceControlReleased = spaceDeviceEvtNs(
  'control-released',
  (value): value is { memberId: string; clientId: string } =>
    isPlainRecord(value) &&
    nonempty(value['memberId']) &&
    nonempty(value['clientId'])
);
export const SpaceDeviceRosterChanged = spaceDeviceEvtNs(
  'roster-changed',
  (value): value is { roster: readonly RoomActor[] } =>
    isPlainRecord(value) && isSpaceDeviceRoster(value['roster'])
);
export const spaceDeviceEventReducer = createMessageRouter<
  RoomState,
  void,
  RoomState
>(spaceDeviceEvtNs)
  .on(SpaceDeviceControlChanged, (state, _ctx, { payload }) => ({
    ...state,
    ...SpaceDeviceControlAttr.initialized([
      ...new Set([
        ...SpaceDeviceControlAttr.initialized.from(state),
        payload.memberId,
      ]),
    ]),
    ...SpaceDeviceControlAttr.released(
      SpaceDeviceControlAttr.released
        .from(state)
        .filter((id) => id !== payload.memberId)
    ),
    ...SpaceDeviceControlAttr.controls({
      ...SpaceDeviceControlAttr.controls.from(state),
      [payload.memberId]: { clientId: payload.clientId, token: payload.token },
    }),
  }))
  .on(SpaceDeviceControlReleased, (state, _ctx, { payload }) => {
    const controls = { ...SpaceDeviceControlAttr.controls.from(state) };
    delete controls[payload.memberId];
    return {
      ...state,
      ...SpaceDeviceControlAttr.initialized([
        ...new Set([
          ...SpaceDeviceControlAttr.initialized.from(state),
          payload.memberId,
        ]),
      ]),
      ...SpaceDeviceControlAttr.released([
        ...new Set([
          ...SpaceDeviceControlAttr.released.from(state),
          payload.memberId,
        ]),
      ]),
      ...SpaceDeviceControlAttr.controls(controls),
    };
  })
  .on(SpaceDeviceRosterChanged, (state, _ctx, { payload }) => ({
    ...state,
    ...SpaceDeviceControlAttr.roster(payload.roster),
  }));
