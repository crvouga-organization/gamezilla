import { Avatar } from '@platform/ui-client/avatar';
import { ExampleRoot } from '@platform/ui-client/fixtures/example-root';
import { ExampleSection } from '@platform/ui-client/fixtures/example-section';
import { ResumeGame } from '@product/game-ui-client/return-to-game';
import type { JSX } from '@solidjs/web';

export default function ResumeGameExample(): JSX.Element {
  return (
    <ExampleRoot>
      <ExampleSection title="Docked: an unfinished game">
        <ResumeGame
          scope="application"
          required={false}
          kind="custom"
          onReturn={() => undefined}
        />
      </ExampleSection>
      <ExampleSection title="Docked: a long name wraps, the command stays">
        <ResumeGame
          scope="application"
          required={false}
          kind="matched"
          rival={{
            name: 'Alexandria-Montgomery',
            duel: true,
            game: 'Word Tiles',
            profile: <Avatar size="lg" initials="AM" />,
            myTurn: true,
            clock: {
              pace: 'daily',
              figures: 'Score 0 – 10',
              lastMove: 'AERIE h8 10',
            },
          }}
          onReturn={() => undefined}
        />
      </ExampleSection>
      <ExampleSection title="Inline: in place of seeking an opponent">
        <ResumeGame
          scope="matchmaking"
          required
          kind="custom"
          onReturn={() => undefined}
        />
      </ExampleSection>
    </ExampleRoot>
  );
}
