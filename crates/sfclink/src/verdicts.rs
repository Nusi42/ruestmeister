//! The last sellfile SFC uploaded, and what it says about each piece.
//!
//! The gear page's two SFC filters need a keep/sell answer per artifact, but
//! an answer is only as current as the gear it was computed against: a piece
//! upgraded after the upload would keep a stale verdict forever. So this
//! stores the SELLFILE, not just the verdicts, and re-evaluates whenever the
//! caller says the gear moved on.
//!
//! ## Keep, sell, and safeguarded
//!
//! The retained document is SFC's `.sfc` RECIPE document, judged by the
//! decision library (`crate::decide`). That is what makes the third
//! state answerable: a Safeguard decided to keep the piece, as SFC's own
//! preview shows it.
//!
//! The compiled `.hsf` is deliberately not accepted. It is the FLATTENED
//! output of SFC's generator and `cleanHsfForExport` strips the
//! `__source: "safeguards"` marker, so on that route a rescued piece is
//! indistinguishable from an ordinary keep (`crate::decide` has the
//! measure). The capability we announce
//! (`CAP_SFC_DOCUMENT`) is what makes SFC send the document instead.
//!
//! ## One sellfile PER ACCOUNT
//!
//! SFC keeps a workspace per account and the rules differ between them, so a
//! sellfile is only ever an answer about the account it was built for. It is
//! therefore retained per account — `sfc_<playerId>.json`, one file each —
//! and a read asks for the account on screen.
//!
//! A single shared slot was the earlier design, and the filename was the bug:
//! every export overwrote the previous one whatever
//! account it was for, so with more than one account only the most recent
//! export existed. The stamp could still refuse to judge the wrong account's
//! gear, which kept the answers HONEST, but switching accounts then disarmed
//! the Gear filters until the user exported again — for a file the app had
//! already been given. Keyed by account, switching just works.

use crate::apply::{SellPreview, Verdict};
use appconfig::now_ms;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

/// The account key for a sellfile SFC sent WITHOUT a `playerId` stamp (its
/// account not bound yet). Such a file judges whatever account is on screen,
/// so it needs a slot of its own rather than displacing a stamped one.
const UNSTAMPED: &str = "unstamped";

/// The file a given account's sellfile is retained in.
///
/// The account id is part of the NAME, so the folder is self-describing and
/// one account's export can never overwrite another's. Ids come from the
/// game (`um12345678`), but the name is sanitized regardless — a stamp is
/// remote input, and it must never be able to climb out of the folder.
fn file_for(dir: &Path, account: Option<&str>) -> PathBuf {
    let raw = account.unwrap_or(UNSTAMPED);
    let safe: String = raw
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect();
    // An empty or all-punctuation stamp would otherwise name the file after
    // nothing at all.
    let safe = if safe.is_empty() { UNSTAMPED.to_owned() } else { safe };
    dir.join(format!("sfc_{safe}.json"))
}

/// What the sellfile decided for ONE piece.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PieceVerdict {
    pub id: i64,
    /// True when the sellfile keeps the piece.
    pub keep: bool,
    /// The name of the rule that decided it (`RecipeName`), when it has one.
    /// Absent for an unnamed rule — the field is optional in the format and
    /// real exports often leave it blank — and for a piece no rule matched.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rule: Option<String>,
    /// Whether a rule matched at all. An unmatched piece is KEPT (never sell
    /// what the sellfile didn't call out) but kept by default rather than by
    /// decision — the screen says so, because a gap in the sellfile is worth
    /// seeing.
    pub matched: bool,
    /// Kept, and a safeguard decided it: a rule would have sold it, no rule
    /// named it, or the only rule keeping it is marked `IgnoredBySafeguards`.
    ///
    /// A THIRD state, not a flavour of keep: the same test as SFC's preview
    /// (`isMatchKeptBySafeguard`); only the decision library can say so.
    pub safeguarded: bool,
}

/// A sellfile plus the verdicts it produced, as of one gear read.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SfcVerdicts {
    /// The uploaded file's name, for display ("from Recipes_2026-09-11.sfc").
    pub file_name: String,
    /// How many rules that file carries, so the screen can show WHICH
    /// sellfile is judging rather than only its name.
    pub rule_count: usize,
    /// When SFC handed us this sellfile (epoch ms) — the moment of RECEIPT,
    /// not of evaluation, so a re-run against newer gear never makes an old
    /// sellfile look fresh. Persisted, so it survives a restart.
    ///
    /// This is what the Gear screen shows: "is what I am looking at current?"
    /// is the question a sellfile raises, and a file NAME cannot answer it.
    /// 0 for a retained file written before the
    /// timestamp existed — the screen shows nothing rather than 1970.
    pub received_ms: i64,
    /// One entry per piece the sellfile was evaluated against. A piece that
    /// is ABSENT has no verdict — gear acquired since the upload — which the
    /// UI must not fold into "keep": that would dress a guess as an answer.
    pub items: Vec<PieceVerdict>,
}

/// Shared holder for the last upload. Cloned into the WebSocket server (which
/// writes it) and the Tauri command layer (which reads it).
///
/// PERSISTED to disk, because the sellfile is not ours to reproduce: SFC
/// pushes it when the user exports, and nothing here can ask for it again.
/// Held only in memory, every app restart silently disarmed the Gear
/// screen's keep/sell filters until the user happened to export once more
/// — and "export again" is a strange thing to
/// demand for a file we were already given.
#[derive(Clone, Default)]
pub struct VerdictStore {
    /// One retained sellfile per account, keyed by its `playerId` stamp
    /// (`UNSTAMPED` for a file SFC sent without one), read off the shelf
    /// the first time its account is asked for.
    slots: Arc<Mutex<Slots>>,
    /// Where the retained sellfiles are kept between runs ([`SellfileShelf`]).
    /// `None` leaves the store memory-only, which is what the tests want.
    /// Shared by every clone, so a shelf attached once serves them all.
    shelf: Arc<Mutex<Option<Arc<dyn SellfileShelf>>>>,
    /// Held for the duration of one account's evaluation, so concurrent
    /// readers of the same account produce ONE decision instead of N.
    ///
    /// The Gear page and the optimizer's pool inspector each ask
    /// independently, and a push or a sync can bump the epoch while an
    /// evaluation is already running — every one of those is two callers
    /// wanting the identical answer, and judging a full vault takes ~1.6 s of
    /// a blocking thread. The loser of the race waits here and then finds the
    /// winner's answer banked, which is why this is a plain mutex rather than
    /// a map of result channels: the work is identical, so there is nothing to
    /// hand over that re-reading the slot does not already give.
    ///
    /// Separate from `slots` on purpose — `slots` must stay lockable while an
    /// evaluation runs (the socket keeps taking uploads), so the long hold
    /// cannot live there.
    ///
    /// Entries are never removed, which is deliberate rather than a leak: the
    /// key space is the accounts this install has sellfiles for (plus
    /// `UNSTAMPED`), so it is bounded by the same handful of slots `slots`
    /// holds. Reaping one would need the reaper to prove nobody is about to
    /// take it — the exact race the gate exists to prevent — for an empty
    /// mutex per account.
    judging: Arc<Mutex<HashMap<String, Arc<Mutex<()>>>>>,
}

