// AUTO-GENERATED FILE — DO NOT EDIT.
// Source:    shared/app-messages.json
// Generator: scripts/gen-app-messages.mjs (npm run gen:messages)

//! Keys for the user-facing messages this backend produces.
//!
//! Rust never returns a finished sentence to the UI: a sentence has already
//! chosen its language, and the UI cannot translate it back. It returns one
//! of these keys plus the values it names, and the UI renders it.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// One message, ready to cross the wire: which text to show, and the values
/// it names. The UI looks the key up in its catalog and substitutes.
// Deserialize as well as Serialize: `PathStatus` and friends round-trip
// through serde in tests and in the config file, and a field that only
// serializes makes the whole struct un-derivable.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct UiMsg {
    /// An OWNED key, not `&'static str`: the struct derives Deserialize so
    /// its hosts can, and a borrowed field would tie every one of them to a
    /// lifetime. The constants below stay `&'static str` and coerce here.
    pub key: String,
    /// Placeholder name → its value. BTreeMap so the JSON is deterministic,
    /// which keeps a snapshot test from failing on map ordering.
    /// `default` as well: a message without values serializes WITHOUT this
    /// field, and has to read back the same way (a refusal carried inside a
    /// bridge error is decoded again by `link_msg`).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub params: BTreeMap<String, String>,
}

impl UiMsg {
    /// A message that names no values.
    pub fn new(key: &str) -> Self {
        Self { key: key.to_string(), params: BTreeMap::new() }
    }

    /// Adds one named value. Chainable: `UiMsg::new(K).with("version", v)`.
    pub fn with(mut self, name: &str, value: impl std::fmt::Display) -> Self {
        self.params.insert(name.to_string(), value.to_string());
        self
    }

    /// The message as a REJECTION for a `Result<_, String>` tauri command.
    /// A failing command may only answer with a string, so a reason that
    /// wants translating travels as json and the UI decodes it
    /// (`uiMsgFromError`).
    pub fn into_rejection(self) -> String {
        serde_json::to_string(&self).unwrap_or(self.key)
    }
}

impl Default for UiMsg {
    /// An EMPTY key, which `uiMsg()` renders as an empty string. A struct
    /// that derives Default needs one; there is no sensible default MESSAGE,
    /// so the default is no message rather than an arbitrary sentence.
    fn default() -> Self {
        Self { key: String::new(), params: BTreeMap::new() }
    }
}

/// A count set by hand for a summon whose Mercy count the game holds
/// (Cursed Remnants): the app reads it, never sets it.
///
/// English: "The game keeps this count itself"
pub const SUMMONS_GAME_COUNTS: &str = "backend.summonsGameCounts";

/// The update manifest could not be read. Shown only where the user asked.
///
/// English: "Couldn't ask for a newer version. Does this PC have internet?"
pub const UPDATE_CHECK_FAILED: &str = "backend.updateCheckFailed";

/// The installer did not arrive, or its signature was not ours.
///
/// English: "Couldn't load the new version. Try again."
pub const UPDATE_DOWNLOAD_FAILED: &str = "backend.updateDownloadFailed";

/// The installer could not be started; the app runs on as it was.
///
/// English: "Couldn't install the new version. Try again."
pub const UPDATE_INSTALL_FAILED: &str = "backend.updateInstallFailed";

/// Install was asked for with nothing found or fetched.
///
/// English: "There is no new version to install. Check again."
pub const UPDATE_GONE: &str = "backend.updateGone";

/// A configured game folder that does not hold the game's executable.
/// Shown on Settings' Game folder row, which is where it can be fixed.
///
/// English: "No {exe} in this folder"
pub const PATH_NO_GAME_EXE: &str = "backend.pathNoGameExe";

/// Auto-detection came up empty. `where` carries %LOCALAPPDATA% UNEXPANDED
/// — the shareable half of the readout, safe to paste into a bug report.
///
/// English: "Couldn't find the game under {where}"
pub const PATH_NO_GAME_INSTALL: &str = "backend.pathNoGameInstall";

/// A configured Plarium Play folder without the launcher in it.
///
/// English: "{exe} is not here"
pub const PATH_NO_LAUNCHER: &str = "backend.pathNoLauncher";

/// Play was asked to open a place the runner has no door for. It is not a
/// refusal to play: Play JOINS a fight that is already running, whatever
/// the place, so the sentence says the one thing the user can do about it.
/// Was a raw English `Err` in runner.rs once, which is how a
/// backend string reached the screen untranslated (docs/ssot.md, SSOT #3).
///
/// English: "The app can't open this place yet. Start the battle in the game."
pub const PLACE_NO_DRIVER: &str = "backend.placeNoDriver";

/// First install of the bundled bridge.
///
/// English: "Game connection installed ({version})."
pub const BRIDGE_INSTALLED: &str = "backend.bridgeInstalled";

/// The installed bridge was older than the one this build carries.
///
/// English: "Updated the game connection ({version})."
pub const BRIDGE_UPDATED: &str = "backend.bridgeUpdated";

/// The bridge port answers, but the thing answering is not our bridge.
/// Worth its own message because it is otherwise indistinguishable from
/// a missing game, and the fix (a different port) is nothing like the
/// fix for one.
///
/// English: "Port {port} is taken. Pick another one in Settings."
pub const BRIDGE_PORT_TAKEN: &str = "backend.bridgePortTaken";

/// The ordinary offline case: no game running, or it is still starting.
/// The transport's own error (`error sending request for url …`) was what
/// the user used to read here — a URL and a Rust error string, in English,
/// saying nothing they can act on. It stays in the log; this is what the
/// screen says.
///
/// English: "The game isn't answering. Is it running?"
pub const BRIDGE_UNREACHABLE: &str = "backend.bridgeUnreachable";

/// The installed bridge is newer than the one this build carries, and it
/// names its version. Nothing is overwritten.
///
/// English: "Another copy of the app installed a newer game connection ({version}). Starting the game puts this app's in place."
pub const BRIDGE_NEWER_KNOWN: &str = "backend.bridgeNewerKnown";

/// The same, for an install whose stamp could not be read — so there is
/// no version to name. A separate key, not a blank placeholder.
///
/// English: "Another copy of the app installed a newer game connection. Starting the game puts this app's in place."
pub const BRIDGE_NEWER_UNKNOWN: &str = "backend.bridgeNewerUnknown";

/// A dev build made before the C# plugin was built. `error` is a machine
/// reason and is NOT translated — it is evidence, not prose.
///
/// English: "This build can't read the game: {error}"
pub const BRIDGE_NO_PLUGIN: &str = "backend.bridgeNoPlugin";

/// An update is ready but installing it would have to stop the running
/// game, so it waits. The UI offers to install it now.
///
/// English: "The update is installed the next time the game starts."
pub const BRIDGE_DEFERRED: &str = "backend.bridgeDeferred";

/// Something was dropped on the window that cannot be opened.
///
/// English: "That's a folder."
pub const DROP_IS_FOLDER: &str = "backend.dropIsFolder";

/// A JSON file with no `kind` envelope — not one this app wrote.
///
/// English: "This file doesn't say what it is."
pub const DROP_UNKNOWN_KIND: &str = "backend.dropUnknownKind";

/// A recognised envelope naming a kind this build does not handle.
///
/// English: "This app can't open this kind of file."
pub const DROP_UNSUPPORTED: &str = "backend.dropUnsupported";

/// A file the user picked or dropped could not be opened. `error` is the OS reason.
///
/// English: "Couldn't read {path}: {error}"
pub const FILE_UNREADABLE: &str = "backend.fileUnreadable";

