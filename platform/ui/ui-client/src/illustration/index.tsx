import { componentDataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import barChartImage from '../../assets/illustrations/bar-chart.webp?inline';
import bellImage from '../../assets/illustrations/bell.webp?inline';
import booksImage from '../../assets/illustrations/books.webp?inline';
import calendarImage from '../../assets/illustrations/calendar.webp?inline';
import clockImage from '../../assets/illustrations/clock.webp?inline';
import controllerImage from '../../assets/illustrations/controller.webp?inline';
import fileBoxImage from '../../assets/illustrations/file-box.webp?inline';
import fireImage from '../../assets/illustrations/fire.webp?inline';
import gearImage from '../../assets/illustrations/gear.webp?inline';
import giftImage from '../../assets/illustrations/gift.webp?inline';
import handshakeImage from '../../assets/illustrations/handshake.webp?inline';
import magnifierImage from '../../assets/illustrations/magnifier.webp?inline';
import medalImage from '../../assets/illustrations/medal.webp?inline';
import openBookImage from '../../assets/illustrations/open-book.webp?inline';
import paletteImage from '../../assets/illustrations/palette.webp?inline';
import phoneImage from '../../assets/illustrations/phone.webp?inline';
import profileCardImage from '../../assets/illustrations/profile-card.webp?inline';
import puzzlePieceImage from '../../assets/illustrations/puzzle-piece.webp?inline';
import robotImage from '../../assets/illustrations/robot.webp?inline';
import stopwatchImage from '../../assets/illustrations/stopwatch.webp?inline';
import swordsImage from '../../assets/illustrations/swords.webp?inline';
import trophyImage from '../../assets/illustrations/trophy.webp?inline';
import wastebasketImage from '../../assets/illustrations/wastebasket.webp?inline';
import { type IconProps, iconEdge } from '../create-icon/index';

function illustration(src: string) {
  return function Illustration(
    props: Pick<IconProps, 'size' | 'dataSet'>
  ): JSX.Element {
    return (
      <img
        {...componentDataAttrs('Illustration', props.dataSet)}
        src={src}
        decoding="sync"
        data-icon-family="artwork"
        alt=""
        aria-hidden="true"
        width={iconEdge(props.size ?? 'xl')}
        height={iconEdge(props.size ?? 'xl')}
        class="shrink-0"
      />
    );
  };
}

export const VictoryArt = /* @__PURE__ */ illustration(trophyImage);
const Handshake = /* @__PURE__ */ illustration(handshakeImage);

/** The decorative Handshake illustration for friends and human opponents. */
export function FriendsArt(
  props: Pick<IconProps, 'size' | 'dataSet'>
): JSX.Element {
  return <Handshake {...props} />;
}
export const AutomationArt = /* @__PURE__ */ illustration(robotImage);
export const TournamentsArt = /* @__PURE__ */ illustration(medalImage);
export const GamesArt = /* @__PURE__ */ illustration(controllerImage);
export const SearchArt = /* @__PURE__ */ illustration(magnifierImage);
export const HistoryArt = /* @__PURE__ */ illustration(clockImage);
export const BooksArt = /* @__PURE__ */ illustration(booksImage);
export const StatsArt = /* @__PURE__ */ illustration(barChartImage);
export const PuzzleArt = /* @__PURE__ */ illustration(puzzlePieceImage);
export const CalendarArt = /* @__PURE__ */ illustration(calendarImage);
export const FireArt = /* @__PURE__ */ illustration(fireImage);
export const DeviceArt = /* @__PURE__ */ illustration(phoneImage);
export const ThemeArt = /* @__PURE__ */ illustration(paletteImage);
export const RewardsArt = /* @__PURE__ */ illustration(giftImage);
export const MatchmakingArt = /* @__PURE__ */ illustration(swordsImage);
export const RulesArt = /* @__PURE__ */ illustration(openBookImage);
export const ProfileArt = /* @__PURE__ */ illustration(profileCardImage);
export const SettingsArt = /* @__PURE__ */ illustration(gearImage);
export const NotificationsArt = /* @__PURE__ */ illustration(bellImage);
export const ArchiveArt = /* @__PURE__ */ illustration(fileBoxImage);

export const RemoveArt = /* @__PURE__ */ illustration(wastebasketImage);

export const TimeControlArt = /* @__PURE__ */ illustration(stopwatchImage);