/// The held sellfiles, and which accounts the shelf was already asked for
/// (an account with none is asked once, not on every read).
#[derive(Default)]
struct Slots {
    held: HashMap<String, Stored>,
    asked: HashSet<String>,
    /// Every account was read (a read naming no account wants them all).
    all: bool,
}

/// Where retained sellfiles are kept between runs. The store hands over each
/// one as the JSON it keeps and takes it back whole, so the shelf decides
/// only WHERE — a folder ([`DirShelf`]) or the app's account store.
pub trait SellfileShelf: Send + Sync {
    /// One account's retained sellfile (`None`: the unstamped one), as the
    /// JSON `save` was given.
    fn load(&self, account: Option<&str>) -> Option<String>;
    /// Every retained sellfile — only for a read that names no account.
    fn load_all(&self) -> Vec<String>;
    /// Keeps one account's sellfile; `account` is `None` for one SFC sent
    /// without a `playerId` stamp. Best-effort: a sellfile that cannot be
    /// kept still works for this run.
    fn save(&self, account: Option<&str>, json: &str);
}

/// A folder of `sfc_<account>.json` files.
pub struct DirShelf(pub PathBuf);

impl DirShelf {
    /// Every `sfc_*.json` in the folder, as (path, text).
    pub fn files(&self) -> Vec<(PathBuf, String)> {
        let Ok(entries) = std::fs::read_dir(&self.0) else { return Vec::new() };
        entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with("sfc_") && n.ends_with(".json"))
            })
            .filter_map(|p| std::fs::read_to_string(&p).ok().map(|t| (p, t)))
            .collect()
    }
}

impl SellfileShelf for DirShelf {
    fn load(&self, account: Option<&str>) -> Option<String> {
        std::fs::read_to_string(file_for(&self.0, account)).ok()
    }

    fn load_all(&self) -> Vec<String> {
        self.files().into_iter().map(|(_, t)| t).collect()
    }

    fn save(&self, account: Option<&str>, json: &str) {
        // ATOMIC: the sellfile is SFC's to give and cannot be asked for
        // again, so a write torn by a crash must not cost the copy that was
        // already there. The folder is made by the first write that finds it
        // missing.
        if let Err(e) = appconfig::write_atomic(&file_for(&self.0, account), json.as_bytes()) {
            log::warn!("SFC: could not retain the sellfile: {e}");
        }
    }
}

/// The account a retained sellfile's JSON is stamped for, if it reads.
#[must_use]
pub fn stamp_of(json: &str) -> Option<String> {
    serde_json::from_str::<Saved>(json).ok()?.player_id
}

/// The retained sellfile as it sits on disk. Deliberately small and
/// self-describing: the VERDICTS are not saved, only the inputs that
/// reproduce them — gear moves between runs, so a cached verdict would be
/// stale on arrival while a re-evaluation is always current.
#[derive(serde::Serialize, serde::Deserialize)]
struct Saved {
    file_name: String,
    /// The `.sfc` document's text.
    ///
    /// The wire spelling IS the live identifier, so this is named for what it
    /// holds. A file left by a build that retained a compiled `.hsf` carries
    /// the old `hsf` key, has no `document`, and so fails to decode — which
    /// reads as "nothing retained", the same honest state as no upload, and
    /// the next export replaces it.
    document: String,
    /// The account the sellfile was built for (SFC's `playerId` stamp);
    /// absent when the SFC account was not bound to one.
    #[serde(default)]
    player_id: Option<String>,
    /// When SFC handed it to us (epoch ms). Saved, because "how old is this
    /// sellfile" must survive a restart — recomputed from the file's mtime it
    /// would be a copy's date, not the export's.
    #[serde(default)]
    received_ms: i64,
    /// How many rules the file carries — saved so a restart reads an integer
    /// instead of parsing every retained sellfile on the boot path for one
    /// number.
    #[serde(default)]
    rule_count: usize,
}

/// The retained sellfile and its most recent evaluation.
struct Stored {
    file_name: String,
    /// Whose gear the sellfile judges — see `Saved::player_id`.
    player_id: Option<String>,
    /// Kept so the verdicts can be recomputed against newer gear without
    /// asking SFC to upload again.
    document: String,
    /// When it arrived — carried separately from `verdicts` so a refresh
    /// rebuilds the verdicts around it rather than restamping them.
    received_ms: i64,
    verdicts: SfcVerdicts,
    /// The gear tag the held `verdicts` were computed against — the caller's
    /// own content marker for the vault it judged (this store never looks at
    /// gear itself). 0 means "not known", which reads as stale: the
    /// conservative direction, since a wrong reuse would show a keep/sell
    /// answer about gear the user no longer has.
    ///
    /// This is what makes the banked verdicts reusable at all. Without it
    /// "the gear moved" is indistinguishable from "nothing happened", so
    /// every read had to re-decide ~8,000 pieces. The module header's rule
    /// still holds — a verdict is only as current as the gear behind it —
    /// and this records exactly enough to know when that is still true.
    gear_tag: i64,
}

impl VerdictStore {
    /// A memory-only store (tests, and any caller with nowhere to write).
    pub fn new() -> Self {
        Self::default()
    }

    /// A store backed by `dir`, reading each account's retained sellfile
    /// that a previous run left there when that account is first asked for.
    ///
    /// A missing or unreadable file is simply "nothing retained" for that
    /// account — the filters then read as "no sellfile yet", which is honest
    /// and needs no error path. Sellfiles are re-evaluated lazily on the
    /// first read, so loading costs no game access at startup.
    pub fn with_dir(dir: PathBuf) -> Self {
        let store = Self::new();
        store.attach(Arc::new(DirShelf(dir)));
        store
    }