/// Restoring from a file that is not one of our backups. `error` is the parser's reason.
///
/// English: "This isn't a backup file: {error}"
pub const FILE_NOT_BACKUP: &str = "backend.fileNotBackup";

/// Importing a team from a file that is not one. `error` is the parser's
/// reason, or the kind of file it names instead.
///
/// English: "This isn't a team file: {error}"
pub const FILE_NOT_TEAM: &str = "backend.fileNotTeam";

/// Importing an account from a file that is not one. `error` is the
/// parser's reason, or the kind of file it names instead.
///
/// English: "This isn't an account file: {error}"
pub const FILE_NOT_ACCOUNT: &str = "backend.fileNotAccount";

/// An account file whose content does not hold together, or unpacks past its limits.
///
/// English: "This account file is damaged. Ask for a new one."
pub const ACCOUNT_FILE_DAMAGED: &str = "backend.accountFileDamaged";

/// An account file of an account the app synced itself, not one it imported.
///
/// English: "This account is already in your app. A file can't replace it."
pub const ACCOUNT_ALREADY_HERE: &str = "backend.accountAlreadyHere";

/// Showing an exported file, or an imported account's files, that someone deleted.
///
/// English: "These files are no longer there."
pub const ACCOUNT_FILES_GONE: &str = "backend.accountFilesGone";

/// A backup or team file whose format this build cannot read yet.
///
/// English: "A newer version of the app wrote this file. Update the app on this PC first."
pub const FILE_TOO_NEW: &str = "backend.fileTooNew";

/// Attach to running game, in a dev build set to the Doorstop start: the
/// doorstop loads at the game's own startup and has nothing to attach to.
///
/// English: "Attaching works only with the Normal start. Doorstop loads when the game starts."
pub const ATTACH_NEEDS_NORMAL_START: &str = "backend.attachNeedsNormalStart";

/// The first start's dialog: the app under its old name holds its files.
///
/// English: "The old app is still open. Close it, then try again."
pub const TAKE_OVER_OLD_RUNS: &str = "backend.takeOverOldRuns";

/// A second start of the take-over while the first still copies.
///
/// English: "Everything is already being copied"
pub const TAKE_OVER_BUSY: &str = "backend.takeOverBusy";

/// The copy filled the disk; what it wrote is removed again.
///
/// English: "Not enough free disk space for the copy. Free some up, then try again."
pub const TAKE_OVER_DISK_FULL: &str = "backend.takeOverDiskFull";

/// Any other failure of the copy. `error` is the OS's reason, as evidence.
///
/// English: "The copy failed. The old app is unchanged. {error}"
pub const TAKE_OVER_FAILED: &str = "backend.takeOverFailed";

/// An agent asked for the take-over on a PC the old app never ran on.
///
/// English: "The old app left nothing on this PC"
pub const TAKE_OVER_NOTHING: &str = "backend.takeOverNothing";

/// The backup folder exists but refused a write probe. Shown on the
/// Settings row that names the folder. `error` is the OS's own reason and
/// is NOT translated — it is evidence, not prose.
///
/// English: "Can't save here: {error}"
pub const PROFILE_CANNOT_WRITE: &str = "backend.profileCannotWrite";

/// The OS gave us no data directory — nothing can be saved anywhere.
///
/// English: "Nowhere to save your work on this PC."
pub const PROFILE_NO_STORAGE: &str = "backend.profileNoStorage";

/// A recorded battle was asked for from the archive, but there is no
/// archive folder (no work folder, and no temp folder to fall back on).
///
/// English: "Nowhere to keep recorded battles on this PC."
pub const ARCHIVE_NONE: &str = "backend.archiveNone";

/// A recorded battle was opened after the archive dropped it (pruned
/// between the list and the press, or deleted by hand).
///
/// English: "That battle is no longer in the archive."
pub const ARCHIVE_BATTLE_GONE: &str = "backend.archiveBattleGone";

/// A sync or restore was asked for before a backup folder was picked.
///
/// English: "No backup folder yet. Pick one in Settings."
pub const PROFILE_NO_FOLDER_SET: &str = "backend.profileNoFolderSet";

/// A prune refused rather than acting: an empty read would have deleted
/// every tag on the account.
///
/// English: "The sync returned no account data."
pub const PROFILE_ACCOUNT_EMPTY: &str = "backend.profileAccountEmpty";

/// A prune worked out what to drop but the write back failed, so nothing
/// changed. `error` is the store's own reason and is NOT translated — it
/// is evidence, not prose.
///
/// English: "Couldn't save the cleaned tags: {error}"
pub const PROFILE_TAGS_WRITE_FAILED: &str = "backend.profileTagsWriteFailed";

/// The agent endpoint could not bind its port. Shown on the Settings
/// card's status line, where the port can be changed.
///
/// English: "Port {port} is taken. Pick another one in Settings."
pub const AGENT_PORT_TAKEN: &str = "backend.agentPortTaken";

/// A tool call waited on the main window and timed out. Also the
/// sentence an MCP client reads inside its error, as evidence.
///
/// English: "The app's own window didn't answer. Is it open?"
pub const AGENT_NO_WINDOW: &str = "backend.agentNoWindow";

/// The bridge refused an equip: moving these pieces would overflow the
/// game's artifact storage by `free` slots. Shown once in the equip
/// dialog's alert, however many champions it stopped.
///
/// English: "There is no room for unequipped artifacts. Free {free} {free|one:slot|other:slots}."
pub const EQUIP_NO_ROOM_ARTIFACTS: &str = "backend.equipNoRoomArtifacts";

/// As EQUIP_NO_ROOM_ARTIFACTS, for rings, amulets and banners.
///
/// English: "There is no room for unequipped accessories. Free {free} {free|one:slot|other:slots}."
pub const EQUIP_NO_ROOM_ACCESSORIES: &str = "backend.equipNoRoomAccessories";

/// Opening a place refused: a Hydra or Chimera result is up and not yet
/// accepted, and leaving it would throw it away. Only the result the
/// app's own Stop left up is left without asking.
///
/// English: "A battle result is waiting in the game. Accept it first."
pub const RESULT_NOT_ACCEPTED: &str = "backend.resultNotAccepted";

/// Play opened the arena. Picking who to fight stays the user's.
///
/// English: "Opened the Arena. Pick an enemy in the game."
pub const OPEN_ARENA: &str = "backend.openArena";

/// A dungeon opened, but the stage has no id to find its row by.
///
/// English: "Opened {region}. Pick stage {stage} in the game."
pub const OPEN_DUNGEON_PICK_STAGE: &str = "backend.openDungeonPickStage";

/// A dungeon stage is open and its champion picker is up.
///
/// English: "Opened {region} stage {stage}. Pick the team."
pub const OPEN_DUNGEON_READY: &str = "backend.openDungeonReady";

/// The dungeon opened, but no row carries the stage's id.
///
/// English: "Opened {region}. Stage {stage} isn't on its list. Pick it in the game."
pub const OPEN_DUNGEON_NO_ROW: &str = "backend.openDungeonNoRow";

/// A clan boss screen opened, but its tier could not be picked: no tier
/// value in the SSOT, or the screen never came up.
///
/// English: "Opened {boss}. Pick {difficulty} in the game."
pub const OPEN_BOSS_PICK_TIER: &str = "backend.openBossPickTier";

/// A screen for a different boss would not close. Its tier ids overlap
/// this boss's, so no row is clicked.
///
/// English: "Another boss's screen is open. Close it and open {boss} {difficulty}."
pub const OPEN_BOSS_OTHER_SCREEN: &str = "backend.openBossOtherScreen";

