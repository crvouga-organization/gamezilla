import { webBrowserPorts } from '@platform/browser-client/web-browser-ports';
import { KvImplWebNamespaced } from '@platform/kv-web-client/impl-kv-web-namespaced';
import {
  changeWhereItLives,
  marked,
  openSoloSpaceList,
  SOLO_SPACES_KEY,
  type SoloEntries,
} from '@product/solo-spaces-client/solo-space-list';

const NAMESPACE = 'app';
const ACCOUNT = 'account';

export const SPACES_KEY = `${NAMESPACE}.${SOLO_SPACES_KEY}`;

type Upload = (title: string | null) => Promise<void>;
type OnServer = () => Promise<void>;

export function startPage() {
  const { deviceArea, page } = webBrowserPorts();
  const kv = new KvImplWebNamespaced(NAMESPACE, deviceArea, page);
  const shown: { entries: SoloEntries } = { entries: new Map() };
  const list = openSoloSpaceList({
    kv,
    isMine: ({ accountId }) => accountId === ACCOUNT,
    hear: (entries) => {
      shown.entries = entries;
    },
  });
  void list.read().catch(() => undefined);
  const changing =
    (here: (spaceId: string) => Promise<void>) =>
    (spaceId: string, upload: Upload, onServer: OnServer): Promise<void> =>
      changeWhereItLives(spaceId, {
        whileKept: list.whileKept,
        here: () => here(spaceId),
        finishSharing: () => list.share(spaceId, upload),
        onServer,
      });
  return {
    start: (spaceId: string) =>
      list.save(spaceId, () => ({ accountId: ACCOUNT, title: null })),
    rename: (title: string) =>
      changing((spaceId) => list.save(spaceId, marked({ title }))),
    stop: changing((spaceId) => list.save(spaceId, marked({ stopped: true }))),
    share: list.share,
    shown: () => shown.entries,
  };
}

export type SoloPage = ReturnType<typeof startPage>;
