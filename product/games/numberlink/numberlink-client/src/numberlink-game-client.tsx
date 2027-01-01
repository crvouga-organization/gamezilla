import { deferredComponent } from '@platform/async-client/deferred-component';
import { Trans } from '@platform/lingui-solid-client/macro';
import { defineGameClient } from '@product/game-menu-client/game-client';
import { numberlinkCues } from '@product/numberlink-shared/numberlink-cues';
import { decodeNumberlinkDraft } from '@product/numberlink-shared/numberlink-definition';
import { numberlinkGameShared } from '@product/numberlink-shared/numberlink-game';
import { numberlinkContentFrame } from './numberlink-content-frame';
import { initialNumberlinkDefinition } from './numberlink-editor-actions';
import { numberlinkLesson } from './numberlink-lesson';
import { numberlinkSettings } from './numberlink-preferences';

const NumberlinkEditor = deferredComponent(
  () => import('./numberlink-editor'),
  'NumberlinkEditor'
);
const NumberlinkPlayer = deferredComponent(
  () => import('./numberlink-player'),
  'NumberlinkPlayer'
);
const NumberlinkReview = deferredComponent(
  () => import('./numberlink-player'),
  'NumberlinkReview'
);
const NumberlinkPreview = deferredComponent(
  () => import('./numberlink-player'),
  'NumberlinkPreview'
);

export const numberlinkGameClient = defineGameClient({
  shared: numberlinkGameShared,
  title: 'Numberlink',
  caption: 'Connect matching endpoints',
  subtitle: () => <Trans>Connect each matching pair and fill the board.</Trans>,
  lesson: numberlinkLesson,
  quickActions: ['puzzle-packs'],
  settings: numberlinkSettings,
  loadBoardAssets: () =>
    Promise.all([
      NumberlinkEditor.preload(),
      NumberlinkPlayer.preload(),
      NumberlinkReview.preload(),
      NumberlinkPreview.preload(),
    ]),
  puzzlePacks: {
    cues: numberlinkCues,
    Player: NumberlinkPlayer,
    Support: NumberlinkReview,
    livePathPreview: true,
    Preview: NumberlinkPreview,
    frame: numberlinkContentFrame,
    authoring: {
      Editor: NumberlinkEditor,
      initialDefinition: initialNumberlinkDefinition,
      editable: (definition) => decodeNumberlinkDraft(definition).valid,
      readable: (definition) =>
        numberlinkGameShared.puzzlePacks.rules.validateDefinition(definition)
          .valid,
    },
  },
});