/// The boss screen opened, but no row carries the tier's value.
///
/// English: "Opened {boss}. {difficulty} isn't on its screen. Pick it in the game."
pub const OPEN_BOSS_NO_ROW: &str = "backend.openBossNoRow";

/// A clan boss tier or a stage-area region is open and its champion
/// picker is up.
///
/// English: "Opened {place} {difficulty}. Pick the team."
pub const OPEN_TIER_READY: &str = "backend.openTierReady";

/// A Story, Faction Wars or Cursed City place without a stage id.
///
/// English: "Opened nothing. {region} needs a stage."
pub const OPEN_AREA_NO_STAGE: &str = "backend.openAreaNoStage";

/// The region opened, but the SSOT names no screen to find its rows on.
///
/// English: "Opened {region} {difficulty}. Pick the stage in the game."
pub const OPEN_AREA_PICK_STAGE: &str = "backend.openAreaPickStage";

/// The region's door was taken, but its stage list never registered.
///
/// English: "Opened {region} {difficulty}. Its screen didn't come up. Pick the stage in the game."
pub const OPEN_AREA_NO_SCREEN: &str = "backend.openAreaNoScreen";

/// The tower map's floor was clicked: its champion picker comes up.
///
/// English: "Opened Doom Tower {difficulty} floor {floor}. Pick the team."
pub const OPEN_TOWER_READY: &str = "backend.openTowerReady";

/// The map shows another difficulty than the place's, and switching it
/// did not take (read back after SetDifficultySilent + OnDifficultyChanged).
///
/// English: "The tower map shows another difficulty. Set {difficulty} for floor {floor} in the game."
pub const OPEN_TOWER_DIFFICULTY: &str = "backend.openTowerDifficulty";

/// No map slot holds the place's stage: another rotation, or a place without its id.
///
/// English: "Doom Tower {difficulty} floor {floor} is not on the map. Pick it in the game."
pub const OPEN_TOWER_NO_FLOOR: &str = "backend.openTowerNoFloor";

/// The region screen came up on a difficulty without the stage's row:
/// the game shows whichever difficulty it showed last.
///
/// English: "Opened {region} on another difficulty. Pick the stage in the game."
pub const OPEN_AREA_NO_ROW: &str = "backend.openAreaNoRow";

/// The map's difficulty switch did not take; nothing was opened.
///
/// English: "The Cursed City map shows another difficulty. Set {difficulty} in the game."
pub const OPEN_CITY_DIFFICULTY: &str = "backend.openCityDifficulty";

/// No map tile holds the stage. `region` is the game's own district name.
///
/// English: "{region} {stage} is not on the Cursed City map. Pick it in the game."
pub const OPEN_CITY_NO_STAGE: &str = "backend.openCityNoStage";

/// One Grim Forest slot was tapped: a fight's champion picker is coming,
/// an empty step, a chest or an altar was opened on the spot.
///
/// English: "Opened Grim Forest {difficulty}"
pub const OPEN_FOREST_READY: &str = "backend.openForestReady";

/// The map's difficulty switch did not take; nothing was opened.
///
/// English: "The Grim Forest map shows another difficulty. Set {difficulty} in the game."
pub const OPEN_FOREST_DIFFICULTY: &str = "backend.openForestDifficulty";

/// A pop-up the leg does not know is up over the map; nothing was tapped.
/// `view` is the game's own view name: evidence, not prose.
///
/// English: "The Grim Forest shows {view}. Close it in the game."
pub const OPEN_FOREST_POPUP: &str = "backend.openForestPopup";

/// The deck setup before a difficulty's first tap is up and not every deck
/// is full; the app never picks the champions. Nothing was tapped.
///
/// English: "The Grim Forest needs its {difficulty} teams filled. Fill them in the game."
pub const OPEN_FOREST_DECKS: &str = "backend.openForestDecks";

/// No map slot holds the stage or the slot asked for: another rotation.
///
/// English: "This Grim Forest stage is not on the map. Pick it in the game."
pub const OPEN_FOREST_NO_SLOT: &str = "backend.openForestNoSlot";

/// The tap on a fight brought the Grim Crowns pop-up instead of its picker:
/// the final boss, short of its crowns. The pop-up was closed; nothing was spent.
///
/// English: "The final boss on Grim Forest {difficulty} needs every Grim Crown"
pub const OPEN_FOREST_LOCKED: &str = "backend.openForestLocked";

/// An at-end retry pressed the result screen's own fight-again.
///
/// English: "Fighting again from the result screen"
pub const RESTART_FROM_RESULT: &str = "backend.restartFromResult";

/// An unsaved Hydra or Chimera result is still up and its fight-again
/// press did not take. Any other way off it ends in a re-log, so the run ends.
///
/// English: "Fight again on the result screen didn't work"
pub const RESTART_PRESS_FAILED: &str = "backend.restartPressFailed";

/// A retry with no long way round: the run's own open-and-wait takes over.
///
/// English: "The result screen has no button to play again. The app opens the place instead."
pub const RESTART_OPENING_PLACE: &str = "backend.restartOpeningPlace";

/// The long way round: navigate, find the stage's row, start.
///
/// English: "Re-entered {region} stage {stage}"
pub const RESTART_REENTERED: &str = "backend.restartReentered";

/// A rejection: the place has no stage id and the live game gave none.
///
/// English: "Can't find {region} stage {stage} to open it again"
pub const RESTART_NO_STAGE_ID: &str = "backend.restartNoStageId";

/// A rejection: the region opened, but no row carries the stage's id.
///
/// English: "Stage {stage} isn't on {region}'s list"
pub const RESTART_NOT_IN_LIST: &str = "backend.restartNotInList";

/// A claimed Inbox item whose resource never showed on the account.
///
/// English: "The Inbox claim gave nothing. Look at the game."
pub const INBOX_CLAIM_NOTHING_CAME: &str = "backend.inboxClaimNothingCame";

/// Claiming Inbox keys: the resource to count the gain against would not read before the claim.
///
/// English: "The app could not read the account's {resource}. Nothing was claimed."
pub const INBOX_RESOURCE_UNREADABLE: &str = "backend.inboxResourceUnreadable";

/// Reading the inbox's energy: the account's level or its energy cap did not read.
///
/// English: "The app could not read how much energy a flask gives"
pub const ENERGY_CAP_UNREAD: &str = "backend.energyCapUnread";

/// Buying energy: the energy held did not read before the purchase.
///
/// English: "The app could not read your energy. Nothing was bought."
pub const ENERGY_UNREAD: &str = "backend.energyUnread";

/// Claiming one inbox item of energy: it ran out or was claimed since the list was read.
///
/// English: "The energy is no longer in the Inbox"
pub const ENERGY_ITEM_GONE: &str = "backend.energyItemGone";

/// Buying energy: no screen had the energy counter, or the window did not come up.
///
/// English: "The game's energy window did not open"
pub const ENERGY_WINDOW_CLOSED: &str = "backend.energyWindowClosed";

/// A start the account could not pay for: the game showed its energy refill window
/// in place of a battle. The run ends and leaves the window alone: its own Close set
/// the window closing but did not take it down (live).
///
/// English: "The game opened its energy window instead of a battle. Close it in the game. Nothing was spent."
pub const ENERGY_REFILL_ASKED: &str = "backend.energyRefillAsked";

/// Buying energy: the window's gem side, count or price did not read as expected.
///
/// English: "The app could not read the game's energy price. Nothing was bought."
pub const ENERGY_PRICE_UNREAD: &str = "backend.energyPriceUnread";

/// Buying energy: the game's own button is off.
///
/// English: "The game sells no energy now"
pub const ENERGY_NOT_SOLD: &str = "backend.energyNotSold";

