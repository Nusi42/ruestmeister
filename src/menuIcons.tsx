// ONE VERB, ONE ICON. Every verb a menu offers has its
// icon here and nowhere else, so the same entry looks the same in every menu,
// and no two entries share an icon. `check:ui` holds both: it fails a menu row
// that draws an icon of its own, and an icon listed twice below. Entries that
// mean the same are one verb (Move up and Move earlier, Duplicate and Clone); a
// pair such as Lock and Unlock is two. A row that IS a thing or a value (a
// champion, a team's colour, a tick) draws that instead.

import type { ComponentType } from "react";
import type { SvgIconProps } from "@mui/material/SvgIcon";
import AccountTreeOutlined from "@mui/icons-material/AccountTreeOutlined";
import AccountTreeRounded from "@mui/icons-material/AccountTreeRounded";
import ChecklistRounded from "@mui/icons-material/ChecklistRounded";
import PinRounded from "@mui/icons-material/PinRounded";
import MovieRounded from "@mui/icons-material/MovieRounded";
import AddModeratorOutlined from "@mui/icons-material/AddModeratorOutlined";
import AddRounded from "@mui/icons-material/AddRounded";
import AdjustRounded from "@mui/icons-material/AdjustRounded";
import AltRouteRounded from "@mui/icons-material/AltRouteRounded";
import AppsRounded from "@mui/icons-material/AppsRounded";
import ArrowDownwardRounded from "@mui/icons-material/ArrowDownwardRounded";
import ArrowLeftRounded from "@mui/icons-material/ArrowLeftRounded";
import ArrowRightRounded from "@mui/icons-material/ArrowRightRounded";
import ArrowUpwardRounded from "@mui/icons-material/ArrowUpwardRounded";
import AutoAwesomeOutlined from "@mui/icons-material/AutoAwesomeOutlined";
import AutoDeleteOutlined from "@mui/icons-material/AutoDeleteOutlined";
import BlockRounded from "@mui/icons-material/BlockRounded";
import BookmarkAddRounded from "@mui/icons-material/BookmarkAddRounded";
import BookmarkRounded from "@mui/icons-material/BookmarkRounded";
import CachedRounded from "@mui/icons-material/CachedRounded";
import CallSplitRounded from "@mui/icons-material/CallSplitRounded";
import CheckCircleOutlineRounded from "@mui/icons-material/CheckCircleOutlineRounded";
import CheckroomRounded from "@mui/icons-material/CheckroomRounded";
import ChevronLeftRounded from "@mui/icons-material/ChevronLeftRounded";
import CleaningServicesRounded from "@mui/icons-material/CleaningServicesRounded";
import ClearAllRounded from "@mui/icons-material/ClearAllRounded";
import CompareArrowsRounded from "@mui/icons-material/CompareArrowsRounded";
import FormatListNumberedRounded from "@mui/icons-material/FormatListNumberedRounded";
import ContentCopyRounded from "@mui/icons-material/ContentCopyRounded";
import ContentCutRounded from "@mui/icons-material/ContentCutRounded";
import ContentPasteRounded from "@mui/icons-material/ContentPasteRounded";
import ContrastRounded from "@mui/icons-material/ContrastRounded";
import ViewInArRounded from "@mui/icons-material/ViewInArRounded";
import ControlPointDuplicateRounded from "@mui/icons-material/ControlPointDuplicateRounded";
import CreateNewFolderOutlined from "@mui/icons-material/CreateNewFolderOutlined";
import DriveFileMoveOutlined from "@mui/icons-material/DriveFileMoveOutlined";
import DataArrayRounded from "@mui/icons-material/DataArrayRounded";
import DataObjectRounded from "@mui/icons-material/DataObjectRounded";
import DeselectRounded from "@mui/icons-material/DeselectRounded";
import DoNotDisturbOnOutlined from "@mui/icons-material/DoNotDisturbOnOutlined";
import DoneAllRounded from "@mui/icons-material/DoneAllRounded";
import DownloadRounded from "@mui/icons-material/DownloadRounded";
import DriveFileRenameOutlineRounded from "@mui/icons-material/DriveFileRenameOutlineRounded";
import EditNoteRounded from "@mui/icons-material/EditNoteRounded";
import EditRounded from "@mui/icons-material/EditRounded";
import ExpandLessRounded from "@mui/icons-material/ExpandLessRounded";
import ExpandMoreRounded from "@mui/icons-material/ExpandMoreRounded";
import ExposureRounded from "@mui/icons-material/ExposureRounded";
import FavoriteRounded from "@mui/icons-material/FavoriteRounded";
import FileUploadRounded from "@mui/icons-material/FileUploadRounded";
import FilterAltOffOutlined from "@mui/icons-material/FilterAltOffOutlined";
import FilterAltOutlined from "@mui/icons-material/FilterAltOutlined";
import FilterListOffRounded from "@mui/icons-material/FilterListOffRounded";
import FirstPageRounded from "@mui/icons-material/FirstPageRounded";
import FlagRounded from "@mui/icons-material/FlagRounded";
import FormatIndentDecreaseRounded from "@mui/icons-material/FormatIndentDecreaseRounded";
import FormatIndentIncreaseRounded from "@mui/icons-material/FormatIndentIncreaseRounded";
import GavelRounded from "@mui/icons-material/GavelRounded";
import GppGoodOutlined from "@mui/icons-material/GppGoodOutlined";
import GridViewRounded from "@mui/icons-material/GridViewRounded";
import GroupAddRounded from "@mui/icons-material/GroupAddRounded";
import GroupRemoveRounded from "@mui/icons-material/GroupRemoveRounded";
import GroupsRounded from "@mui/icons-material/GroupsRounded";
import HideSourceRounded from "@mui/icons-material/HideSourceRounded";
import HistoryRounded from "@mui/icons-material/HistoryRounded";
import HowToRegOutlined from "@mui/icons-material/HowToRegOutlined";
import HubOutlined from "@mui/icons-material/HubOutlined";
import InputRounded from "@mui/icons-material/InputRounded";
import InsightsRounded from "@mui/icons-material/InsightsRounded";
import Inventory2Outlined from "@mui/icons-material/Inventory2Outlined";
import LabelOffOutlined from "@mui/icons-material/LabelOffOutlined";
import LayersClearRounded from "@mui/icons-material/LayersClearRounded";
import LibraryAddOutlined from "@mui/icons-material/LibraryAddOutlined";
import LinkOffRounded from "@mui/icons-material/LinkOffRounded";
import ListAltRounded from "@mui/icons-material/ListAltRounded";
import LocalOfferOutlined from "@mui/icons-material/LocalOfferOutlined";
import LockOpenRounded from "@mui/icons-material/LockOpenRounded";
import LockPersonRounded from "@mui/icons-material/LockPersonRounded";
import LockResetRounded from "@mui/icons-material/LockResetRounded";
import LockRounded from "@mui/icons-material/LockRounded";
import LooksOneOutlined from "@mui/icons-material/LooksOneOutlined";
import ManageSearchRounded from "@mui/icons-material/ManageSearchRounded";
import MapRounded from "@mui/icons-material/MapRounded";
import MergeRounded from "@mui/icons-material/MergeRounded";
import NoAccountsOutlined from "@mui/icons-material/NoAccountsOutlined";
import NorthWestRounded from "@mui/icons-material/NorthWestRounded";
import OutputRounded from "@mui/icons-material/OutputRounded";
import PersonAddAlt1Outlined from "@mui/icons-material/PersonAddAlt1Outlined";
import PersonOffOutlined from "@mui/icons-material/PersonOffOutlined";
import PhotoCameraRounded from "@mui/icons-material/PhotoCameraRounded";
import PersonOutlineRounded from "@mui/icons-material/PersonOutlineRounded";
import PersonRemoveOutlined from "@mui/icons-material/PersonRemoveOutlined";
import PersonSearchRounded from "@mui/icons-material/PersonSearchRounded";
import PlaceRounded from "@mui/icons-material/PlaceRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import PlaylistAddRounded from "@mui/icons-material/PlaylistAddRounded";
import PlaylistRemoveRounded from "@mui/icons-material/PlaylistRemoveRounded";
import PushPinRounded from "@mui/icons-material/PushPinRounded";
import PersonAddRounded from "@mui/icons-material/PersonAddRounded";
import RadioButtonCheckedRounded from "@mui/icons-material/RadioButtonCheckedRounded";
import RemoveCircleOutlineRounded from "@mui/icons-material/RemoveCircleOutlineRounded";
import RemoveDoneRounded from "@mui/icons-material/RemoveDoneRounded";
import RemoveModeratorOutlined from "@mui/icons-material/RemoveModeratorOutlined";
import RestartAltRounded from "@mui/icons-material/RestartAltRounded";
import RestaurantMenuRounded from "@mui/icons-material/RestaurantMenuRounded";
import RestaurantRounded from "@mui/icons-material/RestaurantRounded";
import RuleRounded from "@mui/icons-material/RuleRounded";
import SaveAsRounded from "@mui/icons-material/SaveAsRounded";
import SavedSearchRounded from "@mui/icons-material/SavedSearchRounded";
import SaveRounded from "@mui/icons-material/SaveRounded";
import ScheduleRounded from "@mui/icons-material/ScheduleRounded";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import SearchOffRounded from "@mui/icons-material/SearchOffRounded";
import SearchRounded from "@mui/icons-material/SearchRounded";
import SelectAllRounded from "@mui/icons-material/SelectAllRounded";
import SettingsRounded from "@mui/icons-material/SettingsRounded";
import SportsEsportsRounded from "@mui/icons-material/SportsEsportsRounded";
import StarBorderRounded from "@mui/icons-material/StarBorderRounded";
import StarRounded from "@mui/icons-material/StarRounded";
import StyleOutlined from "@mui/icons-material/StyleOutlined";
import SubdirectoryArrowRightRounded from "@mui/icons-material/SubdirectoryArrowRightRounded";
import SwapHorizRounded from "@mui/icons-material/SwapHorizRounded";
import TagRounded from "@mui/icons-material/TagRounded";
import TimelapseRounded from "@mui/icons-material/TimelapseRounded";
import TimerOffOutlined from "@mui/icons-material/TimerOffOutlined";
import ToggleOffRounded from "@mui/icons-material/ToggleOffRounded";
import ToggleOnRounded from "@mui/icons-material/ToggleOnRounded";
import TuneRounded from "@mui/icons-material/TuneRounded";
import UnfoldLessRounded from "@mui/icons-material/UnfoldLessRounded";
import UnfoldMoreRounded from "@mui/icons-material/UnfoldMoreRounded";
import VerticalAlignBottomRounded from "@mui/icons-material/VerticalAlignBottomRounded";
import VerticalAlignTopRounded from "@mui/icons-material/VerticalAlignTopRounded";
import VisibilityOffRounded from "@mui/icons-material/VisibilityOffRounded";
import VisibilityRounded from "@mui/icons-material/VisibilityRounded";
import HighlightOffRounded from "@mui/icons-material/HighlightOffRounded";
import RestoreRounded from "@mui/icons-material/RestoreRounded";
import TaskAltRounded from "@mui/icons-material/TaskAltRounded";
import { BinIcon, ReserveMark } from "./components";
import { PLACE_GLYPHS } from "./glyphRegistry";

