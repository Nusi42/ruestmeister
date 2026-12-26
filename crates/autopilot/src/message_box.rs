//! The game's modal message box — detect it, read it, answer it.
//!
//! A message box lives under its own canvas container, so nothing that looks at
//! dialogs sees one. That matters because while a box is up the screen beneath
//! it takes no input **and every bridge call still answers `ok`** — the two
//! together turn a "press until it works" loop into a silent spin.
//!
//! ANSWERING IS NOT DISMISSING. The cross is a real answer: on a confirmation
//! box it means "no", and the game throws away whatever raised the box. So this
//! module has no "just get rid of it" call. A caller says which button it
//! meant, by ROLE ([`Answer::Confirm`] / [`Answer::Cancel`]), and the localized
//! labels behind those roles come from the SSOT.
//!
//! No press ever lands on a `forbidden` label — that is the never-contact-
//! support rule, enforced rather than remembered.

use appconfig::{app_messages, UiMsg};
use gamelink::surface::surface;
use gamelink::{GameLink, LinkError, LinkResult};
use serde_json::Value;

fn rejected(m: UiMsg) -> LinkError {
    crate::refused("messageBox", m)
}

/// Which button a caller means, named by intent rather than by label.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Answer {
    /// Ok / Yes / Confirm — proceed with what raised the box.
    Confirm,
    /// Cancel / No — abandon it.
    Cancel,
    /// Re-log in — the game's error box after a start the server refused;
    /// the client comes back at the village.
    Relog,
}

impl Answer {
    fn labels(self) -> &'static [String] {
        let l = &surface().ui.message_box.labels;
        match self {
            Answer::Confirm => &l.confirm,
            Answer::Cancel => &l.cancel,
            Answer::Relog => &l.relog,
        }
    }
}

/// What the box says about itself.
#[derive(Debug, Clone)]
pub struct Modal {
    pub title: String,
    pub message: String,
    /// Button labels in the order the box lists them — which is NOT fixed, so
    /// nothing may address a button by index without reading these first.
    pub buttons: Vec<String>,
}

fn leaf_string(v: &Value) -> Option<String> {
    v.get("string").and_then(Value::as_str).map(str::to_owned)
}

/// The box on screen, or `None` when there is none.
pub async fn open(link: &GameLink) -> Option<Modal> {
    let mb = &surface().ui.message_box;
    let dialog = mb.object_name.as_str();
    link.context_inspect_quiet(dialog, None).await.ok()?;

    let mut buttons = Vec::new();
    for i in 0..8 {
        let path = format!("{}/#{i}/{}", mb.buttons_path, mb.button_text_path);
        match link.context_inspect_quiet(dialog, Some(&path)).await {
            Ok(v) => buttons.push(leaf_string(&v).unwrap_or_default()),
            Err(_) => break,
        }
    }
    async fn text(link: &GameLink, dialog: &str, path: &str) -> String {
        link.context_inspect_quiet(dialog, Some(path))
            .await
            .ok()
            .and_then(|v| leaf_string(&v))
            .unwrap_or_default()
    }
    Some(Modal {
        title: text(link, dialog, &mb.title_path).await,
        message: text(link, dialog, &mb.message_path).await,
        buttons,
    })
}

fn forbidden(label: &str) -> bool {
    surface().ui.message_box.labels.forbidden.iter().any(|f| f.eq_ignore_ascii_case(label.trim()))
}

/// Presses the button meaning `answer`.
///
/// Fails rather than guessing when no label matches: a box this code has not
/// seen is a reason to look, not to press something.
pub async fn answer(link: &GameLink, answer: Answer) -> LinkResult<String> {
    let mb = &surface().ui.message_box;
    let modal =
        open(link).await.ok_or_else(|| rejected(UiMsg::new(app_messages::MESSAGE_BOX_NONE)))?;

    let wanted = answer.labels();
    let found =
        modal.buttons.iter().position(|b| wanted.iter().any(|w| w.eq_ignore_ascii_case(b.trim())));
    let index = found.ok_or_else(|| {
        rejected(UiMsg::new(app_messages::APP_INTERNAL).with(
            "error",
            format!(
                "no {answer:?} button on \"{}\" — it offers [{}]; add the label to \
                 ui.messageBox.labels in the SSOT",
                modal.title,
                modal.buttons.join(", ")
            ),
        ))
    })?;

    let label = modal.buttons[index].clone();
    if forbidden(&label) {
        return Err(rejected(
            UiMsg::new(app_messages::MESSAGE_BOX_FORBIDDEN).with("label", &label),
        ));
    }
    let path = format!("{}/#{index}", mb.buttons_path);
    link.context_call(&mb.object_name, Some(&path), &mb.button_click_method, None).await?;
    Ok(label)
}

/// DECLINES an open box whose other choice is a button no automated press
/// may land on — the game's "send us an error report?" after a battle the
/// restart cut short. Saying no there sends nothing and is the answer the
/// app would give anyway, so no localized question needs reading. `Ok(None)`
/// when no box is up or it offers no forbidden button: any other question
/// is left for its reader.
pub async fn decline_forbidden_offer(link: &GameLink) -> LinkResult<Option<String>> {
    match open(link).await {
        Some(modal) if modal.buttons.iter().any(|b| forbidden(b)) => {
            answer(link, Answer::Cancel).await.map(Some)
        }
        _ => Ok(None),
    }
}

/// Answers a box if one is open, and says whether it was.
///
/// For the step-by-step flows that raise at most one known box: the caller
/// still names the answer, so this stays a decision, not a reflex.
pub async fn answer_if_open(link: &GameLink, want: Answer) -> LinkResult<Option<String>> {
    if open(link).await.is_none() {
        return Ok(None);
    }
    answer(link, want).await.map(Some)
}