/// Buying energy: the price is over the gems the run has left.
///
/// English: "Energy costs {price} {price|one:gem|other:gems}. The run may spend {max}."
pub const ENERGY_TOO_DEAR: &str = "backend.energyTooDear";

/// A bought flask whose energy never showed on the account.
///
/// English: "The purchase gave no energy. Look at the game."
pub const ENERGY_BUY_NOTHING_CAME: &str = "backend.energyBuyNothingCame";

/// Stopping a background run: the game's confirmation never came up after the press.
///
/// English: "The game never asked to confirm Stop. The run may still be going."
pub const BACKGROUND_STOP_UNCONFIRMED: &str = "backend.backgroundStopUnconfirmed";

/// Stopping a background run: a confirmation was still up after every answer.
///
/// English: "The game kept asking to confirm Stop. Look at the game."
pub const BACKGROUND_STOP_STILL_ASKING: &str = "backend.backgroundStopStillAsking";

/// Collecting waiting chests: the boss screen did not open on the right boss.
///
/// English: "The Demon Lord screen did not open. Nothing was collected."
pub const CLAN_BOSS_SCREEN_NOT_OPEN: &str = "backend.clanBossScreenNotOpen";

/// Collecting waiting chests: the selected difficulty's Claim never became pressable.
///
/// English: "A chest could not be claimed. Look at the game."
pub const CLAN_BOSS_CLAIM_NOT_READY: &str = "backend.clanBossClaimNotReady";

/// Collecting waiting chests: Claim was pressed and no chest window came.
///
/// English: "The chest did not open. Look at the game."
pub const CLAN_BOSS_CHEST_NOT_OPEN: &str = "backend.clanBossChestNotOpen";

/// Collecting waiting chests: the chest window would not close.
///
/// English: "The chest window stayed open. Look at the game."
pub const CLAN_BOSS_CHEST_STAYED: &str = "backend.clanBossChestStayed";

/// An Optimizer command with no account in the store: nothing was ever synced.
///
/// English: "No account is synced yet. Sync with the game running."
pub const OPT_NO_ACCOUNT: &str = "backend.optNoAccount";

/// The account exists but its vault or roster family was never stored.
///
/// English: "This account has no gear synced yet. Sync first."
pub const OPT_NO_VAULT: &str = "backend.optNoVault";

/// The champion id is not in the stored roster (sold, or synced on another account).
///
/// English: "This champion is not in the synced roster. Sync first."
pub const OPT_NOT_IN_ROSTER: &str = "backend.optNotInRoster";

/// No stat capture for the champion, so there is no sheet to score against.
///
/// English: "This champion has no stats synced yet. Start the game, then sync."
pub const OPT_NO_CAPTURE: &str = "backend.optNoCapture";

/// A Mythical scored in form 2 with no capture of that form.
///
/// English: "There are no stats for the other form yet. Sync with the game running."
pub const OPT_NO_ALT_CAPTURE: &str = "backend.optNoAltCapture";

/// A second run asked for while one runs; the queue never does this, an agent may.
///
/// English: "An Optimizer run is already going"
pub const OPT_RUN_ACTIVE: &str = "backend.optRunActive";

/// The saved skill pick is no damaging cast of hers any more (a stale pick).
///
/// English: "Damage: the skill you picked is no longer in this champion's kit. Pick again."
pub const DAMAGE_SKILL_GONE: &str = "backend.damageSkillGone";

/// Nothing in her kit deals damage, so a scored Damage share has nothing to read.
///
/// English: "Damage: this champion has no damaging skill"
pub const DAMAGE_NO_SKILL: &str = "backend.damageNoSkill";

/// The picked skill has no rankable damage; the picker row carries the
/// NOT_SCOREABLE_* reason, so the error points there instead of repeating it.
///
/// English: "Damage: this skill can't be scored. Its row in the skill menu says why."
pub const DAMAGE_UNRANKED: &str = "backend.damageUnranked";

/// A rotation where every cast is unscoreable.
///
/// English: "Damage: no skill in the rotation can be scored yet"
pub const DAMAGE_NO_ROTATION_SKILL: &str = "backend.damageNoRotationSkill";

/// A scored Damage share diluted by a flat shield (HP pulls damage DOWN)
/// beside a scored eHP (HP pulls it UP): opposite pulls on one axis.
///
/// English: "Damage: a flat shield can't be scored together with an eHP priority. Use the % of max HP shield instead."
pub const DAMAGE_FLAT_SHIELD_EHP: &str = "backend.damageFlatShieldEhp";

/// An equip plan asked for an empty list of champions.
///
/// English: "No champions to equip"
pub const EQUIP_NO_CHAMPIONS: &str = "backend.equipNoChampions";

/// An equip, or one champion of an equip plan, with no pieces to put on.
///
/// English: "No gear to equip"
pub const EQUIP_NO_PIECES: &str = "backend.equipNoPieces";

/// An equip of a champion the game locks for background battles, or of a piece a locked champion wears: a run is going with her, or an ended run's results could not be seen. The game would refuse the gear change.
///
/// English: "This champion or the gear for this champion is in a background battle"
pub const EQUIP_IN_BACKGROUND: &str = "backend.equipInBackground";

/// A sale, an upgrade, an equip or a champion change planned on one account's data while the game plays another, or no account can be read from it. Ids repeat between accounts, so nothing is sent.
///
/// English: "The game is not logged in to the account shown here"
pub const OTHER_ACCOUNT: &str = "backend.otherAccount";

/// The settings a command was handed do not decode. `error` is serde's own
/// reason, untranslated evidence of which field broke.
///
/// English: "The Optimizer settings could not be read: {error}"
pub const OPT_SETTINGS_UNREADABLE: &str = "backend.optSettingsUnreadable";

/// A Damage-only command (skill picker, effect rows) asked without a scenario.
///
/// English: "No damage scenario is set"
pub const OPT_NO_DAMAGE_SCENARIO: &str = "backend.optNoDamageScenario";

/// The run's worker thread panicked. `error` is the panic, as evidence.
///
/// English: "The Optimizer run stopped on an internal error: {error}"
pub const OPT_RUN_CRASHED: &str = "backend.optRunCrashed";

/// The bridge answered with an error of its own. `error` is its text, untranslated evidence.
///
/// English: "The game refused this: {error}"
pub const GAME_REFUSED: &str = "backend.gameRefused";

/// The bridge's payload did not decode. `error` names the call and serde's reason.
///
/// English: "The game sent an answer this app can't read: {error}"
pub const GAME_ODD_ANSWER: &str = "backend.gameOddAnswer";

/// A state the user cannot cause or fix (a missing SSOT entry, an internal id). `error` is the machine reason.
///
/// English: "Something went wrong inside the app: {error}"
pub const APP_INTERNAL: &str = "backend.appInternal";

/// The shutdown at a run's end, refused because Windows is locked.
/// The user can fix it: the run's own tick for a locked Windows.
///
/// English: "Windows is locked and refused the shutdown"
pub const SHUTDOWN_LOCKED: &str = "backend.shutdownLocked";

/// A read that needs the game's process found none.
///
/// English: "The game is not running"
pub const GAME_NOT_RUNNING: &str = "backend.gameNotRunning";

/// The game runs but has no visible window, or the window has no size.
///
/// English: "The game has no window to show"
pub const GAME_NO_WINDOW: &str = "backend.gameNoWindow";

/// The game downloads a champion's files when it first shows them. The 3D
/// view reads those files and finds none for this champion.
///
/// English: "This champion's 3D model isn't on this PC yet. Open the champion in the game once, then try again."
pub const MODEL_NOT_HERE: &str = "backend.modelNotHere";