// Wrapped, not listed as they are: `components.tsx` imports this file too, so
// its marks may only be read once something draws.
const Bin = (props: SvgIconProps) => <BinIcon {...props} />;
const SweepBin = (props: SvgIconProps) => <BinIcon sweep {...props} />;
const Queue = () => <ReserveMark />;
// A place's glyph is the place's own (`PLACE_GLYPHS`): a menu row that plays
// a place wears it. Read at draw time for the same reason as above.
const place = (of: keyof typeof PLACE_GLYPHS) => {
  const Place = (props: SvgIconProps) => {
    const { Icon } = PLACE_GLYPHS[of];
    return <Icon {...props} />;
  };
  return Place;
};

export const MENU_ICONS = {
  // Arrange
  moveUp: ArrowUpwardRounded,
  moveDown: ArrowDownwardRounded,
  moveLeft: ArrowLeftRounded,
  moveRight: ArrowRightRounded,
  moveFirst: FirstPageRounded,
  moveIn: FormatIndentIncreaseRounded,
  moveOut: FormatIndentDecreaseRounded,
  moveOntoStep: MergeRounded,
  // Clipboard
  cut: ContentCutRounded,
  copy: ContentCopyRounded,
  paste: ContentPasteRounded,
  pasteAbove: VerticalAlignTopRounded,
  pasteBelow: VerticalAlignBottomRounded,
  duplicate: ControlPointDuplicateRounded,
  copyTo: OutputRounded,
  copyFrom: InputRounded,
  copyPicture: PhotoCameraRounded,
  // Delete and clear
  delete: Bin,
  clearAll: SweepBin,
  clearFinished: ClearAllRounded,
  clearHistory: AutoDeleteOutlined,
  removeFromOrder: PlaylistRemoveRounded,
  removeFromTeam: HighlightOffRounded,
  clearBattleSettings: LayersClearRounded,
  clearOptimizerSettings: CleaningServicesRounded,
  resetTabs: RestartAltRounded,
  resetTeam: GroupRemoveRounded,
  // On, off, and how many
  turnOn: ToggleOffRounded,
  turnOff: ToggleOnRounded,
  allOn: DoneAllRounded,
  allOff: RemoveDoneRounded,
  thisOne: AdjustRounded,
  allOfThem: AppsRounded,
  selectAll: SelectAllRounded,
  invertSelection: ContrastRounded,
  clearSelection: DeselectRounded,
  selectByName: ChecklistRounded,
  fold: ExpandLessRounded,
  unfold: ExpandMoreRounded,
  foldAll: UnfoldLessRounded,
  unfoldAll: UnfoldMoreRounded,
  hide: VisibilityOffRounded,
  show: VisibilityRounded,
  // Name, edit, save
  rename: DriveFileRenameOutlineRounded,
  edit: EditRounded,
  editNote: EditNoteRounded,
  save: SaveRounded,
  saveAs: SaveAsRounded,
  manage: ListAltRounded,
  openSettings: SettingsRounded,
  exportFile: DownloadRounded,
  importFile: FileUploadRounded,
  star: StarBorderRounded,
  unstar: StarRounded,
  // Skill priorities and conditions
  addIf: AltRouteRounded,
  addInIf: TimelapseRounded,
  makeElseIf: SubdirectoryArrowRightRounded,
  wrapInIf: DataArrayRounded,
  makeGroup: DataObjectRounded,
  countMatches: PinRounded,
  takeApart: CallSplitRounded,
  negate: ExposureRounded,
  nameCondition: BookmarkRounded,
  unlinkCondition: LinkOffRounded,
  saveTemplate: BookmarkAddRounded,
  anyChampion: ManageSearchRounded,
  searchRule: SavedSearchRounded,
  dontSearchRule: SearchOffRounded,
  // Champions
  champion: PersonOutlineRounded,
  masteries: HubOutlined,
  skills: AutoAwesomeOutlined,
  model: ViewInArRounded,
  skillPriorities: AccountTreeRounded,
  showChampion: PersonSearchRounded,
  otherForm: CachedRounded,
  replace: SwapHorizRounded,
  lockInGame: LockPersonRounded,
  unlockInGame: LockResetRounded,
  foodMark: RestaurantMenuRounded,
  markFood: RestaurantRounded,
  markKeep: FavoriteRounded,
  markRules: RuleRounded,
  clearMark: RemoveCircleOutlineRounded,
  tags: LocalOfferOutlined,
  copyNumber: FormatListNumberedRounded,
  clearTags: LabelOffOutlined,
  editTags: StyleOutlined,
  // Teams
  newTeam: GroupAddRounded,
  newGroup: CreateNewFolderOutlined,
  moveToGroup: DriveFileMoveOutlined,
  addToTeam: PersonAddRounded,
  fromBattle: HistoryRounded,
  teamInGame: SportsEsportsRounded,
  lockTeam: LockRounded,
  unlockTeam: LockOpenRounded,
  // Optimizer and gear
  optimize: TuneRounded,
  queue: Queue,
  gear: CheckroomRounded,
  fillSlots: Inventory2Outlined,
  protectGear: GppGoodOutlined,
  excludeGear: RemoveModeratorOutlined,
  includeGear: AddModeratorOutlined,
  gearStatistics: InsightsRounded,
  excludeSet: FilterAltOffOutlined,
  includeSet: FilterAltOutlined,
  addAlternative: LibraryAddOutlined,
  useInFirst: LooksOneOutlined,
  searchSlot: SearchRounded,
  emptySlot: BlockRounded,
  keepWorn: PushPinRounded,
  aNumber: TagRounded,
  compareMates: CompareArrowsRounded,
  mustHave: CheckCircleOutlineRounded,
  mustNotHave: DoNotDisturbOnOutlined,
  // Battles
  play: PlayArrowRounded,
  startAt: ScheduleRounded,
  dontStartAt: TimerOffOutlined,
  goAndPlay: PlaceRounded,
  giveUp: FlagRounded,
  showBoard: GridViewRounded,
  battleVideo: MovieRounded,
  searchTrees: AccountTreeOutlined,
  backToNow: ChevronLeftRounded,
  showEveryTurn: FilterListOffRounded,
  pickPlace: MapRounded,
  pickEnemy: RadioButtonCheckedRounded,
  useEnemy: TaskAltRounded,
  // Arena
  avoidEnemy: PersonOffOutlined,
  playEnemyAgain: RestoreRounded,
  leaveOutBattle: HideSourceRounded,
  countBattle: SchoolOutlined,
  leaveOutEnemy: PersonRemoveOutlined,
  countEnemy: PersonAddAlt1Outlined,
  leaveOutChampion: NoAccountsOutlined,
  countChampion: HowToRegOutlined,
  ban: GavelRounded,
  addCall: PlaylistAddRounded,
  addLine: AddRounded,
  // A routine's steps; `modeTile.tsx` draws a team's place with the same
  playTeam: GroupsRounded,
  classicArena: place("classicArena"),
  tagTeamArena: place("tagTeamArena"),
  liveArena: place("liveArena"),
  clanBoss: place("clanBoss"),
  factionWars: place("factionWars"),
  doomTower: place("doomTower"),
  cursedCity: place("cursedCity"),
  grimForest: place("grimForest"),
  ironTwins: place("ironTwins"),
  // The menu around this one
  parentMenu: NorthWestRounded,
} as const satisfies Record<string, ComponentType<SvgIconProps>>;

export type MenuVerb = keyof typeof MENU_ICONS;

/** The icon of a menu's verb. */
export function MenuIcon({ of, ...props }: { of: MenuVerb } & SvgIconProps) {
  const Icon: ComponentType<SvgIconProps> = MENU_ICONS[of];
  return <Icon {...props} />;
}
