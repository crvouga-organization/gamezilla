import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { OutlineHeading } from '@pkgs/ui-root-client-ts/heading';
import { SegmentedControl } from '@pkgs/ui-root-client-ts/segmented-control';
import { useUiCue } from '@pkgs/ui-root-client-ts/theme-context';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import { createMemo, For } from 'solid-js';
import { GamePicture, type PictureMeanwhile } from '../game-picture';
import styles from './play-shelf.module.css';

export type PlayShelfWay = 'computer' | 'person' | 'puzzle';

export type PlayShelfGame = {
  readonly key: string;
  readonly name: string;
  readonly starts: PlayShelfWay | null;
  readonly testId?: string | undefined;
};

export type PlayShelfProps = {
  /** Every game, in the order given. No choice of way moves or removes one. */
  readonly games: readonly PlayShelfGame[];
  readonly way: PlayShelfWay;
  readonly onWay: (way: PlayShelfWay) => void;
  readonly wayTestId?: ((way: PlayShelfWay) => string) | undefined;
  readonly onPlay: (key: string) => void;
  /** Start downloading before the press commits. */
  readonly onPrepare?: (() => void) | undefined;
  /** The game pressed and on its way open (its `key`), marked busy. */
  readonly opening?: string | undefined;
  /** What fills a game's square until its own picture has downloaded. */
  readonly meanwhile?: PictureMeanwhile | undefined;
};

type Way = {
  readonly key: PlayShelfWay;
  readonly label: string;
  readonly testid: string | undefined;
};

function useWays(
  testId: () => PlayShelfProps['wayTestId']
): () => readonly Way[] {
  const { t } = useLingui();
  return createMemo(() => [
    {
      key: 'computer' as const,
      label: t`Computer`,
      testid: testId()?.('computer'),
    },
    { key: 'person' as const, label: t`People`, testid: testId()?.('person') },
    { key: 'puzzle' as const, label: t`Puzzles`, testid: testId()?.('puzzle') },
  ]);
}

function usePressName(): (game: PlayShelfGame) => string {
  const { t } = useLingui();
  return (game) => {
    switch (game.starts) {
      case 'computer':
        return t`Play ${game.name} against the computer`;
      case 'person':
        return t`Find someone to play ${game.name} with`;
      case 'puzzle':
        return t`Solve a ${game.name} puzzle`;
      default:
        return game.name;
    }
  };
}

function TileName(props: { readonly name: string }): JSX.Element {
  const words = createMemo(() => props.name.split(' '));
  return (
    <span class={`text textCaption ${styles['name']}`}>
      <For each={words()}>
        {(word, at) => (
          <>
            {at() === 0 ? '' : ' '}
            <span>{word}</span>
          </>
        )}
      </For>
    </span>
  );
}

function PlayShelfTile(props: {
  readonly game: PlayShelfGame;
  readonly opening: boolean;
  readonly meanwhile?: PictureMeanwhile | undefined;
  readonly onPrepare?: (() => void) | undefined;
  readonly onPlay: (key: string) => void;
}): JSX.Element {
  const cue = useUiCue();
  const pressName = usePressName();
  const offered = (): boolean => props.game.starts !== null;
  const prepare = (): void => {
    if (offered()) props.onPrepare?.();
  };
  return (
    <SdkButton
      type="button"
      class={styles['tile']}
      data-game={props.game.key}
      data-testid={props.game.testId}
      aria-label={pressName(props.game)}
      aria-disabled={offered() ? undefined : 'true'}
      aria-busy={props.opening ? 'true' : undefined}
      onPointerDown={prepare}
      onFocus={prepare}
      onClick={() => {
        if (!offered()) return;
        cue('press');
        props.onPlay(props.game.key);
      }}
    >
      <span class={styles['art']}>
        <GamePicture
          game={props.game.key}
          size="cover"
          meanwhile={props.meanwhile}
        />
      </span>
      <TileName name={props.game.name} />
    </SdkButton>
  );
}

/**
 * `PlayShelf` -- every game as its own small board, one press from playing.
 *
 * - One row of choice above the boards says who the game is against. A game
 *   that does not offer that way stays where it is, dimmed, so the boards
 *   never trade places under a finger.
 * - The shelf is as tall with any choice, and while a game opens, as it was
 *   when it was first drawn: names always hold two lines, and break between
 *   words, never inside one.
 * - It says once, quietly, that ads never interrupt a game.
 */
export function PlayShelf(props: PlayShelfProps): JSX.Element {
  const { t } = useLingui();
  const ways = useWays(() => props.wayTestId);
  return (
    <section
      class={styles['shelf']}
      aria-label={t`Play`}
      {...dataAttrs({ component: 'PlayShelf' })}
    >
      <div class={styles['head']}>
        <OutlineHeading class="text textHeading">{t`Play`}</OutlineHeading>
        <div class={styles['ways']}>
          <SegmentedControl<PlayShelfWay>
            aria-label={t`Who to play`}
            segments={ways()}
            selected={props.way}
            onSelect={props.onWay}
          />
        </div>
      </div>
      <div class={styles['games']}>
        <For each={props.games} keyed={(game) => game.key}>
          {(game) => (
            <PlayShelfTile
              game={game()}
              opening={props.opening === game().key}
              meanwhile={props.meanwhile}
              onPrepare={props.onPrepare}
              onPlay={props.onPlay}
            />
          )}
        </For>
      </div>
      <p class={`text textCaption ${styles['promise']}`}>
        {t`Ads never interrupt a game.`}
      </p>
    </section>
  );
}