    /// Keeps the retained sellfiles on `shelf` from now on; each account's
    /// is read off it when first asked for. Every clone of this store shares it.
    pub fn attach(&self, shelf: Arc<dyn SellfileShelf>) {
        *self.shelf.lock().unwrap() = Some(shelf);
        self.reload();
    }

    /// Drops what is held, so each account's sellfile is read off the shelf
    /// again on its next read — after a restore brought other ones. Verdicts
    /// are recomputed on the next read. A memory-only store keeps its own.
    pub fn reload(&self) {
        if self.shelf.lock().unwrap().is_none() {
            return;
        }
        *self.slots.lock().unwrap_or_else(|e| e.into_inner()) = Slots::default();
    }

    /// Reads off the shelf what `account`'s read needs and is not held yet:
    /// its own sellfile and the unstamped one, or every one for no account.
    ///
    /// The account is taken from each sellfile's own stamp, not from where it
    /// was kept: that is what the file actually claims. One that cannot be
    /// read, or claims another account, is skipped rather than guessed at.
    fn fill(&self, slots: &mut Slots, account: Option<&str>) {
        if slots.all {
            return;
        }
        let Some(shelf) = self.shelf.lock().unwrap().clone() else { return };
        let keep = |slots: &mut Slots, s: Stored| {
            slots.held.entry(key_of(s.player_id.as_deref())).or_insert(s);
        };
        if account.is_none() {
            for s in shelf.load_all().iter().filter_map(|json| Self::load(json)) {
                keep(slots, s);
            }
            slots.all = true;
            return;
        }
        for want in [account, None] {
            if !slots.asked.insert(key_of(want)) {
                continue;
            }
            let found = shelf.load(want).and_then(|json| Self::load(&json));
            if let Some(s) = found.filter(|s| s.player_id.as_deref() == want) {
                keep(slots, s);
            }
        }
    }

    /// Reads one retained sellfile, or `None` when there is nothing usable.
    fn load(text: &str) -> Option<Stored> {
        let saved: Saved = serde_json::from_str(text).ok()?;
        // Verdicts start EMPTY: they are recomputed against current gear on
        // the first read, never restored from a previous run's snapshot.
        let rule_count = saved.rule_count;
        Some(Stored {
            file_name: saved.file_name.clone(),
            player_id: saved.player_id,
            document: saved.document,
            received_ms: saved.received_ms,
            // The rule count is a property of the FILE, not of any gear read,
            // so it is known here — before the first re-evaluation fills the
            // items in. Left at 0 it would read as "an empty sellfile" for
            // the whole first render after a restart.
            verdicts: SfcVerdicts {
                file_name: saved.file_name,
                rule_count,
                received_ms: saved.received_ms,
                items: Vec::new(),
            },
            // No gear was judged to produce those empty items, so nothing may
            // be reused: 0 never matches a real tag and the first read decides.
            gear_tag: 0,
        })
    }

    /// Writes one account's retained sellfile so the next run starts armed.
    fn save(
        &self,
        file_name: &str,
        document: &str,
        player_id: Option<&str>,
        received_ms: i64,
        rule_count: usize,
    ) {
        let Some(shelf) = self.shelf.lock().unwrap().clone() else { return };
        let saved = Saved {
            file_name: file_name.to_owned(),
            document: document.to_owned(),
            player_id: player_id.map(str::to_owned),
            received_ms,
            rule_count,
        };
        // Best-effort: a sellfile we cannot persist still works for THIS run,
        // so a failed write warns rather than failing the upload.
        match serde_json::to_string(&saved) {
            Ok(json) => shelf.save(player_id, &json),
            Err(e) => log::warn!("SFC: could not encode the sellfile: {e}"),
        }
    }

    /// Records an upload and its evaluation, and PERSISTS the sellfile.
    /// `player_id` is the account it was built for — every SFC request is
    /// stamped with one once its account is bound — and it is what the
    /// sellfile is FILED under, so one account's export never displaces
    /// another's.
    pub fn set(
        &self,
        file_name: String,
        document: String,
        player_id: Option<String>,
        preview: &SellPreview,
        gear_tag: i64,
    ) {
        // Stamped ONCE here — this is the moment of receipt, and disk and
        // memory must agree on it.
        let received_ms = now_ms();
        // The PLAIN rule count, off the file itself — a disabled rule is still
        // a rule in the file — parsed once here at upload, never again: it is
        // saved beside the file so a restart reads an integer.
        // A `.sfc` is a RECIPE document, not a rule list: its rules are
        // GENERATED (and safeguard rules minted per artifact), so the only
        // meaningful count is the one the evaluation actually produced.
        let rule_count = preview.rule_count;
        let mut verdicts = verdicts_of(&file_name, preview, received_ms);
        verdicts.rule_count = rule_count;
        self.save(&file_name, &document, player_id.as_deref(), received_ms, rule_count);
        self.store(file_name, document, player_id, received_ms, verdicts, gear_tag);
    }

    /// Puts a sellfile and its verdicts in its account's slot WITHOUT
    /// touching disk.
    ///
    /// The write belongs to `set` alone, which is the upload path: `refresh`
    /// re-evaluates the very sellfile it just read back out of this store, so
    /// persisting there would rewrite a byte-identical file on every read of
    /// the Gear screen.
    fn store(
        &self,
        file_name: String,
        document: String,
        player_id: Option<String>,
        received_ms: i64,
        verdicts: SfcVerdicts,
        gear_tag: i64,
    ) {
        // A poisoned lock means another thread panicked mid-update; the stale
        // verdicts behind it are worth less than staying up, so take the data
        // and carry on rather than propagating the panic into the socket task.
        let mut slots = self.slots.lock().unwrap_or_else(|e| e.into_inner());
        let key = key_of(player_id.as_deref());
        slots.asked.insert(key.clone());
        slots.held.insert(
            key,
            Stored { file_name, player_id, document, received_ms, verdicts, gear_tag },
        );
    }

