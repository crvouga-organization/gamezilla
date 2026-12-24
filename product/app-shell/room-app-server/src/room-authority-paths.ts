export const ROOM_AUTHORITY_HUB_NAME = 'hub';
export const ROOM_AUTHORITY_SET_PATH = '/__room-authority/set';
export const ROOM_AUTHORITY_QUERY_PATH = '/__room-authority/query';

export function isRoomAuthorityPath(pathname: string): boolean {
  return (
    pathname === ROOM_AUTHORITY_SET_PATH ||
    pathname === ROOM_AUTHORITY_QUERY_PATH
  );
}