/// The client's cached game data does not name a model for this champion.
///
/// English: "The app doesn't know this champion's 3D model yet"
pub const MODEL_UNKNOWN: &str = "backend.modelUnknown";

/// Only an agent can ask for one: the 3D window offers the forms there are.
///
/// English: "This champion has no second form"
pub const MODEL_NO_FORM: &str = "backend.modelNoForm";

/// The file is there but damaged, or a game update changed how it is
/// written. The log says which.
///
/// English: "The app can't read this champion's 3D model"
pub const MODEL_UNREADABLE: &str = "backend.modelUnreadable";

/// Starting the game with no configured or detected install folder.
///
/// English: "No game folder found. Set it in Settings."
pub const GAME_FOLDER_UNSET: &str = "backend.gameFolderUnset";

/// The configured Plarium Play launcher is not where Settings says.
///
/// English: "The game's launcher is not at {path}"
pub const LAUNCHER_MISSING: &str = "backend.launcherMissing";

/// Spawning the launcher failed. `error` is the OS reason.
///
/// English: "The game's launcher would not start: {error}"
pub const LAUNCHER_FAILED: &str = "backend.launcherFailed";

/// The game started but the bridge never came up.
///
/// English: "The game connection did not answer within {seconds} {seconds|one:second|other:seconds}"
pub const CONNECTION_TIMEOUT: &str = "backend.connectionTimeout";

/// The game process started but never showed a window.
///
/// English: "The game window did not appear within {seconds} {seconds|one:second|other:seconds}"
pub const GAME_WINDOW_TIMEOUT: &str = "backend.gameWindowTimeout";

/// Attaching to a game that is not running.
///
/// English: "The game is not running. Click “{start}” first."
pub const GAME_NOT_STARTED: &str = "backend.gameNotStarted";

/// More than one game runs and the connection never named its own, so none
/// is closed or captured.
///
/// English: "Several games are open. The app cannot tell which one is meant. Close the others first."
pub const GAME_UNCLEAR: &str = "backend.gameUnclear";

/// Showing an account's game, or opening its window, needs that game.
///
/// English: "This account's game is not open. Start it first."
pub const ACCOUNT_NOT_IN_GAME: &str = "backend.accountNotInGame";

/// A new game needs a free port for its bridge, and no neighbour of the set one is free.
///
/// English: "The ports {from} to {to} are all taken. Pick another connection port in Settings."
pub const NO_FREE_PORT: &str = "backend.noFreePort";

/// One start at a time: there is one launcher.
///
/// English: "Another game is being started. Wait until it is open."
pub const START_RUNNING: &str = "backend.startRunning";

/// The user gave up a start that waited for Plarium Play.
///
/// English: "The start was stopped"
pub const START_STOPPED: &str = "backend.startStopped";

/// The bridge is already in the running game but silent; loading it twice is not possible.
///
/// English: "The game connection is loaded but not answering. Restart the game with “{start}”."
pub const CONNECTION_STUCK: &str = "backend.connectionStuck";

/// Injecting the bridge failed. `error` is the injector's reason.
///
/// English: "The game connection could not be loaded: {error}"
pub const CONNECTION_LOAD_FAILED: &str = "backend.connectionLoadFailed";

/// The bundled bridge kit is missing or would not unpack. `error` says which file and why.
///
/// English: "The game connection files could not be set up: {error}"
pub const CONNECTION_FILES_BROKEN: &str = "backend.connectionFilesBroken";

/// A step that works on the game's open champion picker found none.
///
/// English: "The game's champion picker is not open"
pub const PICKER_NOT_OPEN: &str = "backend.pickerNotOpen";

/// The game was asked to open its champion picker and did not.
///
/// English: "The game's champion picker did not open"
pub const PICKER_DID_NOT_OPEN: &str = "backend.pickerDidNotOpen";

/// A sell asked for an empty list of pieces.
///
/// English: "No gear to sell"
pub const SELL_NOTHING: &str = "backend.sellNothing";

/// A bundled resource did not resolve; a broken install.
///
/// English: "A file the app ships with is missing: {file} ({error})"
pub const BUNDLE_MISSING: &str = "backend.bundleMissing";

/// A sellfile is kept but the library that judges gear against it is gone.
///
/// English: "The part of the app that reads sellfiles is missing. Reinstall the app."
pub const SELLFILE_ENGINE_MISSING: &str = "backend.sellfileEngineMissing";

/// The embedded creator's page is not in the install.
///
/// English: "The Sellfile Creator is not installed"
pub const SFC_MISSING: &str = "backend.sfcMissing";

/// Clearing the creator's stored data needs its webview. `error` is the reason.
///
/// English: "Couldn't reach the Sellfile Creator to reset it: {error}"
pub const SFC_RESET_FAILED: &str = "backend.sfcResetFailed";

/// The recorder's window of recent battles moved past the one asked for.
///
/// English: "That battle is no longer among the recent ones"
pub const BATTLE_NOT_KEPT: &str = "backend.battleNotKept";

/// A recorded battle asked for by index is not there.
///
/// English: "That recorded battle is gone"
pub const RECORDED_BATTLE_GONE: &str = "backend.recordedBattleGone";

/// A recorded battle's file did not decode. `error` is the reason.
///
/// English: "That recorded battle can't be read: {error}"
pub const RECORDED_BATTLE_UNREADABLE: &str = "backend.recordedBattleUnreadable";

/// A play-ahead answer for a turn that is already over (a newer one was asked, or the board moved).
///
/// English: "The battle moved on before this was pre-played"
pub const PLAY_AHEAD_STALE: &str = "backend.playAheadStale";

/// A copy of a kept battle was asked for, and no battle's setup is kept (the app restarted, or none was ever kept).
///
/// English: "No battle is kept to copy. Start the battle once first."
pub const SHADOW_NO_KEPT_SETUP: &str = "backend.shadowNoKeptSetup";

/// Pre-play needs a champion whose turn it is.
///
/// English: "Nobody is acting in this battle right now"
pub const PLAY_AHEAD_NO_TURN: &str = "backend.playAheadNoTurn";

/// A play-ahead asked for a unit that is not acting.
///
/// English: "Only the champion whose turn it is can be pre-played"
pub const PLAY_AHEAD_NOT_ACTING: &str = "backend.playAheadNotActing";

/// A play-ahead named a target the battle does not have.
///
/// English: "That target is not in this battle"
pub const PLAY_AHEAD_NO_TARGET: &str = "backend.playAheadNoTarget";

/// Asking the client behind a call that has no channel to ask on. The webview then asks in the main window.
///
/// English: "This agent can't be asked a question"
pub const AGENT_CANNOT_ASK: &str = "backend.agentCannotAsk";

/// The client closed its stream before a question reached it.
///
/// English: "The agent went away"
pub const AGENT_GONE: &str = "backend.agentGone";

/// A question to the client timed out.
///
/// English: "The agent did not answer"
pub const AGENT_NO_ANSWER: &str = "backend.agentNoAnswer";

/// A raw game read with the switch off. The switch is the user's, so the backend holds it too.
///
/// English: "“{reads}” is off in Settings"
pub const AGENT_GAME_READS_OFF: &str = "backend.agentGameReadsOff";

/// The chat asked its API brain with no URL configured.
///
/// English: "No model is set up. Add one in the chat's model menu."
pub const AGENT_NO_MODEL: &str = "backend.agentNoModel";

/// The game screenshot read on another OS.
///
/// English: "Screenshots work on Windows only"
pub const SCREENSHOT_WINDOWS_ONLY: &str = "backend.screenshotWindowsOnly";