    /// The slot that answers for `account`: its own sellfile or an UNSTAMPED
    /// one (SFC's account not bound yet — such a file judges whatever is on
    /// screen), whichever arrived LAST. The export the user just made is the
    /// one they mean, bound or not — an older stamped file that always won
    /// made a fresh export from an unbound workspace look like a no-op. With
    /// no account named (the store's local placeholder), the newest of all.
    ///
    /// A TIE goes to the account's own file. Receipt times are epoch ms and
    /// two uploads can land inside one millisecond, so "whichever arrived
    /// last" has to say what happens when neither did: the file built FOR
    /// this account is the more specific answer, and the unstamped one is
    /// only ever the fallback.
    ///
    /// This lookup REPLACED a stamped-vs-shown comparison that rejected a
    /// mismatch: with one sellfile per account there is nothing to reject,
    /// because the wrong account's file is simply not the one found.
    fn slot_for<T>(&self, account: Option<&str>, f: impl Fn(&Stored) -> T) -> Option<T> {
        let mut slots = self.slots.lock().unwrap_or_else(|e| e.into_inner());
        self.fill(&mut slots, account);
        let slots = &slots.held;
        // Paired with whether the slot is the account's OWN, which breaks a
        // same-millisecond tie in its favour.
        let candidates: Vec<(&Stored, bool)> = match account {
            Some(a) => [(slots.get(a), true), (slots.get(UNSTAMPED), false)]
                .into_iter()
                .filter_map(|(s, own)| s.map(|s| (s, own)))
                .collect(),
            None => slots.values().map(|s| (s, false)).collect(),
        };
        candidates.into_iter().max_by_key(|(s, own)| (s.received_ms, *own)).map(|(s, _)| f(s))
    }

    /// Whether `account` has a sellfile to be judged by at all — without
    /// cloning the file to find out.
    pub fn has(&self, account: Option<&str>) -> bool {
        self.slot_for(account, |_| ()).is_some()
    }

    /// The current verdicts for `account`, or `None` when it has no sellfile.
    pub fn get(&self, account: Option<&str>) -> Option<SfcVerdicts> {
        self.slot_for(account, |s| s.verdicts.clone())
    }

    /// The retained `.sfc` document for `account`, for re-evaluating against
    /// fresh gear. `None` when that account has nothing retained.
    pub fn document(&self, account: Option<&str>) -> Option<(String, String)> {
        self.slot_for(account, |s| (s.file_name.clone(), s.document.clone()))
    }

    /// Re-runs `account`'s retained document and stores the result. Returns
    /// `None` when that account has nothing retained.
    ///
    /// Does NOT re-persist: the document it evaluates is the one already on
    /// disk, so a write here would only rewrite identical bytes.
    ///
    /// `judge` is the evaluation itself — the decision library, plus the gear
    /// and champion rows it needs. It is a parameter rather than a field so
    /// this stays a STORE: it holds the document and the answer, and knows
    /// nothing about libraries or bridges.
    ///
    /// `gear_tag` marks the gear `judge` will read, and is recorded beside the
    /// answer so `verdicts_for` can tell a later read whether re-judging is
    /// needed. Pass 0 when the caller cannot name the gear: the answer is then
    /// never reused.
    ///
    /// PRIVATE on purpose: `verdicts_for` is the one way in, because it is
    /// where the reuse rule and the per-account judging gate live. A caller
    /// reaching this directly would skip both — judging a vault that was
    /// already judged, and racing another reader through the same 1.6 s.
    fn refresh(
        &self,
        account: Option<&str>,
        gear_tag: i64,
        judge: impl FnOnce(&str) -> Result<SellPreview, String>,
    ) -> Option<Result<SfcVerdicts, String>> {
        // One lock for all five: read separately, an upload landing in
        // between would pair one document with another's account stamp — and
        // the known rule count is read HERE for the same reason. It belongs to
        // the document being judged, so taking it after the evaluation (which
        // is where it used to be read, ~1.6 s later, while the socket keeps
        // taking uploads) could graft a newly arrived sellfile's count onto
        // this one's verdicts.
        let (file_name, document, player_id, received_ms, known_rules) =
            self.slot_for(account, |s| {
                (
                    s.file_name.clone(),
                    s.document.clone(),
                    s.player_id.clone(),
                    s.received_ms,
                    s.verdicts.rule_count,
                )
            })?;
        Some(match judge(&document) {
            Ok(preview) => {
                // The ORIGINAL receipt time, never `now`: re-running an old
                // document against newer gear must not make it look fresh.
                let mut verdicts = verdicts_of(&file_name, &preview, received_ms);
                // The rule count comes from the evaluation, so a refresh that
                // produced none must not blank a count already known.
                if verdicts.rule_count == 0 {
                    verdicts.rule_count = known_rules;
                }
                self.store(file_name, document, player_id, received_ms, verdicts.clone(), gear_tag);
                Ok(verdicts)
            }
            Err(e) => Err(e),
        })
    }

    /// `account`'s verdicts for the gear `gear_tag` names — banked if they
    /// already describe exactly that gear, freshly judged otherwise.
    ///
    /// The ONE place the reuse rule lives, so no call site re-derives it and
    /// none can get it half-right. Judging a full vault costs ~1.6 s, and the
    /// Gear screen re-asks on every sync epoch and every mount, so the common
    /// case — nothing moved since the last answer — must not pay it. The rule
    /// from the module header is unchanged: a verdict is only as current as
    /// the gear behind it, and reuse happens ONLY on an exact tag match.
    ///
    /// A 0 tag (the caller cannot name the gear, or a restart restored a
    /// document whose items were deliberately left empty) never matches, so
    /// it always judges — stale answers are the one outcome worth spending
    /// the 1.6 s to avoid.
    /// Concurrent callers who all miss produce ONE evaluation: the first takes
    /// this account's judging lock, the rest wait on it and then find the
    /// answer banked (see `judging`).
    pub fn verdicts_for(
        &self,
        account: Option<&str>,
        gear_tag: i64,
        judge: impl FnOnce(&str) -> Result<SellPreview, String>,
    ) -> Option<Result<SfcVerdicts, String>> {
        // The cheap path first, holding no lock but `slots`: an answer already
        // about this gear needs no coordination at all.
        if let Some(verdicts) = self.banked(account, gear_tag)? {
            return Some(Ok(verdicts));
        }
        // A miss. Serialize this account's evaluations so a second caller waits
        // for the first rather than repeating ~1.6 s of identical work. Keyed
        // per account: two accounts have nothing to share and must not queue
        // behind each other.
        let gate = {
            let mut judging = self.judging.lock().unwrap_or_else(|e| e.into_inner());
            Arc::clone(judging.entry(key_of(account)).or_default())
        };
        let _judging = gate.lock().unwrap_or_else(|e| e.into_inner());
        // Re-check under the gate. A caller that waited is here BECAUSE the
        // winner was judging, so this is the hit that makes coalescing pay —
        // and it is also what keeps this correct rather than merely faster: the
        // winner may have banked a different tag (a push landed meanwhile), in
        // which case this still judges instead of trusting the wait.
        if let Some(verdicts) = self.banked(account, gear_tag)? {
            return Some(Ok(verdicts));
        }
        self.refresh(account, gear_tag, judge)
    }

