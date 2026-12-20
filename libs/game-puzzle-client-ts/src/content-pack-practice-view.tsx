import type { PackIndex } from '@libs/game-puzzle-shared-ts/pack-progress';
import { useContentText } from '@libs/moderation-client-ts/use-content-text';
import { useContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { useContentLibraryState } from '@libs/puzzle-draft-client-ts/library-context';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Publication } from '@pkgs/ui-records-client-ts/library';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Heading, Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section, Task } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { packPractice } from './content-pack-practice';
import type { PuzzlePacksHomeScreenViewProps } from './puzzle-packs-home-screen-view';
import type { ContentPlay } from './use-content-play';

type PracticeProps = Pick<PuzzlePacksHomeScreenViewProps, 'renderPreview'> & {
  readonly player: ContentPlay & { packIndex: () => PackIndex };
  readonly day: number | null;
  readonly dailyId: string | undefined;
};

function PracticeReason(props: {
  pick: NonNullable<ReturnType<typeof packPractice>>['next'];
}) {
  const { t } = useLingui();
  const reason = () => {
    const { resume, stars, daysSince } = props.pick;
    if (resume) return t`Replay in progress · Best score ${stars} of 3 stars`;
    if (stars === 3)
      return t`Last played ${daysSince} days ago. Can you earn three stars again?`;
    return t`Your best is ${stars} of 3 stars. Try for three!`;
  };
  return <Phrase purpose="description">{reason()}</Phrase>;
}

function usePackPractice(props: PracticeProps) {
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

export function ContentPackPractice(props: PracticeProps): JSX.Element {
  const { t } = useLingui();
  const text = useContentText();
  const practice = usePackPractice(props);
  return (
    <Show when={practice()}>
      {(review) => (
        <Task dataSet={{ testid: 'content-pack-practice' }}>
          <Section purpose="item">
            <Publication
              kind="puzzle"
              purpose="edition"
              preview={review().next.puzzle.definition}
              renderPreview={props.renderPreview}
            />
            <Section purpose="overview">
              <Heading purpose="topic">
                <Trans>Practice for you</Trans>
              </Heading>
              <Phrase purpose="record">
                {text.title(review().next.puzzle)} ·{' '}
                {text.title(review().next.pack)}
              </Phrase>
              <PracticeReason pick={review().next} />
              <Phrase purpose="metadata">
                {t`${review().earned} of ${review().total} stars on scored puzzles`}
              </Phrase>
            </Section>
          </Section>
          <Action
            scope="step"
            purpose="alternative"
            task="play"
            disabled={props.player.starting() !== null}
            label={
              review().next.resume ? t`Continue practice` : t`Practice now`
            }
            run={() =>
              props.player.play(review().next.puzzle.id, review().next.pack.id)
            }
            dataSet={{ testid: 'content-practice-play' }}
          />
        </Task>
      )}
    </Show>
  );
}
