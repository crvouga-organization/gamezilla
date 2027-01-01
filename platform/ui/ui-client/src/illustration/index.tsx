import { componentDataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import barChartImage from '../../assets/illustrations/bar-chart.webp?inline';
import bellImage from '../../assets/illustrations/bell.webp?inline';
import boltImage from '../../assets/illustrations/bolt.webp?no-inline';
import booksImage from '../../assets/illustrations/books.webp?inline';
import calendarImage from '../../assets/illustrations/calendar.webp?inline';
import chainImage from '../../assets/illustrations/chain.webp?no-inline';
import chatImage from '../../assets/illustrations/chat.webp?no-inline';
import checkImage from '../../assets/illustrations/check.webp?no-inline';
import checkerboardImage from '../../assets/illustrations/checkerboard.webp?no-inline';
import clockImage from '../../assets/illustrations/clock.webp?inline';
import compassImage from '../../assets/illustrations/compass.webp?no-inline';
import crossImage from '../../assets/illustrations/cross.webp?no-inline';
import crownImage from '../../assets/illustrations/crown.webp?no-inline';
import diceImage from '../../assets/illustrations/dice.webp?no-inline';
import downloadImage from '../../assets/illustrations/download.webp?no-inline';
import enterImage from '../../assets/illustrations/enter.webp?no-inline';
import exchangeImage from '../../assets/illustrations/exchange.webp?no-inline';
import fileBoxImage from '../../assets/illustrations/file-box.webp?inline';
import fireImage from '../../assets/illustrations/fire.webp?inline';
import flagImage from '../../assets/illustrations/flag.webp?no-inline';
import gaugeImage from '../../assets/illustrations/gauge.webp?no-inline';
import gearImage from '../../assets/illustrations/gear.webp?inline';
import giftImage from '../../assets/illustrations/gift.webp?inline';
import handImage from '../../assets/illustrations/hand.webp?no-inline';
import handshakeImage from '../../assets/illustrations/handshake.webp?inline';
import hapticsImage from '../../assets/illustrations/haptics.webp?no-inline';
import headphonesImage from '../../assets/illustrations/headphones.webp?no-inline';
import heartImage from '../../assets/illustrations/heart.webp?no-inline';
import homeImage from '../../assets/illustrations/home.webp?no-inline';
import hourglassImage from '../../assets/illustrations/hourglass.webp?no-inline';
import ideaImage from '../../assets/illustrations/idea.webp?no-inline';
import infoImage from '../../assets/illustrations/info.webp?no-inline';
import keyImage from '../../assets/illustrations/key.webp?no-inline';
import leaveImage from '../../assets/illustrations/leave.webp?no-inline';
import lockImage from '../../assets/illustrations/lock.webp?no-inline';
import magnetImage from '../../assets/illustrations/magnet.webp?no-inline';
import magnifierImage from '../../assets/illustrations/magnifier.webp?inline';
import mascotImage from '../../assets/illustrations/mascot.webp?inline';
import medalImage from '../../assets/illustrations/medal.webp?inline';
import micOffImage from '../../assets/illustrations/mic-off.webp?no-inline';
import microphoneImage from '../../assets/illustrations/microphone.webp?no-inline';
import mixerImage from '../../assets/illustrations/mixer.webp?no-inline';
import monitorImage from '../../assets/illustrations/monitor.webp?no-inline';
import moonImage from '../../assets/illustrations/moon.webp?no-inline';
import musicImage from '../../assets/illustrations/music.webp?no-inline';
import mutedImage from '../../assets/illustrations/muted.webp?no-inline';
import notebookImage from '../../assets/illustrations/notebook.webp?no-inline';
import offlineImage from '../../assets/illustrations/offline.webp?no-inline';
import openBookImage from '../../assets/illustrations/open-book.webp?inline';
import paddleImage from '../../assets/illustrations/paddle.webp?no-inline';
import pagesImage from '../../assets/illustrations/pages.webp?no-inline';
import paletteImage from '../../assets/illustrations/palette.webp?inline';
import pauseImage from '../../assets/illustrations/pause.webp?no-inline';
import pawnsImage from '../../assets/illustrations/pawns.webp?no-inline';
import paymentImage from '../../assets/illustrations/payment.webp?no-inline';
import pencilImage from '../../assets/illustrations/pencil.webp?no-inline';
import phoneImage from '../../assets/illustrations/phone.webp?inline';
import pointerImage from '../../assets/illustrations/pointer.webp?no-inline';
import powerImage from '../../assets/illustrations/power.webp?no-inline';
import profileCardImage from '../../assets/illustrations/profile-card.webp?inline';
import puzzlePieceImage from '../../assets/illustrations/puzzle-piece.webp?inline';
import refreshImage from '../../assets/illustrations/refresh.webp?no-inline';
import robotImage from '../../assets/illustrations/robot.webp?inline';
import scrollImage from '../../assets/illustrations/scroll.webp?no-inline';
import sendImage from '../../assets/illustrations/send.webp?no-inline';
import slidersImage from '../../assets/illustrations/sliders.webp?no-inline';
import soundImage from '../../assets/illustrations/sound.webp?no-inline';
import starImage from '../../assets/illustrations/star.webp?no-inline';
import stopwatchImage from '../../assets/illustrations/stopwatch.webp?inline';
import sunImage from '../../assets/illustrations/sun.webp?no-inline';
import swordsImage from '../../assets/illustrations/swords.webp?inline';
import tableImage from '../../assets/illustrations/table.webp?no-inline';
import targetImage from '../../assets/illustrations/target.webp?no-inline';
import trophyImage from '../../assets/illustrations/trophy.webp?inline';
import undoImage from '../../assets/illustrations/undo.webp?no-inline';
import wastebasketImage from '../../assets/illustrations/wastebasket.webp?inline';
import wifiImage from '../../assets/illustrations/wifi.webp?no-inline';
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

export const BoltArt = /* @__PURE__ */ illustration(boltImage);
export const DownloadArt = /* @__PURE__ */ illustration(downloadImage);
export const HandArt = /* @__PURE__ */ illustration(handImage);
export const HapticsArt = /* @__PURE__ */ illustration(hapticsImage);
export const HeadphonesArt = /* @__PURE__ */ illustration(headphonesImage);
export const HomeArt = /* @__PURE__ */ illustration(homeImage);
export const HourglassArt = /* @__PURE__ */ illustration(hourglassImage);
export const MicOffArt = /* @__PURE__ */ illustration(micOffImage);
export const MicrophoneArt = /* @__PURE__ */ illustration(microphoneImage);
export const MixerArt = /* @__PURE__ */ illustration(mixerImage);
export const MonitorArt = /* @__PURE__ */ illustration(monitorImage);
export const MusicArt = /* @__PURE__ */ illustration(musicImage);
export const OfflineArt = /* @__PURE__ */ illustration(offlineImage);
export const PaddleArt = /* @__PURE__ */ illustration(paddleImage);
export const PointerArt = /* @__PURE__ */ illustration(pointerImage);
export const TableArt = /* @__PURE__ */ illustration(tableImage);
