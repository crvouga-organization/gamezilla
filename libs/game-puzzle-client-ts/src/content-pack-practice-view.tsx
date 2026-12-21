import type { PackIndex } from '@libs/game-puzzle-shared-ts/pack-progress';
import { useContentText } from '@libs/moderation-client-ts/use-content-text';
import { useContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { useContentLibraryState } from '@libs/puzzle-draft-client-ts/library-context';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Publication } from '@pkgs/ui-records-client-ts/library';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { packPractice } from './content-pack-practice';
import type { PuzzlePacksHomeScreenViewProps } from './puzzle-packs-home-screen-view';
import type { ContentPlay } from './use-content-play';

type PracticeSource = {
  readonly player: ContentPlay & { packIndex: () => PackIndex };
  readonly day: number | null;
  readonly dailyId: string | undefined;
};

type PracticeProps = Pick<PuzzlePacksHomeScreenViewProps, 'renderPreview'> &
  PracticeSource;

export type PackPracticeReview = NonNullable<ReturnType<typeof packPractice>>;

function usePracticeReason() {
  const { t } = useLingui();
  return (pick: PackPracticeReview['next']) => {
    const { resume, stars, daysSince } = pick;
    if (resume) return t`Replay in progress · Best score ${stars} of 3 stars`;
    if (stars === 3)
      return t`Last played ${daysSince} days ago. Can you earn three stars again?`;
    return t`Your best is ${stars} of 3 stars. Try for three!`;
  };
}

export function usePackPractice(props: PracticeSource) {
  const game = useContentGame();
  const data = useContentLibraryState();
  return createMemo(() =>
    props.day === null
      ? null
      : packPractice({
          day: props.day,
          index: props.player.packIndex(),
          dailyId: props.dailyId,
          gameId: game.id,
          game: game.content,
          content: data.content(),
        })
  );
}

export function ContentPackPracticeRow(
  props: Pick<PuzzlePacksHomeScreenViewProps, 'renderPreview'> & {
    readonly player: ContentPlay;
    readonly review: PackPracticeReview;
  }
): JSX.Element {
  const { t } = useLingui();
  const text = useContentText();
  const reason = usePracticeReason();
  return (
    <Section purpose="preview" dataSet={{ testid: 'content-pack-practice' }}>
      <Section purpose="setting">
        <Section purpose="record">
          <Publication
            kind="puzzle"
            purpose="candidate"
            preview={props.review.next.puzzle.definition}
            renderPreview={props.renderPreview}
          />
          <Section purpose="details">
            <Section purpose="heading">
              <Phrase purpose="listing">
                <Trans>Practice for you</Trans>
              </Phrase>
              <Phrase purpose="metadata">
                {text.title(props.review.next.puzzle)} ·{' '}
                {text.title(props.review.next.pack)}
              </Phrase>
            </Section>
            <Phrase purpose="metadata">
              {reason(props.review.next)} ·{' '}
              {t`${props.review.earned} of ${props.review.total} stars on scored puzzles`}
            </Phrase>
          </Section>
        </Section>
        <Action
          scope="item"
          purpose="alternative"
          task="play"
          disabled={props.player.starting() !== null}
          label={
            props.review.next.resume ? t`Continue practice` : t`Practice now`
          }
          run={() =>
            props.player.play(
              props.review.next.puzzle.id,
              props.review.next.pack.id
            )
          }
          dataSet={{ testid: 'content-practice-play' }}
        />
      </Section>
    </Section>
  );
}

export function ContentPackPractice(props: PracticeProps): JSX.Element {
  const practice = usePackPractice(props);
  return (
    <Show when={practice()}>
      {(review) => (
        <ContentPackPracticeRow
          review={review()}
          player={props.player}
          renderPreview={props.renderPreview}
        />
      )}
    </Show>
  );
}
