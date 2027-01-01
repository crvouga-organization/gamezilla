import { componentDataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import barChartImage from '../../assets/illustrations/bar-chart.webp?inline';
import bellImage from '../../assets/illustrations/bell.webp?inline';
import booksImage from '../../assets/illustrations/books.webp?inline';
import calendarImage from '../../assets/illustrations/calendar.webp?inline';
import chainImage from '../../assets/illustrations/chain.webp?inline';
import chatImage from '../../assets/illustrations/chat.webp?inline';
import checkImage from '../../assets/illustrations/check.webp?inline';
import checkerboardImage from '../../assets/illustrations/checkerboard.webp?inline';
import clockImage from '../../assets/illustrations/clock.webp?inline';
import compassImage from '../../assets/illustrations/compass.webp?inline';
import crossImage from '../../assets/illustrations/cross.webp?inline';
import crownImage from '../../assets/illustrations/crown.webp?inline';
import diceImage from '../../assets/illustrations/dice.webp?inline';
import enterImage from '../../assets/illustrations/enter.webp?inline';
import exchangeImage from '../../assets/illustrations/exchange.webp?inline';
import fileBoxImage from '../../assets/illustrations/file-box.webp?inline';
import fireImage from '../../assets/illustrations/fire.webp?inline';
import flagImage from '../../assets/illustrations/flag.webp?inline';
import gaugeImage from '../../assets/illustrations/gauge.webp?inline';
import gearImage from '../../assets/illustrations/gear.webp?inline';
import giftImage from '../../assets/illustrations/gift.webp?inline';
import handshakeImage from '../../assets/illustrations/handshake.webp?inline';
import heartImage from '../../assets/illustrations/heart.webp?inline';
import ideaImage from '../../assets/illustrations/idea.webp?inline';
import infoImage from '../../assets/illustrations/info.webp?inline';
import keyImage from '../../assets/illustrations/key.webp?inline';
import leaveImage from '../../assets/illustrations/leave.webp?inline';
import lockImage from '../../assets/illustrations/lock.webp?inline';
import magnetImage from '../../assets/illustrations/magnet.webp?inline';
import magnifierImage from '../../assets/illustrations/magnifier.webp?inline';
import mascotImage from '../../assets/illustrations/mascot.webp?inline';
import medalImage from '../../assets/illustrations/medal.webp?inline';
import moonImage from '../../assets/illustrations/moon.webp?inline';
import mutedImage from '../../assets/illustrations/muted.webp?inline';
import notebookImage from '../../assets/illustrations/notebook.webp?inline';
import openBookImage from '../../assets/illustrations/open-book.webp?inline';
import pagesImage from '../../assets/illustrations/pages.webp?inline';
import paletteImage from '../../assets/illustrations/palette.webp?inline';
import pauseImage from '../../assets/illustrations/pause.webp?inline';
import pawnsImage from '../../assets/illustrations/pawns.webp?inline';
import paymentImage from '../../assets/illustrations/payment.webp?inline';
import pencilImage from '../../assets/illustrations/pencil.webp?inline';
import phoneImage from '../../assets/illustrations/phone.webp?inline';
import powerImage from '../../assets/illustrations/power.webp?inline';
import profileCardImage from '../../assets/illustrations/profile-card.webp?inline';
import puzzlePieceImage from '../../assets/illustrations/puzzle-piece.webp?inline';
import refreshImage from '../../assets/illustrations/refresh.webp?inline';
import robotImage from '../../assets/illustrations/robot.webp?inline';
import scrollImage from '../../assets/illustrations/scroll.webp?inline';
import sendImage from '../../assets/illustrations/send.webp?inline';
import slidersImage from '../../assets/illustrations/sliders.webp?inline';
import soundImage from '../../assets/illustrations/sound.webp?inline';
import starImage from '../../assets/illustrations/star.webp?inline';
import stopwatchImage from '../../assets/illustrations/stopwatch.webp?inline';
import sunImage from '../../assets/illustrations/sun.webp?inline';
import swordsImage from '../../assets/illustrations/swords.webp?inline';
import targetImage from '../../assets/illustrations/target.webp?inline';
import trophyImage from '../../assets/illustrations/trophy.webp?inline';
import undoImage from '../../assets/illustrations/undo.webp?inline';
import wastebasketImage from '../../assets/illustrations/wastebasket.webp?inline';
import wifiImage from '../../assets/illustrations/wifi.webp?inline';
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
export const GamesArt = /* @__PURE__ */ illustration(mascotImage);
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

export const ChainArt = /* @__PURE__ */ illustration(chainImage);
export const ChatArt = /* @__PURE__ */ illustration(chatImage);
export const CheckArt = /* @__PURE__ */ illustration(checkImage);
export const CheckerboardArt = /* @__PURE__ */ illustration(checkerboardImage);
export const CompassArt = /* @__PURE__ */ illustration(compassImage);
export const CrossArt = /* @__PURE__ */ illustration(crossImage);
export const CrownArt = /* @__PURE__ */ illustration(crownImage);
export const DiceArt = /* @__PURE__ */ illustration(diceImage);
export const EnterArt = /* @__PURE__ */ illustration(enterImage);
export const ExchangeArt = /* @__PURE__ */ illustration(exchangeImage);
export const FlagArt = /* @__PURE__ */ illustration(flagImage);
export const GaugeArt = /* @__PURE__ */ illustration(gaugeImage);
export const HeartArt = /* @__PURE__ */ illustration(heartImage);
export const IdeaArt = /* @__PURE__ */ illustration(ideaImage);
export const InfoArt = /* @__PURE__ */ illustration(infoImage);
export const KeyArt = /* @__PURE__ */ illustration(keyImage);
export const LeaveArt = /* @__PURE__ */ illustration(leaveImage);
export const LockArt = /* @__PURE__ */ illustration(lockImage);
export const MagnetArt = /* @__PURE__ */ illustration(magnetImage);
export const MoonArt = /* @__PURE__ */ illustration(moonImage);
export const MutedArt = /* @__PURE__ */ illustration(mutedImage);
export const NotebookArt = /* @__PURE__ */ illustration(notebookImage);
export const PagesArt = /* @__PURE__ */ illustration(pagesImage);
export const PauseArt = /* @__PURE__ */ illustration(pauseImage);
export const PawnsArt = /* @__PURE__ */ illustration(pawnsImage);
export const PaymentArt = /* @__PURE__ */ illustration(paymentImage);
export const PencilArt = /* @__PURE__ */ illustration(pencilImage);
export const PowerArt = /* @__PURE__ */ illustration(powerImage);
export const RefreshArt = /* @__PURE__ */ illustration(refreshImage);
export const ScrollArt = /* @__PURE__ */ illustration(scrollImage);
export const SendArt = /* @__PURE__ */ illustration(sendImage);
export const SlidersArt = /* @__PURE__ */ illustration(slidersImage);
export const SoundArt = /* @__PURE__ */ illustration(soundImage);
export const StarArt = /* @__PURE__ */ illustration(starImage);
export const SunArt = /* @__PURE__ */ illustration(sunImage);
export const TargetArt = /* @__PURE__ */ illustration(targetImage);
export const UndoArt = /* @__PURE__ */ illustration(undoImage);
export const WifiArt = /* @__PURE__ */ illustration(wifiImage);
