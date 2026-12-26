//! Live rig for the arenas, against an injected, logged-in client:
//!
//! ```text
//! cargo run -p autopilot --example arena_smoke -- board tagTeam
//! cargo run -p autopilot --example arena_smoke -- teams
//! cargo run -p autopilot --example arena_smoke -- defence tagTeam
//! cargo run -p autopilot --example arena_smoke -- pick classic <id>,<id>,<id>,<id> --yes
//! cargo run -p autopilot --example arena_smoke -- play tagTeam 101,102,103 [quick] --yes
//! cargo run -p autopilot --example arena_smoke -- play classic 101 manual --yes
//! cargo run -p autopilot --example arena_smoke -- play classic <id>,<id>,<id>,<id> heroes --yes
//! cargo run -p autopilot --example arena_smoke -- refill classic 0 [within hours] --yes
//! ```
//!
//! `pick` fields our own champions on the OPEN picker, in order, the way an
//! arena leg fields an app team (`arena::select_heroes`) — it starts nothing.
//! A saved team on the picker is dropped with the whole squad; without one,
//! Classic keeps the champions already standing in the order asked.
//! `pick`, `play` and `refill` change the account, so they run only with `--yes`
//! (as `confirmWrite` asks in `scripts/bridge-port.mjs`). `play` SPENDS A TOKEN: it fights the weakest playable enemy on the list
//! with those saved teams on Auto, and prints every change of the battle HUD
//! and of the open views with its time — the timeline a run loop has to read
//! (how long the HUD is gone between Tag Team battles). `refill` uses a held
//! refill, or buys one for at most the given gems. `manual` starts the
//! battle by hand and stops once its HUD is up, the battle waiting on our
//! first turn — for a tool that plays or reads it from there. `heroes` takes
//! the ids as OUR champions and fields them as an app team does
//! (`arena::select_heroes`), printing the squad before and how long it took.
//! Kept as an example: it needs the real game and must never run in
//! `cargo test`.

use autopilot::{arena, battle_drive, heroes_selection};
use gamelink::GameLink;
use std::time::{Duration, Instant};

fn main() {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime")
        .block_on(run());
}

fn kind_of(s: Option<String>) -> arena::ArenaKind {
    match s.as_deref() {
        Some("tagTeam") => arena::ArenaKind::TagTeam,
        _ => arena::ArenaKind::Classic,
    }
}

async fn run() {
    let all: Vec<String> = std::env::args().skip(1).collect();
    let yes = all.iter().any(|a| a == "--yes");
    let mut args = all.into_iter().filter(|a| a != "--yes");
    let cmd = args.next().unwrap_or_default();
    if matches!(cmd.as_str(), "pick" | "play" | "refill") && !yes {
        eprintln!("`{cmd}` changes the account — add --yes to run it");
        return;
    }
    let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
    if let Err(e) = link.status().await {
        eprintln!("bridge not reachable: {e}");
        return;
    }
    match cmd.as_str() {
        "board" => match arena::read_board(&link, kind_of(args.next())).await {
            Ok(b) => println!("{}", serde_json::to_string_pretty(&b).unwrap_or_default()),
            Err(e) => eprintln!("board: {e}"),
        },
        "defence" => {
            let kind = kind_of(args.next());
            match arena::defence_log(&link, kind).await {
                Ok(rows) => println!("{}", serde_json::to_string_pretty(&rows).unwrap_or_default()),
                Err(e) => eprintln!("defence: {e}"),
            }
            println!("defence now: {:?}", arena::defence_now(&link, kind).await);
        }
        "pick" => {
            let kind = kind_of(args.next());
            let ids: Vec<i64> =
                args.next().unwrap_or_default().split(',').filter_map(|s| s.parse().ok()).collect();
            match arena::select_heroes(&link, kind, &ids).await {
                Ok(squad) => println!("squad is {squad:?} — asked {ids:?}"),
                Err(e) => eprintln!("pick: {e}"),
            }
        }
        "teams" => match arena::saved_teams(&link).await {
            Ok(t) => println!("{}", serde_json::to_string_pretty(&t).unwrap_or_default()),
            Err(e) => eprintln!("teams: {e}"),
        },
        "refill" => {
            let kind = kind_of(args.next());
            let max_gems = args.next().and_then(|s| s.parse().ok()).unwrap_or(0);
            let within = args.next().and_then(|s| s.parse::<u64>().ok());
            match arena::refill(&link, kind, max_gems, within.map(|h| Duration::from_secs(h * 3600)))
                .await
            {
                Ok(r) => println!("{}", serde_json::to_string_pretty(&r).unwrap_or_default()),
                Err(e) => eprintln!("refill: {e}"),
            }
        }
        "play" => {
            let kind = kind_of(args.next());
            let ids: Vec<i64> = args
                .next()
                .unwrap_or_default()
                .split(',')
                .filter_map(|s| s.trim().parse().ok())
                .collect();
            let rest: Vec<String> = args.collect();
            let quick = rest.iter().any(|a| a == "quick");
            let give_up_2 = rest.iter().any(|a| a == "giveup2");
            let manual = rest.iter().any(|a| a == "manual");
            let heroes = rest.iter().any(|a| a == "heroes");
            play(&link, kind, &ids, quick, give_up_2, manual, heroes).await;
        }
        _ => eprintln!(
            "usage: board <kind> | teams | play <kind> <ids> [quick] [giveup2] [manual] [heroes] | refill <kind> <gems> [hours]"
        ),
    }
}