/// Capturing the game's window failed.
///
/// English: "The game window could not be read"
pub const SCREENSHOT_FAILED: &str = "backend.screenshotFailed";

/// A chat id that is no file name (hex and dashes only).
///
/// English: "That is not a chat"
pub const CHAT_BAD_ID: &str = "backend.chatBadId";

/// A sync with the game at its login screen.
///
/// English: "The game is still at its sign-in screen. Sign in and sync."
pub const GAME_NOT_LOGGED_IN: &str = "backend.gameNotLoggedIn";

/// Picking a soul in the game: its Altar of Souls never came up.
///
/// English: "The game's Altar of Souls did not open"
pub const ALTAR_DID_NOT_OPEN: &str = "backend.altarDidNotOpen";

/// Picking a soul in the game: no slot of the Soul Collection carries it (sold since the last sync).
///
/// English: "The game's Soul Collection does not hold this soul"
pub const SOUL_NOT_IN_COLLECTION: &str = "backend.soulNotInCollection";

/// Picking a champion to awaken in the game: no slot of the Altar of Souls' Awaken tab carries her.
///
/// English: "The game's Awaken list does not hold this champion"
pub const CHAMP_NOT_IN_AWAKEN: &str = "backend.champNotInAwaken";

/// A relic named by a level up, rank up or sale is not on the account any more (used, sold or synced away).
///
/// English: "Relic {id} is no longer in the game"
pub const RELIC_GONE: &str = "backend.relicGone";

/// A level up asked for a level at or below the relic's own, or past its rank's top level.
///
/// English: "This relic goes from level {from} up to {top}. Level {target} is out of reach."
pub const RELIC_LEVEL_OUT_OF_RANGE: &str = "backend.relicLevelOutOfRange";

/// A level up the account cannot pay for.
///
/// English: "This costs {need} {need|one:Starstone|other:Starstones} and the account holds {have}"
pub const RELIC_SHORT_OF_STARSTONES: &str = "backend.relicShortOfStarstones";

/// A rank up asked for a relic below its rank's top level.
///
/// English: "A relic ranks up at level {top}. This one is at {level}."
pub const RELIC_NOT_AT_TOP_LEVEL: &str = "backend.relicNotAtTopLevel";

/// A rank up asked for a relic at rank 6.
///
/// English: "This relic is already at the top rank"
pub const RELIC_AT_TOP_RANK: &str = "backend.relicAtTopRank";

/// A rank-N relic takes exactly N items of rank N: relics and Basalt together.
///
/// English: "This rank up takes {need} {need|one:relic|other:relics} or Basalt. It got {got}."
pub const RELIC_WRONG_ITEM_COUNT: &str = "backend.relicWrongItemCount";

/// A rank up named a champion (target or material) the account no longer holds.
///
/// English: "Champion {id} is not on the account"
pub const RANK_UP_HERO_GONE: &str = "backend.rankUpHeroGone";

/// A rank up asked for a champion at the top rank.
///
/// English: "This champion is already at rank 6"
pub const RANK_UP_AT_TOP: &str = "backend.rankUpAtTop";

/// A rank up asked for a rank other than the champion's next one.
///
/// English: "This champion is at rank {grade}, so the rank up goes to {next}"
pub const RANK_UP_NOT_NEXT: &str = "backend.rankUpNotNext";

/// A rank up asked for a champion below her rank's top level.
///
/// English: "This champion is at level {level} and needs level {top} first"
pub const RANK_UP_NOT_AT_MAX_LEVEL: &str = "backend.rankUpNotAtMaxLevel";

/// The materials and chickens named do not add up to what the rank takes.
///
/// English: "This rank up takes {need} {need|one:champion|other:champions} or chickens. It got {got}."
pub const RANK_UP_WRONG_COUNT: &str = "backend.rankUpWrongCount";

/// A material the game would refuse, or one the run may not use up. `reason` is a machine word — the-target, listed-twice, wrong-rank, locked, wearing-relic, not-confirmed — evidence, not prose.
///
/// English: "Champion {id} cannot be used: it is {reason}"
pub const RANK_UP_MATERIAL_UNFIT: &str = "backend.rankUpMaterialUnfit";

/// Fewer chickens of the target's rank than the rank up asks for (a ★1 has no chicken, so it holds 0).
///
/// English: "This rank up takes {need} ★{rank} chickens and the account holds {have}"
pub const RANK_UP_CHICKENS_SHORT: &str = "backend.rankUpChickensShort";

/// Not enough silver for the rank up.
///
/// English: "This rank up costs {need} silver and the account holds {have}"
pub const RANK_UP_SILVER_SHORT: &str = "backend.rankUpSilverShort";

/// A material wore gear, the app sent it to the storage, and the material still wears it.
///
/// English: "The gear did not come off a champion to be used up"
pub const RANK_UP_GEAR_STAYED: &str = "backend.rankUpGearStayed";

/// The rank up was sent, and the champion read back at the old rank.
///
/// English: "The game did not take the rank up"
pub const RANK_UP_DID_NOT_CHANGE: &str = "backend.rankUpDidNotChange";

/// A brew asked for a champion the roster does not hold.
///
/// English: "Champion {id} is no longer in the account"
pub const BREW_HERO_GONE: &str = "backend.brewHeroGone";

/// A brew asked for a champion at her rank's top level: every brew would be lost.
///
/// English: "This champion is already at level {top}, the top level of the rank"
pub const BREW_AT_TOP: &str = "backend.brewAtTop";

/// One brew fewer already reaches the top level, so the last brew would be lost whole.
///
/// English: "{count} {count|one:brew is|other:brews are} too many: {need} reach the rank's top level"
pub const BREW_TOO_MANY: &str = "backend.brewTooMany";

/// Fewer brews of that affinity held than asked for. `affinity` is the game's own word (Magic, Force, Spirit, Void).
///
/// English: "This takes {need} {affinity} brews and the account holds {have}"
pub const BREW_SHORT: &str = "backend.brewShort";

/// Fewer XP Barrels held than asked for.
///
/// English: "This takes {need} XP Barrels and the account holds {have}"
pub const BARREL_SHORT: &str = "backend.barrelShort";

/// The brews were sent, and the champion read back at her old level and XP.
///
/// English: "The game did not take the brews"
pub const BREW_DID_NOT_CHANGE: &str = "backend.brewDidNotChange";

/// Without the smallest food champion the top level is reached too, so one would be lost whole.
///
/// English: "{count} {count|one:champion is|other:champions are} too many: fewer reach the rank's top level"
pub const FEED_WASTED: &str = "backend.feedWasted";

/// Not enough silver to feed the named champions.
///
/// English: "Feeding these champions costs {need} silver and the account holds {have}"
pub const FEED_SILVER_SHORT: &str = "backend.feedSilverShort";

/// The food was sent, and the champion read back at her old level and XP.
///
/// English: "The game did not take the food champions"
pub const FEED_DID_NOT_CHANGE: &str = "backend.feedDidNotChange";

/// An ascension asked for a level other than the champion's next one: one command ascends one step.
///
/// English: "This champion stands at ascension {now}: the next step is {next}"
pub const ASCEND_NOT_NEXT: &str = "backend.ascendNotNext";

/// The champion's rank does not allow the step yet: an ascension is never above the rank, and none below the game's lowest ascending rank.
///
/// English: "Ascension {next} needs rank {rank} or more"
pub const ASCEND_RANK_LOW: &str = "backend.ascendRankLow";

/// The champion's type variant lists no cost for a next step: she is at her top ascension.
///
/// English: "This champion cannot ascend any further"
pub const ASCEND_AT_TOP: &str = "backend.ascendAtTop";

