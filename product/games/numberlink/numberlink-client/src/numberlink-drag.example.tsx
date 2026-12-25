import { setupI18n } from '@lingui/core';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { DENSE_NUMBERLINK } from './numberlink-extremes.example';
import { NumberlinkPlayer } from './numberlink-player';

const definition = JSON.stringify(DENSE_NUMBERLINK);
const state = JSON.stringify({
  paths: Array.from({ length: 19 }, (_, index) => ({
    pairId: `row-${index + 1}`,
    cells: Array.from({ length: index === 18 ? 19 : 20 }, (_, x) => ({
      x,
      y: index + 1,
    })),
  })),
});

export function DenseDragExample() {
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  return (
    <I18nProvider i18n={i18n}>
      <NumberlinkPlayer
        definition={definition}
        state={state}
        disabled={false}
        onAction={() => undefined}
      />
    </I18nProvider>
  );
}
