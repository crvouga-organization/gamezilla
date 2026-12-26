import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { PackIndex } from '@product/game-puzzle-shared/puzzle-pack-progress';
import { useContentText } from '@product/moderation-client/use-content-text';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import { Publication } from '@product/ui-records-client/library';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import { packPractice } from './puzzle-pack-practice';
import type { PuzzlePacksHomeScreenViewProps } from './puzzle-packs-home-screen-view';
import type { ContentPlay } from './use-content-play';

type PracticeSource = {
  readonly player: ContentPlay & { packIndex: () => PackIndex };
  readonly day: number | null;
  readonly dailyId: string | undefined;
};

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
  const data = usePuzzlePacksLibraryState();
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

export function PuzzlePackPracticeRow(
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