/// A resource the step costs is held in a smaller amount. The page shows which, by icon.
///
/// English: "The account holds too few potions for this ascension"
pub const ASCEND_SHORT: &str = "backend.ascendShort";

/// SSOT leveling.ascend.driven is false: the command has not been driven live once, so nothing is sent.
///
/// English: "The app cannot ascend champions in the game yet"
pub const ASCEND_NOT_DRIVEN: &str = "backend.ascendNotDriven";

/// The ascension was sent, and the champion read back at her old ascension.
///
/// English: "The game did not ascend the champion"
pub const ASCEND_DID_NOT_CHANGE: &str = "backend.ascendDidNotChange";

/// A relic offered to a rank up the game would refuse. `reason` is a machine word — equipped, wrong-rank, the-relic-itself, listed-twice, holds-gems — evidence, not prose.
///
/// English: "Relic {id} cannot be used: it is {reason}"
pub const RELIC_FOOD_UNFIT: &str = "backend.relicFoodUnfit";

/// A rank up asked for more Basalt of the relic's rank than the account holds.
///
/// English: "This needs {need} Basalt of rank {rank} and the account holds {have}"
pub const RELIC_SHORT_OF_BASALT: &str = "backend.relicShortOfBasalt";

/// A level up or rank up was sent, and the relic read back unchanged.
///
/// English: "The game did not take it"
pub const RELIC_DID_NOT_CHANGE: &str = "backend.relicDidNotChange";

/// Ticking relics or gems for sale: the champion screen's relic storage never came up.
///
/// English: "The game's relic storage did not open"
pub const RELIC_STORAGE_DID_NOT_OPEN: &str = "backend.relicStorageDidNotOpen";

/// Starting a background run: the game's Multi-Battle overlay never showed.
///
/// English: "The Multi-Battle settings did not open"
pub const BG_SETTINGS_DID_NOT_OPEN: &str = "backend.bgSettingsDidNotOpen";

/// The game never reported the background run as going.
///
/// English: "The background run did not start"
pub const BG_DID_NOT_START: &str = "backend.bgDidNotStart";

/// A start asked while the game already plays a background run: it would be refused, and the run going must not read as the one started.
///
/// English: "A background run is already going"
pub const BG_ALREADY_RUNNING: &str = "backend.bgAlreadyRunning";

/// Seeing a background run's results: its status window never showed.
///
/// English: "The background battle's status did not open"
pub const BG_STATUS_DID_NOT_OPEN: &str = "backend.bgStatusDidNotOpen";

/// Filling the picker for a team whose every champion is gone from the account.
///
/// English: "None of this team's champions are on the account: {names}"
pub const TEAM_NONE_ON_ACCOUNT: &str = "backend.teamNoneOnAccount";

/// A clan boss key the SSOT does not list.
///
/// English: "No clan boss named {boss}"
pub const CLAN_BOSS_UNKNOWN: &str = "backend.clanBossUnknown";

/// The Live Arena screen never showed; an open dialog in the game is the usual cause.
///
/// English: "The Live Arena screen did not open. Close any open dialog and try again."
pub const LIVE_ARENA_DID_NOT_OPEN: &str = "backend.liveArenaDidNotOpen";

/// The arena screen never showed; an open dialog in the game is the usual cause.
///
/// English: "The arena screen did not open. Close any open dialog and try again."
pub const ARENA_DID_NOT_OPEN: &str = "backend.arenaDidNotOpen";

/// A paid enemy-list refresh whose price did not read.
///
/// English: "The app couldn't read what a new enemy list costs. Nothing was bought."
pub const ARENA_LIST_PRICE_UNREAD: &str = "backend.arenaListPriceUnread";

/// A paid enemy-list refresh over the gem limit the leg allows.
///
/// English: "A new enemy list costs more than {max} {max|one:gem|other:gems} ({price}). Nothing was bought."
pub const ARENA_LIST_TOO_DEAR: &str = "backend.arenaListTooDear";

/// Refilling arena tokens needs the counter read first.
///
/// English: "The app couldn't read the tokens. No refill was used."
pub const ARENA_TOKENS_UNREAD: &str = "backend.arenaTokensUnread";

/// A screen change refused because the game shows a battle (one played by hand, a Live Arena match) or a Live Arena search or draft.
///
/// English: "A battle or a Live Arena match is on. The app does not leave it."
pub const BATTLE_ON_SCREEN: &str = "backend.battleOnScreen";

/// A refill asked for while tokens remain.
///
/// English: "You still have tokens. No refill was used."
pub const ARENA_TOKENS_LEFT: &str = "backend.arenaTokensLeft";

/// The arena screen shows no token counter to refill.
///
/// English: "The token counter is not on the arena screen"
pub const ARENA_NO_TOKEN_COUNTER: &str = "backend.arenaNoTokenCounter";

/// The game's token refill window never showed.
///
/// English: "The refill window did not open"
pub const ARENA_REFILL_DID_NOT_OPEN: &str = "backend.arenaRefillDidNotOpen";

/// A timed refill item that outlasts what this leg needs is not spent.
///
/// English: "The refill you have lasts {hours} more {hours|one:hour|other:hours}. The app kept it for later."
pub const ARENA_REFILL_KEPT: &str = "backend.arenaRefillKept";

/// A held refill whose expiry did not read, where only one that soon runs out may be used.
///
/// English: "The app could not read when the refill you have runs out. It kept it for later."
pub const ARENA_REFILL_KEPT_UNREAD: &str = "backend.arenaRefillKeptUnread";

/// No refill item in the inbox and no gems to spend: the refill window is not opened.
///
/// English: "You have no refill. None was bought."
pub const ARENA_REFILL_NONE_HELD: &str = "backend.arenaRefillNoneHeld";

/// A paid token refill over the gem limit the leg allows.
///
/// English: "A refill costs more than {max} {max|one:gem|other:gems} ({price}). Nothing was bought."
pub const ARENA_REFILL_TOO_DEAR: &str = "backend.arenaRefillTooDear";

/// The refill window's buy button is off: the game's daily limit is reached, or it cannot be paid.
///
/// English: "The game sells no refill now. Its daily limit may be used up. Nothing was bought."
pub const ARENA_REFILL_NOT_SOLD: &str = "backend.arenaRefillNotSold";

/// A paid token refill whose price did not read.
///
/// English: "The app couldn't read what a refill costs. Nothing was bought."
pub const ARENA_REFILL_PRICE_UNREAD: &str = "backend.arenaRefillPriceUnread";

/// The token count did not rise after a refill.
///
/// English: "The refill added no tokens. Look at the game."
pub const ARENA_REFILL_NO_TOKENS: &str = "backend.arenaRefillNoTokens";

/// The enemy asked for left the arena list.
///
/// English: "That enemy is no longer on the list"
pub const ARENA_ENEMY_GONE: &str = "backend.arenaEnemyGone";

/// Turning the battle's Auto on did not take.
///
/// English: "Auto stayed off. The game is not playing the battle."
pub const AUTO_STAYED_OFF: &str = "backend.autoStayedOff";

/// Turning the battle's Auto off did not take.
///
/// English: "Auto stayed on. The battle is playing itself."
pub const AUTO_STAYED_ON: &str = "backend.autoStayedOn";

/// The champion to show is not in the game's own list.
///
/// English: "That champion is not in the game's champion list. Pick them in the game and try again."
pub const CHAMPION_NOT_IN_GAME_LIST: &str = "backend.championNotInGameList";

/// Selecting a champion on the champion screen did not take.
///
/// English: "The game would not switch to that champion"
pub const CHAMPION_WOULD_NOT_SWITCH: &str = "backend.championWouldNotSwitch";