/// `give_up_2`: give the battle up 3 s after the first between-battles
/// overlay closed (battle 2 — the HUD stays open for the whole series) —
/// does a Tag Team series then go on to its third battle?
async fn play(
    link: &GameLink,
    kind: arena::ArenaKind,
    ids: &[i64],
    quick: bool,
    give_up_2: bool,
    manual: bool,
    heroes: bool,
) {
    let a = &gamelink::surface::surface().arena;
    let results = [a.dialogs.battle_finish.as_str(), a.tag_team_result.reward_dialog.as_str()];
    let board = match arena::read_board(link, kind).await {
        Ok(b) => b,
        Err(e) => return eprintln!("board: {e}"),
    };
    let Some(enemy) = board
        .enemies
        .iter()
        .filter(|e| e.playable && e.status != arena::EnemyStatus::Won)
        .min_by_key(|e| e.team_power)
    else {
        return eprintln!("nobody playable on the list");
    };
    println!("enemy: {} ({}), tokens {:?}", enemy.name, enemy.team_power, board.tokens);
    if let Err(e) = arena::open_enemy(link, kind, enemy.user_id).await {
        return eprintln!("open: {e}");
    }
    let picked = if heroes {
        let before = heroes_selection::selected_ids(link, kind.picker()).await.unwrap_or_default();
        println!("squad before: {before:?}");
        let t = Instant::now();
        let r = arena::select_heroes(link, kind, ids).await;
        println!("fielded in {} ms", t.elapsed().as_millis());
        r
    } else {
        arena::select_saved_teams(link, kind, ids).await
    };
    let squad = match picked {
        Ok(s) => s,
        Err(e) => return eprintln!("select: {e}"),
    };
    println!("squad: {squad:?}");
    let sw = heroes_selection::FightSwitches {
        quick,
        auto: !quick && !manual,
        climb: false,
        background: false,
        super_raid: false,
    };
    if let Err(e) = heroes_selection::start_with(link, kind.picker(), &squad, sw).await {
        return eprintln!("start: {e}");
    }
    if manual {
        // The in-battle Auto flag is remembered from the battle before.
        for _ in 0..120 {
            tokio::time::sleep(Duration::from_millis(250)).await;
            if let Ok(was) = battle_drive::ensure_manual(link).await {
                return println!("the battle is up, by hand (Auto was {was})");
            }
        }
        return eprintln!("the battle HUD never came up");
    }
    // The timeline: every change of (HUD open, auto, turns) and of the views.
    let t0 = Instant::now();
    let mut last = String::new();
    let mut last_views = String::new();
    let mut gone_since: Option<Instant> = None;
    // HUD stretches seen (a stretch = open after closed).
    let mut stretches = 0;
    let mut was_open = false;
    let mut gave_up = false;
    // When the last between-battles overlay was seen (battle 2 follows it).
    let mut round_since: Option<Instant> = None;
    loop {
        let hud = battle_drive::hud_input(link).await.ok();
        let now = hud
            .as_ref()
            .map(|h| format!("open={} auto={} turns={}", h.open, h.auto, h.turns))
            .unwrap_or_else(|| "hud read failed".into());
        let views = link
            .views()
            .await
            .map(|v| v.into_iter().map(|v| v.name).collect::<Vec<_>>().join(" | "))
            .unwrap_or_default();
        let ms = t0.elapsed().as_millis();
        // Turns move every poll; only the open/auto part is news.
        let key = now.split(" turns").next().unwrap_or("").to_owned();
        if key != last {
            println!("{ms:>7}ms  {now}");
            last = key;
        }
        if views != last_views {
            println!("{ms:>7}ms  views: {views}");
            last_views = views.clone();
        }
        let open = hud.as_ref().is_some_and(|h| h.open);
        if open && !was_open {
            stretches += 1;
            println!("{ms:>7}ms  HUD stretch {stretches} begins");
        }
        was_open = open;
        let between = &gamelink::surface::surface().arena.tag_team_result.between_rounds;
        if views.contains(between.as_str()) {
            round_since = Some(Instant::now());
        }
        if give_up_2
            && !gave_up
            && open
            && !views.contains(between.as_str())
            && round_since.is_some_and(|t| t.elapsed() > Duration::from_secs(3))
        {
            gave_up = true;
            match battle_drive::give_up(link).await {
                Ok(r) => println!("{ms:>7}ms  GIVE UP: {} — {:?}", r.ended, r.detail),
                Err(e) => println!("{ms:>7}ms  GIVE UP failed: {e}"),
            }
        }
        if open {
            gone_since = None;
        } else {
            let since = *gone_since.get_or_insert_with(Instant::now);
            // A result dialog up, or the HUD gone for good.
            if results.iter().any(|d| views.contains(d))
                || since.elapsed() > Duration::from_secs(30)
            {
                break;
            }
        }
        if t0.elapsed() > Duration::from_secs(900) {
            println!("15 minutes — giving up the watch");
            break;
        }
        tokio::time::sleep(Duration::from_millis(150)).await;
    }
    match arena::finish(link, kind, Duration::from_secs(45)).await {
        Ok(r) => println!("result: {}", serde_json::to_string_pretty(&r).unwrap_or_default()),
        Err(e) => eprintln!("finish: {e}"),
    }
}
