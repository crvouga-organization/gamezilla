import {
  type ConnectFour,
  decodeConnectFour,
} from '@libs/connect-four-shared-ts/connect-four';
import { t } from '@lingui/core/macro';

const verticalFour = '0101010';
const verticalFive = '010101010';

function position(tag: string, moves: string) {
  const start =
    tag === 'c71'
      ? 'c4:1:' + moves
      : 'c4:2:' + tag + ':' + moves.split('').join(',');
  return { tag, start };
}

function exercise(
  { tag, start }: ReturnType<typeof position>,
  prompt: () => string,
  success: () => string
) {
  let cached: ConnectFour | undefined;
  const game = () => (cached ??= decodeConnectFour(start));
  return {
    start,
    id: 'defense-' + tag,
    title: () => {
      const { config, columns, rows } = game();
      const mode = config.mode === 'classic' ? t`Classic` : t`Pop Out`;
      return t`${mode} · ${columns}×${rows}`;
    },
    objective: () => {
      const {
        config,
        round,
        scores: [red, yellow],
      } = game();
      if (config.targetWins === 1) return t`Single game`;
      const format =
        config.targetWins === 2 ? t`Best of three` : t`Best of five`;
      return t`${format} · Round ${round} · Red ${red}–${yellow} Yellow`;
    },
    challenge: () =>
      game().config.board === '9x7-5'
        ? t`Red to play. Stop Yellow from connecting five on the next turn.`
        : t`Red to play. Stop Yellow from connecting four on the next turn.`,
    prompt,
    success,
  };
}

export const extraDefenses = [
  exercise(
    position('c81', '55760604327177'),
    () =>
      t`Trace the diagonal from column 5 to the right edge. Drop in column 7 to fill the missing step.`,
    () =>
      t`You broke the diagonal on row three, one step down from Yellow’s disc in column 8.`
  ),
  exercise(
    position('p93', verticalFive.repeat(4) + '16607484188647885745'),
    () =>
      t`A drop in column 8 stops the diagonal alone. Choose Pop bottom in column 6 or 9 to break both lines.`,
    () =>
      t`You stopped the diagonal drop in column 8 and the winning pop in column 7.`
  ),
  exercise(
    position('c72', verticalFour.repeat(2) + '26224202'),
    () => t`Count from the top of column 3. Drop into the last open space.`,
    () => t`You capped the yellow stack at three and filled the column.`
  ),
  exercise(
    position('p91', '456685032413278177'),
    () =>
      t`Yellow could pop column 8 to bring a fifth disc down to row two. Choose Pop bottom in column 5 or 7.`,
    () =>
      t`You pulled a yellow disc off row two before Yellow could complete the line.`
  ),
  exercise(
    position('c83', verticalFour.repeat(4) + '10540766454215'),
    () =>
      t`Follow the yellow diagonal up from the bottom right. Drop in column 5.`,
    () =>
      t`Your disc on row four blocked the diagonal running down to column 8.`
  ),
  exercise(
    position('p71', '36144505650312'),
    () =>
      t`Drop on the yellow stack in column 6. Popping column 4 would connect Yellow’s bottom row.`,
    () =>
      t`You blocked the vertical four without shifting a yellow disc into the bottom line.`
  ),
  exercise(
    position('c92', verticalFive.repeat(2) + '0011324274'),
    () => t`Scan the first five spaces of row two. Drop in column 4.`,
    () =>
      t`You filled the gap between three yellow discs and the one in column 5.`
  ),
  exercise(
    position('p83', verticalFour.repeat(2) + '0237347346733755'),
    () =>
      t`Block the diagonal with a drop in column 5 or choose Pop bottom in column 4 to lower its high end.`,
    () =>
      t`The diagonal from column 7 to column 4 is broken. Either a drop in 5 or a pop in 4 works.`
  ),
  exercise(
    position('c71', '53652563624633'),
    () =>
      t`Look for the square shared by a diagonal and a horizontal line. Drop in column 5.`,
    () => t`Your disc on row two blocked both lines at their crossing.`
  ),
  exercise(
    position('p92', verticalFive.repeat(2) + '24141236805571066744'),
    () =>
      t`Yellow can drop in column 4 or 9. Choose Pop bottom in column 6 to split row two.`,
    () =>
      t`You lowered the disc in column 6, cutting both possible lines of five.`
  ),
  exercise(
    position('c82', verticalFour + '244557716640517'),
    () => t`Find the gap on row three near the right edge. Drop in column 7.`,
    () =>
      t`You used the red disc on row two to block Yellow’s line from column 5 to 8.`
  ),
  exercise(
    position('p73', verticalFour.repeat(2) + '24036654053623'),
    () =>
      t`Yellow can pop column 4. Choose Pop bottom in column 6 to break the second row.`,
    () =>
      t`You broke the line without bringing another yellow disc down to replace it.`
  ),
  exercise(
    position('c91', '646105055566334614'),
    () =>
      t`Trace four yellow discs down from column 7. Drop in column 3 at the foot of the diagonal.`,
    () => t`You denied Yellow the bottom space needed for a diagonal five.`
  ),
  exercise(
    position('p81', '04411225766716'),
    () =>
      t`Drop in column 4 between the two yellow groups. Leave the red disc in column 8 in place.`,
    () =>
      t`You split a potential line of six without giving Yellow four on the right.`
  ),
  exercise(
    position('c73', verticalFour.repeat(4) + '02601101536640'),
    () =>
      t`Start at the yellow disc on row four of column 1. Drop in column 3 to cut the diagonal.`,
    () =>
      t`You plugged the gap on row two between the yellow discs in columns 2 and 4.`
  ),
  exercise(
    position('p72', verticalFour + '143506410264566'),
    () =>
      t`A single drop cannot stop both threats. Choose Pop bottom in column 5, 6 or 7.`,
    () =>
      t`You disrupted both the horizontal threat in column 4 and the diagonal threat in column 6.`
  ),
  exercise(
    position('c93', verticalFive.repeat(2) + '1711213161'),
    () =>
      t`Yellow’s four stacked discs still need a fifth. Drop in column 2 at the very top.`,
    () =>
      t`You took the seventh and last space in column 2, stopping a vertical five.`
  ),
];
