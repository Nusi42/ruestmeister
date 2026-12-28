//! Carrying ONE team between accounts and between people
//! — a shareable file holding a team, its battle plan, its rules
//! and its swap rules.
//!
//! # Why this is not the profile bundle
//!
//! A profile bundle is a whole PC's work, restored over the top of another
//! PC's. This is the opposite: one team, ADDED to whatever the importing
//! account already has, and normally written by somebody else. So it is its
//! own [`KIND`] with its own [`FORMAT`], and importing it never removes
//! anything.
//!
//! # Why the body is an opaque `Value`
//!
//! The team model lives in the FRONTEND (`src/optimizer/model.ts`, its
//! travelling form in `src/teamFight.ts`) — Rust already persists it
//! opaquely in the account store, and re-declaring the plan tree, the
//! condition language and the fight targets here would be a second
//! definition to keep in step with the first. This module therefore does
//! exactly what the file layer must do and nothing more: write the envelope
//! around a team, and read one back after checking the envelope says what
//! it should. `importedTeam` on the TS side is what decides the body is
//! well-formed — the same shape guard every stored team already passes
//! through, so a hand-edited or foreign file gets the same treatment as a
//! stored one. The one thing done to the body here is what the store does
//! to its own rows: an OLDER shape is brought to the live one on import
//! (`migrations::team_file`), because that guard knows only the live shape.
//!
//! # What makes it portable across accounts
//!
//! Nothing here, and that is the point: a portable team names champions by
//! TYPE ("Kael"), never by the owned instance, and carries no gear ids, so
//! the file already means the same on any account. The importing account
//! resolves each champion to a copy it actually owns. The optimizer setup
//! that rides along follows the same rule: set ids, stat floors and mastery
//! ids are the game's, and every pointer into the exporting account's own
//! lists (its tags, its teams, its named enemies) is taken off on the way out.

use appconfig::{app_messages, UiMsg};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;

/// Team file format version. Independent of the app version and of the
/// profile bundle's — this shape versions on its own.
///
/// - **1** — the team, its battle plan, its rules and its swap rules.
/// - **2** — the team's OPTIMIZER SETUP travels too
///   (`optimizer`, `PortableOptimizer` in `src/teamFight.ts`), made from the
///   gear saved on the team for a member the team never set up. A format-1
///   body simply has none and imports as it always did; a build that only
///   knows 1 refuses a 2 rather than landing the team without the setup it
///   was shared for.
pub const FORMAT: u32 = 2;

/// What a team file answers [`crate::dropfile::Envelope::kind`] with.
pub const KIND: &str = appconfig::TEAM_FILE_KIND;

fn default_kind() -> String {
    KIND.to_string()
}

/// One exported team, as it sits on disk.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TeamFile {
    /// What this file IS — always [`KIND`].
    #[serde(default = "default_kind")]
    pub kind: String,
    /// [`FORMAT`] at the time of writing.
    pub format: u32,
    /// Unix ms the file was written — diagnostic, shown when importing.
    pub written_ms: i64,
    /// The app version that wrote it — diagnostic only.
    pub app_version: String,
    /// The team's name, lifted OUT of the body so the import prompt can say
    /// what it is about to add without parsing the plan.
    pub name: String,
    /// The team itself, exactly as the frontend models it.
    pub team: Value,
}

impl TeamFile {
    /// Whether this build can read the file. A NEWER format is refused rather
    /// than half-read, and says so in words the user can act on.
    pub fn refuse_if_newer(&self) -> Result<(), String> {
        if self.format <= FORMAT {
            return Ok(());
        }
        Err(crate::profile::refusal_too_new(self.format, FORMAT))
    }
}

/// Writes one team to `path`, enveloped.
///
/// `team` is the frontend's own team object, already stripped of the
/// fields that only mean something on the exporting account.
#[tauri::command]
pub fn team_export(path: String, name: String, team: Value) -> Result<(), String> {
    let file = TeamFile {
        kind: KIND.to_string(),
        format: FORMAT,
        written_ms: chrono::Utc::now().timestamp_millis(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        name,
        team,
    };
    let text = serde_json::to_string_pretty(&file).map_err(appconfig::internal)?;
    // The same atomic write the profile bundle uses: the export target may be
    // a synced folder, where a reader must see the old file or the new one.
    crate::profile::write_atomic(Path::new(&path), &text)
}

/// Reads one team file back into `account_id`. The BODY is not validated
/// here — the frontend's shape guard owns that (see the module doc). An OLDER
/// body is brought to the live shape first: this is the file's one loader,
/// and a file never passes the store whose steps would otherwise do it. The
/// account's roster reads the hero ids an old body named its champions by.
#[tauri::command]
pub fn team_import(
    path: String,
    account_id: String,
    store: tauri::State<'_, crate::store::Store>,
) -> Result<TeamFile, String> {
    // Read only when an old body asks: most files never name a hero id, and
    // the roster is a parse of every row.
    let roster = std::cell::OnceCell::new();
    read_team_file(&path, &|h| {
        roster
            .get_or_init(|| {
                crate::migrations::hero_types(
                    &store.family_value(&account_id, crate::store::ROSTER_FAMILY),
                )
            })
            .get(&h)
            .copied()
    })
}

fn read_team_file(path: &str, roster: &dyn Fn(i64) -> Option<i64>) -> Result<TeamFile, String> {
    let not_team = |error: String| UiMsg::new(app_messages::FILE_NOT_TEAM).with("error", error);
    let text = std::fs::read_to_string(path)
        .map_err(|e| crate::profile::unreadable(Path::new(path), e))?;
    let mut file: TeamFile =
        serde_json::from_str(&text).map_err(|e| not_team(e.to_string()).into_rejection())?;
    if file.kind != KIND {
        return Err(not_team(format!("kind {}", file.kind)).into_rejection());
    }
    file.refuse_if_newer()?;
    // Only a body this build may read is migrated: the steps know the shapes
    // a team HAD, not another kind of file or a newer team's.
    crate::migrations::team_file(&mut file.team, roster);
    Ok(file)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The round trip is the whole contract: what export writes, import reads
    /// back unchanged — and the envelope is what a drop identifies it by.
    #[test]
    fn round_trips_through_a_file() {
        let dir = std::env::temp_dir().join(format!("teamfile-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("team.team.json");
        let body = serde_json::json!({ "id": "abc", "name": "CB", "slots": [{ "type_id": 7 }] });

        team_export(path.display().to_string(), "CB".to_string(), body.clone()).unwrap();

        // Identification reads only the envelope, and must find this kind.
        let dropped = crate::dropfile::identify_path(&path).unwrap();
        assert_eq!(dropped.kind.as_deref(), Some(KIND));

        let back = read_team_file(&path.display().to_string(), &|_| None).unwrap();
        assert_eq!(back.name, "CB");
        assert_eq!(back.team, body);

        std::fs::remove_dir_all(&dir).ok();
    }

    /// A file from a future build is refused with a sentence, not half-read.
    #[test]
    fn refuses_a_newer_format() {
        let file = TeamFile {
            kind: KIND.to_string(),
            format: FORMAT + 1,
            written_ms: 0,
            app_version: "9.9.9".to_string(),
            name: "CB".to_string(),
            team: Value::Null,
        };
        assert!(file.refuse_if_newer().is_err());
    }
}