/// The gear panel never showed.
///
/// English: "The champion's gear panel did not open. Is a champion picked?"
pub const GEAR_PANEL_DID_NOT_OPEN: &str = "backend.gearPanelDidNotOpen";

/// The game's Fitting Room is not unlocked on this account.
///
/// English: "This account can't use the Fitting Room yet"
pub const FITTING_ROOM_LOCKED: &str = "backend.fittingRoomLocked";

/// Turning the game's Fitting Room on did not take.
///
/// English: "The Fitting Room would not open"
pub const FITTING_ROOM_DID_NOT_OPEN: &str = "backend.fittingRoomDidNotOpen";

/// Turning the game's Fitting Room off did not take.
///
/// English: "The Fitting Room would not close"
pub const FITTING_ROOM_DID_NOT_CLOSE: &str = "backend.fittingRoomDidNotClose";

/// A try-on asked for an empty list of pieces.
///
/// English: "No gear to try on"
pub const TRY_ON_NOTHING: &str = "backend.tryOnNothing";

/// The game's champion screen never showed.
///
/// English: "The game would not open the champion screen"
pub const CHAMPION_SCREEN_DID_NOT_OPEN: &str = "backend.championScreenDidNotOpen";

/// The champion screen opened without a selected champion.
///
/// English: "The champion screen showed no champion"
pub const CHAMPION_SCREEN_EMPTY: &str = "backend.championScreenEmpty";

/// The game's preset manager would hide where a piece lands.
///
/// English: "The preset manager is still open in the game. Close it and try again."
pub const PRESET_MANAGER_OPEN: &str = "backend.presetManagerOpen";

/// A dungeon region's screen never showed. `region` is the SSOT key.
///
/// English: "The {region} dungeon screen did not open"
pub const DUNGEON_DID_NOT_OPEN: &str = "backend.dungeonDidNotOpen";

/// The game's picker never completed the team, so its start stays dead.
///
/// English: "The app couldn't fill the team in the game. Only {count} {count|one:champion|other:champions} got picked."
pub const TEAM_NOT_FILLED: &str = "backend.teamNotFilled";

/// Waiting for a battle's finish dialog timed out.
///
/// English: "The battle did not reach its end screen in time"
pub const BATTLE_NO_FINISH: &str = "backend.battleNoFinish";

/// Accepting a battle's result did not take.
///
/// English: "The result screen did not confirm"
pub const RESULT_ACCEPT_FAILED: &str = "backend.resultAcceptFailed";

/// The result screen's Edit team never brought the picker up.
///
/// English: "Edit team on the result screen did not open the game's team picker"
pub const EDIT_TEAM_NO_PICKER: &str = "backend.editTeamNoPicker";

/// The give-up ran but the battle went on, and no reason was known.
///
/// English: "Giving up did not stop the battle"
pub const GIVE_UP_FAILED: &str = "backend.giveUpFailed";

/// A give-up was asked for while no battle HUD was up. Nothing was pressed.
///
/// English: "No battle is running"
pub const GIVE_UP_NO_HUD: &str = "backend.giveUpNoHud";

/// The give-up was called, but the battle HUD stayed up for the whole wait.
/// The game may want its own confirmation.
///
/// English: "The battle still ran {seconds} {seconds|one:second|other:seconds} later"
pub const GIVE_UP_STILL_UP: &str = "backend.giveUpStillUp";

/// A result that may be discarded is showing; nothing is pressed on it.
///
/// English: "A quick battle's result is still on screen. Look at the game."
pub const RESULT_ON_SCREEN: &str = "backend.resultOnScreen";

/// Fielding a team from an empty list.
///
/// English: "No champions to put on the team"
pub const NO_CHAMPIONS_TO_FIELD: &str = "backend.noChampionsToField";

/// Tag Team fills its three teams in click order, so a champion the picker
/// would not take moves everyone behind them one place up.
///
/// English: "The game doesn't let you pick {count} of these champions, so the battle wasn't started. Without them the others would end up in the wrong team."
pub const TAG_TEAM_CANT_PICK: &str = "backend.tagTeamCantPick";

/// A Hydra start refused before it reaches the game: the game takes each
/// champion once per rotation, on every difficulty together.
///
/// English: "{count} of these champions already fought the Hydra this rotation"
pub const HYDRA_CHAMPIONS_USED: &str = "backend.hydraChampionsUsed";

/// A start the game answered with a message box that re-logs the account.
///
/// English: "The game refused the start and signed in again. Start again once it's back."
pub const START_REFUSED_RELOGGED: &str = "backend.startRefusedRelogged";

/// A start the game answered with a message box this app may not answer. `title` and `text` are the game's own words.
///
/// English: "The game refused the start: {title} {text}. Answer it in the game and start again."
pub const START_REFUSED: &str = "backend.startRefused";

/// Answering a message box when none is open.
///
/// English: "No message box is open in the game"
pub const MESSAGE_BOX_NONE: &str = "backend.messageBoxNone";

/// A message box answer that is on the forbidden list (report, support).
///
/// English: "This app never clicks {label} in the game"
pub const MESSAGE_BOX_FORBIDDEN: &str = "backend.messageBoxForbidden";

/// Switching the gear panel's tab did not take.
///
/// English: "The game would not switch the gear tab"
pub const GEAR_TAB_WOULD_NOT_SWITCH: &str = "backend.gearTabWouldNotSwitch";

/// The game greys its Sell button out on this screen.
///
/// English: "The game's Sell button can't be clicked here"
pub const SELL_BUTTON_DEAD: &str = "backend.sellButtonDead";

/// Entering the game's sell mode did not take.
///
/// English: "The game's sell screen would not open"
pub const SELL_MODE_WOULD_NOT_START: &str = "backend.sellModeWouldNotStart";

/// Leaving the game's sell mode did not take.
///
/// English: "The game's sell screen would not close"
pub const SELL_MODE_WOULD_NOT_END: &str = "backend.sellModeWouldNotEnd";

/// The gear panel's equipped filter did not take.
///
/// English: "The game would not show equipped gear"
pub const SELL_SHOW_EQUIPPED: &str = "backend.sellShowEquipped";

/// The gear panel's storage filter did not take.
///
/// English: "The game would not show storage gear beside equipped gear"
pub const SELL_SHOW_STORAGE: &str = "backend.sellShowStorage";

/// Opening a piece on the sell screen would tick it instead.
///
/// English: "The game's sell screen is open. A click there ticks the piece."
pub const SELL_MODE_ON: &str = "backend.sellModeOn";

/// A piece that is not in the open tab's list.
///
/// English: "That piece is not in this list. Inbox gear shows on the Inbox screen."
pub const PIECE_NOT_IN_TAB: &str = "backend.pieceNotInTab";

/// Opening a piece in the game did not take.
///
/// English: "The game did not open the piece"
pub const PIECE_DID_NOT_OPEN: &str = "backend.pieceDidNotOpen";

/// Upgrading a piece the game no longer holds.
///
/// English: "That piece is no longer in your gear"
pub const PIECE_GONE: &str = "backend.pieceGone";

/// The chat's API brain could not be reached. `error` is the HTTP client's reason.
///
/// English: "The model's API did not answer: {error}"
pub const AGENT_API_FAILED: &str = "backend.agentApiFailed";

/// A piece the sell round asked the game to tick stayed unticked.
///
/// English: "The game did not tick it"
pub const SELL_NOT_TICKED: &str = "backend.sellNotTicked";

/// A piece sent to the Fitting Room never showed there.
///
/// English: "The game did not put it in the Fitting Room"
pub const TRY_ON_NOT_PLACED: &str = "backend.tryOnNotPlaced";