    /// The banked verdicts when they already describe the gear `gear_tag`
    /// names, else `None`. `None` for the whole call when the account has no
    /// sellfile at all, which is what the `?` in `verdicts_for` propagates.
    ///
    /// Non-empty `items` is part of the test, not a detail: a slot restored
    /// from disk carries a matching-looking tag possibility with no evaluation
    /// behind it, and reusing that would answer "this sellfile covers nothing".
    fn banked(&self, account: Option<&str>, gear_tag: i64) -> Option<Option<SfcVerdicts>> {
        self.slot_for(account, |s| {
            (s.gear_tag != 0 && s.gear_tag == gear_tag && !s.verdicts.items.is_empty())
                .then(|| s.verdicts.clone())
        })
    }
}

/// The map key a `playerId` stamp files under.
fn key_of(player_id: Option<&str>) -> String {
    player_id.unwrap_or(UNSTAMPED).to_owned()
}

/// One evaluation, in the shape the UI reads. The `.hsf` itself is not part
/// of it: verdicts are recomputed against current gear, never restored.
fn verdicts_of(file_name: &str, preview: &SellPreview, received_ms: i64) -> SfcVerdicts {
    SfcVerdicts {
        file_name: file_name.to_owned(),
        rule_count: preview.rule_count,
        received_ms,
        items: preview
            .items
            .iter()
            .map(|i| PieceVerdict {
                id: i.id,
                keep: i.verdict == Verdict::Keep,
                rule: i.rule.clone(),
                matched: i.matched,
                safeguarded: i.safeguarded,
            })
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apply::{ItemVerdict, SellPreview};

    fn preview(items: Vec<(i64, Verdict)>) -> SellPreview {
        let items: Vec<ItemVerdict> = items
            .into_iter()
            .map(|(id, verdict)| ItemVerdict {
                id,
                rule: None,
                safeguarded: false,
                matched: true,
                slot: 1,
                set: 1,
                rank: 6,
                rarity: 5,
                locked: false,
                verdict,
            })
            .collect();
        SellPreview {
            total: items.len(),
            sell: items.iter().filter(|i| i.verdict == Verdict::Sell).count(),
            keep: items.iter().filter(|i| i.verdict == Verdict::Keep).count(),
            rule_count: 0,
            locked_conflicts: 0,
            items,
        }
    }

    // An empty store reports nothing rather than an empty verdict set — the
    // UI must distinguish "SFC never uploaded" from "SFC sells nothing".
    #[test]
    fn empty_store_has_no_verdicts() {
        assert!(VerdictStore::new().get(None).is_none());
    }

    /// Ids carrying one verdict, for the assertions below.
    /// A stand-in for the decision library.
    ///
    /// These tests are about the STORE — what it retains, whose account it
    /// answers for, what survives a restart — so the judge only has to be
    /// deterministic and to prove the retained DOCUMENT is what reached it.
    /// It reads a toy document `{"sell":[ids…]}` and sells exactly those.
    fn judge(document: &str) -> Result<SellPreview, String> {
        #[derive(serde::Deserialize)]
        struct Toy {
            #[serde(default)]
            sell: Vec<i64>,
            #[serde(default)]
            keep: Vec<i64>,
        }
        let toy: Toy = serde_json::from_str(document).map_err(|e| e.to_string())?;
        let mut items: Vec<(i64, Verdict)> =
            toy.sell.iter().map(|id| (*id, Verdict::Sell)).collect();
        items.extend(toy.keep.iter().map(|id| (*id, Verdict::Keep)));
        let mut p = preview(items);
        // A real document generates rules; a count of 0 would read as "an
        // empty sellfile" and trip the refresh's own fallback.
        p.rule_count = 1;
        Ok(p)
    }

    fn ids(v: &SfcVerdicts, keep: bool) -> Vec<i64> {
        v.items.iter().filter(|i| i.keep == keep).map(|i| i.id).collect()
    }

    #[test]
    fn set_records_a_verdict_per_piece() {
        let store = VerdictStore::new();
        store.set(
            "s.sfc".into(),
            "{}".into(),
            None,
            &preview(vec![(1, Verdict::Sell), (2, Verdict::Keep), (3, Verdict::Sell)]),
            0,
        );
        let v = store.get(None).expect("stored");
        assert_eq!(v.file_name, "s.sfc");
        assert_eq!(ids(&v, false), vec![1, 3]);
        assert_eq!(ids(&v, true), vec![2]);
    }

    // A second upload replaces the first outright — verdicts from a
    // superseded sellfile must never linger.
    #[test]
    fn later_upload_replaces_earlier() {
        let store = VerdictStore::new();
        store.set("a.sfc".into(), "{}".into(), None, &preview(vec![(1, Verdict::Sell)]), 0);
        store.set("b.sfc".into(), "{}".into(), None, &preview(vec![(1, Verdict::Keep)]), 0);
        let v = store.get(None).expect("stored");
        assert_eq!(v.file_name, "b.sfc");
        assert!(ids(&v, false).is_empty(), "the old sell verdict is gone");
        assert_eq!(ids(&v, true), vec![1]);
    }

    // Refresh re-evaluates the RETAINED sellfile, so gear that changed since
    // the upload gets a current answer without SFC uploading again.
    #[test]
    fn refresh_reevaluates_retained_sellfile() {
        let store = VerdictStore::new();
        // A document that sells piece 1 and keeps piece 2.
        let doc = r#"{"sell":[1],"keep":[2]}"#;
        store.set("s.sfc".into(), doc.into(), None, &preview(vec![]), 0);

        let refreshed =
            store.refresh(None, 0, judge).expect("a sellfile is stored").expect("evaluates");
        assert_eq!(ids(&refreshed, false), vec![1], "the document's sell piece sells");
        assert_eq!(ids(&refreshed, true), vec![2], "the other is kept");
    }

    // ---- verdicts_for: the reuse rule ----
    //
    // Judging a full vault costs ~1.6 s and the Gear screen re-asks on every
    // sync epoch and every mount, so these pin BOTH directions: the common
    // no-op must not pay it, and anything that could have changed the answer
    // must re-judge. A counting judge makes "did it actually run?" observable
    // rather than inferred from the verdicts.
    fn counting_judge(
        runs: &std::cell::Cell<usize>,
    ) -> impl Fn(&str) -> Result<SellPreview, String> + '_ {
        move |document: &str| {
            runs.set(runs.get() + 1);
            judge(document)
        }
    }

    #[test]
    fn a_matching_gear_tag_reuses_the_banked_verdicts() {
        let store = VerdictStore::new();
        let doc = r#"{"sell":[1],"keep":[2]}"#;
        store.set("s.sfc".into(), doc.into(), None, &preview(vec![]), 0);
        let runs = std::cell::Cell::new(0);

        // First read has nothing banked for tag 7, so it judges and records it.
        let first = store
            .verdicts_for(None, 7, counting_judge(&runs))
            .expect("a sellfile is stored")
            .expect("evaluates");
        assert_eq!(runs.get(), 1, "the first read must judge");

        // Same gear: the answer is already about exactly this vault.
        let second = store
            .verdicts_for(None, 7, counting_judge(&runs))
            .expect("a sellfile is stored")
            .expect("evaluates");
        assert_eq!(runs.get(), 1, "an unchanged vault must NOT be re-judged");
        assert_eq!(ids(&second, false), ids(&first, false), "and the answer is the same one");
        assert_eq!(ids(&second, true), ids(&first, true));
    }

    #[test]
    fn a_moved_gear_tag_rejudges() {
        let store = VerdictStore::new();
        let doc = r#"{"sell":[1],"keep":[2]}"#;
        store.set("s.sfc".into(), doc.into(), None, &preview(vec![]), 0);
        let runs = std::cell::Cell::new(0);

        store.verdicts_for(None, 7, counting_judge(&runs)).expect("stored").expect("evaluates");
        store.verdicts_for(None, 8, counting_judge(&runs)).expect("stored").expect("evaluates");
        assert_eq!(runs.get(), 2, "gear that moved must be re-judged");

        // And the NEW tag is what is now banked: reading 8 again is free while
        // returning to 7 is not.
        store.verdicts_for(None, 8, counting_judge(&runs)).expect("stored").expect("evaluates");
        assert_eq!(runs.get(), 2, "the newest tag is the one banked");
    }

    // 0 means "the caller cannot name this gear" — a live bridge read, or an
    // upload from the socket crate, which has no access to the app's store. It
    // must never match, or every unnameable read would serve the previous one's
    // answer about gear that has since moved.
    #[test]
    fn a_zero_gear_tag_never_reuses() {
        let store = VerdictStore::new();
        let doc = r#"{"sell":[1],"keep":[2]}"#;
        store.set("s.sfc".into(), doc.into(), None, &preview(vec![]), 0);
        let runs = std::cell::Cell::new(0);

        for expected in 1..=3 {
            store.verdicts_for(None, 0, counting_judge(&runs)).expect("stored").expect("evaluates");
            assert_eq!(runs.get(), expected, "an unnameable vault is judged every time");
        }
    }

    // A restart restores the document with its items deliberately EMPTY (see
    // `load`). Were a tag alone enough to reuse, the first read after a restart
    // would answer "this sellfile covers nothing" for the whole first render.
    #[test]
    fn a_restored_document_is_judged_even_if_the_tag_matches() {
        let dir = temp_dir("reuse-after-restart");
        {
            let store = VerdictStore::with_dir(dir.clone());
            store.set(
                "s.sfc".into(),
                r#"{"sell":[1],"keep":[2]}"#.into(),
                Some("um1".into()),
                &preview(vec![]),
                7,
            );
        }
        let reopened = VerdictStore::with_dir(dir);
        let runs = std::cell::Cell::new(0);
        let v = reopened
            .verdicts_for(Some("um1"), 7, counting_judge(&runs))
            .expect("the sellfile was retained")
            .expect("evaluates");
        assert_eq!(runs.get(), 1, "empty restored items are not an answer to reuse");
        assert_eq!(ids(&v, false), vec![1], "and the verdicts are real");
    }

    // Concurrent MISSES coalesce into one evaluation.
    //
    // The Gear page and the optimizer's pool inspector ask independently, and
    // both can miss on the same epoch — before this they each spent ~1.6 s of a
    // blocking thread computing the identical answer. The judge here blocks
    // until both threads are inside `verdicts_for`, so the test fails if the
    // gate is missing rather than merely racing: without it the second caller
    // reaches the judge too and the count is 2.
    #[test]
    fn concurrent_readers_judge_once() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use std::sync::Barrier;

        let store = VerdictStore::new();
        store.set("s.sfc".into(), r#"{"sell":[1],"keep":[2]}"#.into(), None, &preview(vec![]), 0);

        let runs = Arc::new(AtomicUsize::new(0));
        // Both threads must be past the first bank check before either judges,
        // or the winner could finish so early that the loser's cheap path hits
        // and the gate is never exercised.
        let entered = Arc::new(Barrier::new(2));

        let threads: Vec<_> = (0..2)
            .map(|_| {
                let store = store.clone();
                let runs = Arc::clone(&runs);
                let entered = Arc::clone(&entered);
                std::thread::spawn(move || {
                    entered.wait();
                    store
                        .verdicts_for(None, 7, |document| {
                            runs.fetch_add(1, Ordering::SeqCst);
                            // Hold the gate long enough that a missing one is
                            // a certainty, not a coin flip.
                            std::thread::sleep(std::time::Duration::from_millis(150));
                            judge(document)
                        })
                        .expect("a sellfile is stored")
                        .expect("evaluates")
                })
            })
            .collect();

        let answers: Vec<SfcVerdicts> =
            threads.into_iter().map(|t| t.join().expect("no panic")).collect();

        assert_eq!(runs.load(Ordering::SeqCst), 1, "two concurrent readers must judge ONCE");
        // And the waiter gets the same answer, not an empty one.
        for a in &answers {
            assert_eq!(ids(a, false), vec![1], "both callers see the sell verdict");
            assert_eq!(ids(a, true), vec![2]);
        }
    }

    // Two ACCOUNTS must not queue behind each other: their evaluations share
    // nothing, so a per-store gate would make one account's 1.6 s the other's
    // latency too.
    #[test]
    fn a_second_account_does_not_wait_on_the_first() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use std::sync::Barrier;

        let store = VerdictStore::new();
        let doc = r#"{"sell":[1],"keep":[2]}"#;
        store.set("a.sfc".into(), doc.into(), Some("um1".into()), &preview(vec![]), 0);
        store.set("b.sfc".into(), doc.into(), Some("um2".into()), &preview(vec![]), 0);

        let runs = Arc::new(AtomicUsize::new(0));
        // Each thread judges a DIFFERENT account and waits for the other to be
        // judging too. A shared gate would deadlock this barrier; per-account
        // gates let both proceed.
        let both = Arc::new(Barrier::new(2));

        let threads: Vec<_> = ["um1", "um2"]
            .into_iter()
            .map(|id| {
                let store = store.clone();
                let runs = Arc::clone(&runs);
                let both = Arc::clone(&both);
                std::thread::spawn(move || {
                    store
                        .verdicts_for(Some(id), 7, |document| {
                            runs.fetch_add(1, Ordering::SeqCst);
                            both.wait();
                            judge(document)
                        })
                        .expect("a sellfile is stored")
                        .expect("evaluates")
                })
            })
            .collect();

        for t in threads {
            t.join().expect("neither account blocks the other");
        }
        assert_eq!(runs.load(Ordering::SeqCst), 2, "each account is judged on its own");
    }

    /// A scratch FOLDER that does not collide between tests, emptied first
    /// so a previous run's sellfiles cannot be mistaken for this run's.
    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("ruestmeister-sfc-verdicts-{tag}"));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).expect("scratch dir");
        d
    }

    // The sellfile is SFC's to give and we cannot ask for it again, so it has
    // to outlive the process — otherwise every restart silently disarms the
    // Gear screen's filters until the user exports once more.
    #[test]
    fn a_retained_sellfile_survives_a_restart() {
        let dir = temp_dir("restart");
        let doc = r#"{"sell":[1],"keep":[2]}"#;

        // One run uploads...
        {
            let store = VerdictStore::with_dir(dir.clone());
            store.set(
                "s.sfc".into(),
                doc.into(),
                Some("um1".into()),
                &preview(vec![(1, Verdict::Sell)]),
                0,
            );
        }
        // ...a LATER run finds it without SFC uploading again, under the
        // account it was built for.
        let reopened = VerdictStore::with_dir(dir.clone());
        let (name, retained) =
            reopened.document(Some("um1")).expect("the sellfile outlived the process");
        assert_eq!(name, "s.sfc");
        assert_eq!(retained, doc);

        // And it still DECIDES — verdicts are recomputed against current gear
        // rather than restored from the previous run's stale snapshot.
        let v = reopened
            .refresh(Some("um1"), 0, judge)
            .expect("a sellfile is retained")
            .expect("evaluates");
        assert_eq!(ids(&v, false), vec![1], "the retained document still sells its piece");
        assert_eq!(ids(&v, true), vec![2]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    // THE point of filing per account: one account's export must never
    // displace another's. Sharing a filename is what made switching accounts
    // disarm the Gear filters.
    #[test]
    fn each_account_keeps_its_own_sellfile() {
        let dir = temp_dir("per-account");
        // Two accounts, two DIFFERENT sellfiles: one sells set 9, one set 2.
        let sells_9 = r#"{"sell":[1]}"#;
        let sells_2 = r#"{"sell":[2]}"#;
        {
            let store = VerdictStore::with_dir(dir.clone());
            store.set("a.sfc".into(), sells_9.into(), Some("um1".into()), &preview(vec![]), 0);
            store.set("b.sfc".into(), sells_2.into(), Some("um2".into()), &preview(vec![]), 0);
            // The SECOND upload left the first alone.
            assert_eq!(store.document(Some("um1")).expect("um1 kept its own").0, "a.sfc");
            assert_eq!(store.document(Some("um2")).expect("um2 has its own").0, "b.sfc");
        }

        // Across a restart too, and each still judges by its OWN rules.
        let reopened = VerdictStore::with_dir(dir.clone());
        let one = reopened.refresh(Some("um1"), 0, judge).expect("um1").expect("evaluates");
        assert_eq!(ids(&one, false), vec![1], "um1's document sells its own piece");
        let two = reopened.refresh(Some("um2"), 0, judge).expect("um2").expect("evaluates");
        assert_eq!(ids(&two, false), vec![2], "um2's document sells a different one");

        // An account that never exported has nothing — NOT another's answers.
        assert!(reopened.document(Some("um3")).is_none(), "um3 never exported");
        assert!(reopened.get(Some("um3")).is_none());
        // Two files on disk, one per account — the name is what keeps them apart.
        assert!(dir.join("sfc_um1.json").exists());
        assert!(dir.join("sfc_um2.json").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    // An UNSTAMPED sellfile (SFC's account not bound yet) answers for
    // whatever account is on screen — but must not displace a stamped one.
    #[test]
    fn an_unstamped_sellfile_answers_for_any_account() {
        let dir = temp_dir("unstamped");
        let store = VerdictStore::with_dir(dir.clone());
        store.set("any.sfc".into(), "{}".into(), None, &preview(vec![]), 0);
        assert_eq!(store.document(Some("um9")).expect("answers for any account").0, "any.sfc");

        // A stamped upload takes precedence for ITS account, and the
        // unstamped one still answers for everyone else.
        store.set("mine.sfc".into(), "{}".into(), Some("um9".into()), &preview(vec![]), 0);
        assert_eq!(store.document(Some("um9")).expect("um9's own wins").0, "mine.sfc");
        assert_eq!(store.document(Some("um8")).expect("still the fallback").0, "any.sfc");
        let _ = std::fs::remove_dir_all(&dir);
    }

    // A stamp is remote input: it names a FILE, so it must never be able to
    // climb out of the folder it is written into.
    #[test]
    fn a_hostile_account_stamp_cannot_escape_the_folder() {
        let dir = temp_dir("hostile");
        let store = VerdictStore::with_dir(dir.clone());
        store.set("x.sfc".into(), "{}".into(), Some("../../evil".into()), &preview(vec![]), 0);
        // Written INSIDE the folder, with the separators neutralised.
        let stray = dir.parent().map(|p| p.join("evil"));
        assert!(stray.is_none_or(|p| !p.exists()), "nothing was written outside");
        assert!(dir.join("sfc_______evil.json").exists(), "sanitised into the folder");
        let _ = std::fs::remove_dir_all(&dir);
    }

    // A missing or corrupt file is "nothing retained", never a failure — the
    // filters then read as "no sellfile yet", which is honest.
    #[test]
    fn an_unusable_retained_file_reads_as_nothing() {
        // A folder that does not exist at all.
        let missing = std::env::temp_dir().join("ruestmeister-sfc-verdicts-missing-dir");
        let _ = std::fs::remove_dir_all(&missing);
        assert!(VerdictStore::with_dir(missing).document(Some("um1")).is_none());

        // And one holding a file that is not a sellfile.
        let corrupt = temp_dir("corrupt");
        std::fs::write(corrupt.join("sfc_um1.json"), "not json at all").expect("write");
        assert!(VerdictStore::with_dir(corrupt.clone()).document(Some("um1")).is_none());
        let _ = std::fs::remove_dir_all(&corrupt);
    }

    // A save replaces the retained file whole and leaves no staging file
    // behind, and a folder that does not exist yet is made on the first save.
    #[test]
    fn a_save_replaces_the_file_whole_and_leaves_no_temp() {
        let dir = temp_dir("atomic").join("not-yet-made");
        let store = VerdictStore::with_dir(dir.clone());
        for doc in [r#"{"sell":[1],"keep":[2,3,4]}"#, r#"{"sell":[5]}"#] {
            store.set("s.sfc".into(), doc.into(), Some("um1".into()), &preview(vec![]), 0);
        }
        let names: Vec<String> = std::fs::read_dir(&dir)
            .expect("the folder was made")
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, vec!["sfc_um1.json".to_owned()]);
        let reopened = VerdictStore::with_dir(dir.clone());
        assert_eq!(reopened.document(Some("um1")).unwrap().1, r#"{"sell":[5]}"#);
        let _ = std::fs::remove_dir_all(dir.parent().unwrap());
    }

    // A memory-only store writes nothing — the tests above rely on that, and
    // so does any caller with nowhere sensible to persist.
    #[test]
    fn a_pathless_store_persists_nothing() {
        let store = VerdictStore::new();
        store.set("s.sfc".into(), "{}".into(), None, &preview(vec![(1, Verdict::Keep)]), 0);
        assert!(store.document(None).is_some(), "still works in memory");
    }

    // The rule count names WHICH sellfile is judging, so it has to be right
    // from the first render after a restart — before the lazy re-evaluation
    // has filled any verdicts in.
    //
    // A `.sfc` is a RECIPE document: it carries no rule list to count, and
    // the rules are generated per gear read. So the count is whatever the
    // last evaluation produced, SAVED beside the document — the one number a
    // restart can show without re-running the decision library first.
    #[test]
    fn the_rule_count_is_known_before_the_first_evaluation() {
        let dir = temp_dir("rulecount");
        let doc = r#"{"sell":[1]}"#;
        {
            let store = VerdictStore::with_dir(dir.clone());
            let mut p = preview(vec![(1, Verdict::Sell)]);
            p.rule_count = 3;
            store.set("s.sfc".into(), doc.into(), Some("um1".into()), &p, 0);
        }

        let reopened = VerdictStore::with_dir(dir.clone());
        let restored = reopened.get(Some("um1")).expect("the sellfile outlived the process");
        assert_eq!(restored.rule_count, 3, "the saved count, not a re-derived one");
        assert!(restored.items.is_empty(), "nothing has been evaluated yet");

        // And it survives the re-evaluation rather than being reset by it.
        let refreshed = reopened
            .refresh(Some("um1"), 0, judge)
            .expect("a sellfile is retained")
            .expect("evaluates");
        assert!(refreshed.rule_count > 0, "a re-evaluation still names its sellfile");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A folder shelf that records which accounts it was asked for.
    struct Watched(DirShelf, Mutex<Vec<String>>);

    impl SellfileShelf for Watched {
        fn load(&self, account: Option<&str>) -> Option<String> {
            self.1.lock().unwrap().push(key_of(account));
            self.0.load(account)
        }
        fn load_all(&self) -> Vec<String> {
            self.1.lock().unwrap().push("*".into());
            self.0.load_all()
        }
        fn save(&self, account: Option<&str>, json: &str) {
            self.0.save(account, json);
        }
    }

    // Startup reads no sellfile: each account's is read when it is first
    // asked for, once, and a reload (a restore) makes the next read fresh.
    #[test]
    fn a_sellfile_is_read_when_its_account_is_asked_for() {
        let dir = temp_dir("lazy");
        {
            let store = VerdictStore::with_dir(dir.clone());
            store.set("a.sfc".into(), "{}".into(), Some("um1".into()), &preview(vec![]), 0);
            store.set("b.sfc".into(), "{}".into(), Some("um2".into()), &preview(vec![]), 0);
        }
        let shelf = Arc::new(Watched(DirShelf(dir.clone()), Mutex::default()));
        let store = VerdictStore::new();
        store.attach(shelf.clone());
        let asked = || shelf.1.lock().unwrap().clone();
        assert!(asked().is_empty(), "attaching reads nothing");

        assert_eq!(store.document(Some("um1")).expect("um1's").0, "a.sfc");
        assert!(store.has(Some("um1")));
        assert_eq!(asked(), vec!["um1", UNSTAMPED], "um2 not read, um1 read once");

        // A restore brought another sellfile for um1.
        std::fs::write(
            dir.join("sfc_um1.json"),
            r#"{"file_name":"c.sfc","document":"{}","player_id":"um1"}"#,
        )
        .expect("write");
        assert_eq!(store.document(Some("um1")).unwrap().0, "a.sfc", "held until reload");
        store.reload();
        assert_eq!(store.document(Some("um1")).unwrap().0, "c.sfc", "read again");
        assert_eq!(store.document(Some("um2")).unwrap().0, "b.sfc");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn refresh_without_upload_is_none() {
        assert!(VerdictStore::new().refresh(None, 0, judge).is_none());
    }
}
