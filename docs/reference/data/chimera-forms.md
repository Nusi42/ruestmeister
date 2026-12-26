# Chimera forms — what is known, and what blocks the rest

The Chimera changes form mid-fight and the four forms have **different
stats**. A stage names only the opening champion, so a build scored against
"the Chimera" is scored against one quarter of the fight.

## The enum, and the name that must never ship

`ChimeraForm` = Ultimate / Ram / Lion / **Snake**.

⚠ The game DISPLAYS the Snake form as **"Viper"**. The enum name must never
reach the UI — see the SSOT for the display strings; `TRIAL_FORMS` in
`src/plans.ts` already speaks the displayed vocabulary (ram / lion / viper).

`ChimeraTurnsCountBetweenForm` = 5 is the cadence.

## The affinity split the corpus cannot show

The account owner reports that form 1 carries one affinity while forms 2-4
carry another, with the pair changing per rotation.

The corpus cannot show this: all seven hero types in a `(rotation, tier)`
block report the same `DefaultElement` — probed live, types
`26690`…`26696` all Void. So the second affinity lives somewhere not yet read.

## The blocker

`StaticData.AllianceData.ChimeraSequenceForms` (13 entries, values are
`ChimeraForm` members) is the obvious candidate, but it does **not** walk
through the dictionary reader — it returns raw hash buckets. Its KEY type is
the thing to identify first.

Note the walker gained generic-value-type unboxing (a
`Dictionary<int,int>` entry's key/value used to render as a pointer), so this
is worth re-probing: it may simply read now.

## Until then

The stage picker's Affinity row labels a Chimera rotation by its **opening
champion only**. That is honest but partial, and it is the deliberate choice —
better a true partial label than an invented full one.

Trial state itself is a separate, solved thing: the engine carries tier, done
and progress per chain (`battle_trials` → `BattleHero.Challenges`), readable
mid-fight. Only the goal WORDING is missing from the engine.
