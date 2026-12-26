# The champion picker, and the modal that blocks it

Captured live on the Classic Arena picker, re-confirmed on the Hydra
one. Every path named here lives in the SSOT (`heroesSelection.*`,
`ui.messageBox`); this file is the reasoning behind those entries.

Tools: `scripts/squad-picker.mjs` (read a picker, field a named squad, never
starts a fight) and `scripts/message-box.mjs` (read/answer a modal).

## One picker, many dialogs

Each mode has its own `*HeroesSelectionDialog`, but they are the same context
class parameterised: `HeroesSelectionDialogContext<T>`. Field for field, the
Arena and Hydra pickers matched — `MySquad`, `PickingCollection`,
`SelectedHeroIds()`, `PresetsActive`, `SelectedPresets`. Only the squad size
differs (4 vs 6). So anything discovered on one picker holds on all of them,
and the way to act on "the fight the user already opened" is to probe
`heroesSelection.dialogs` and use whichever answers.

Reaching the Arena picker without navigating blindly:

```
ArenaTransition.Action(null)                    → [DV] ArenaDialog
_battle/_value/_opponents/_list/#N              → CurrentOpponentContext
  .OpenHeroesSelectionDialog()                  → [DV] ArenaHeroesSelectionDialog
```

`OpenHeroesSelectionDialog()` is free — the arena token is spent by the start
button, not by opening the picker. `OnStartClick()` on the same row is the
price-checking path and is NOT the one to use for a look.

Hydra is the same shape one level over: `[DV] AllianceEnemiesDialog` →
`_battle` (an `ISettableContext`, so no `/_value` hop) → `OnStartClick()` →
`[DV] AllianceHydraHeroesSelectionDialog`.

## Picking a NAMED champion

The long-standing note that "the cursor walk cannot aim" was only half true:
the cursor commands (`MoveHeroSelectionRight` / `AddSelectedHero`) indeed take
whatever they land on, but the ROWS carry the account hero id, so a row can be
addressed directly.

```
PickingCollection/Heroes/_list/#i          SelectableHeroAvatarContext
  Avatar  <EntityId>k__BackingField        the ACCOUNT hero id
  Avatar  <BaseTypeId>k__BackingField      the champion type
  Avatar/_name/_value                      "Starsage Galathir"
  _state                                   SelectableHeroState
  .AddToSquad()                            toggle this champion
```

`AddToSquad()` is a **toggle**: on a row already in the squad it removes that
champion. That is also the only way to free a slot, because a full squad
reports every unpicked row as `Disabled` (state 2) — so a swap must be
remove-then-add. Add-then-remove looks like it works and changes nothing.

The two id fields are value types, so they are read out of a dump of `Avatar`;
the walker refuses `Avatar/<EntityId>k__BackingField` as a path
("cannot descend into it"). The name is a `StringProperty` and IS a leaf path.

`SelectableHeroState`: `Idle 0 · Selected 1 · Disabled 2 · Locked 3 ·
LockedByFraction 4 · LockedByHydra 5 · LockedByLiveArenaDuplicatesRule 6 ·
LockedSelected 7 · LockedByAlreadySetDeck 8`.

## The Saved-Team warning

Editing a squad that was loaded from a Saved Team raises this:

> **ATTENTION** — Changing or adding Champions to a selected Saved Team will
> mean your team will no longer function as a Saved Team. All Skill
> Instructions will be ignored and Skills will be used according to their
> default priority.

Two buttons, `Cancel` and `Ok`. Both close the box; only one keeps the edit.

| answer | the edit | `NeedPresetChangeNotification()` after |
|---|---|---|
| **Ok** | applies | **false** — no further edit this session warns |
| Cancel / cross / out-of-frame touch | **discarded** | still true — the next edit warns again |

**This is the trap.** While the box is up the picker ignores hero clicks, so a
loop that keeps picking gets `ok` from the bridge for every call and changes
nothing; and a handler that reflexively dismisses the box turns every single
pick into a silent no-op, forever. A caller must decide which button it MEANT.
For a squad edit that means `Ok`.

Repeated picks do **not** stack boxes: the second pick is swallowed and one
dismissal clears the screen. (Earlier stacked, unclearable boxes came from a
different modal — the game's own error box — not from this one.)

The warning is a property of the SQUAD, not of the mode: the Hydra picker read
`NeedPresetChangeNotification() == false` because that squad is not a Saved
Team. Reopening a picker re-links it, so the first edit of the next session
warns again. Nothing here touches the Saved Team itself; the unlink is local to
the picker.

`NeedResetAiPreset()` sits beside it and **throws** on the Hydra picker — do
not call it.

## The message box, generally

`MessageBoxContext`, GameObject `MessageBox`, parented under the
`MessageBoxes` / `OverlayMessageBoxes` canvas containers — which is why a
blocking box is invisible to anything that only walks dialogs.

```
_titleText/_value              "ATTENTION"
_mainMessage/_value            the body
_buttons/_list/#N/Text/_value  the LOCALIZED label — read before pressing
_buttons/_list/#N .OnClick()   press it
_crossEnabled       ._value    is there an X at all
_cancelableByOutOfFrameTouch   can a tap outside close it
_withServerError               marks the game's ERROR box
_redirectButtons/_list         FAQ / Support web links — a SEPARATE list
.CrossAction()                 press the X
```

Button order is not fixed and the labels are localized, so a press is always
"find the label, then press that index" — never a hardcoded index. The flags
are `BoolProperty` objects: dump the property and read its `_value` field
(a bool is a value type, and C# bools are one byte, so mask with `0xFF`).

`DialogResult` is a flags enum the game builds boxes from — the names and
values are recorded once, as `ui.messageBox.dialogResult` in the SSOT
(`shared/game-surface.json`). It is not readable from a live button (the context keeps only a
`ResultAction`, `DoNothing 0` / `CloseMessageBox 1`), which is exactly why
answering goes by label.

**Hard rule, enforced in code**: no automated press may land on a Support /
Report / FAQ button, and nothing ever presses a redirect button. Both
`scripts/message-box.mjs` and `autopilot::message_box` refuse by label list
(`ui.messageBox.labels.forbidden`).
