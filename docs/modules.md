# Add-ons

The app loads add-ons at its start: files named `<name>.rmmod` in
`%LOCALAPPDATA%\ruestmeister\modules`. Without that folder nothing happens. The
log says what was loaded, and what was not and why.

## What is loaded

`src-tauri/src/modules.rs` reads the files. The first line is a signature over
everything after it, made with the project's own key; a file without one is
said in the log and never run. The second line is a header: name, version, and
the interface it was built for (`api`). Only a file whose `api` is the app's
`MODULE_API` (`shared/app-consts.json`) is handed to the web UI.

The rest is an ES module. `src/modules.ts` calls its default export with the
app's parts before the first render: `kit` (`src/moduleKit.ts`), React and its
JSX runtime. An add-on that throws leaves the app as it was.

## What an add-on can do

- **Answer a question its own way.** `src/providers.ts` holds one instance of
  each class the app asks. An add-on derives from a class, overrides a method
  and hands its instance to `provide`. A surface never asks who answers.
- **Keep settings.** `moduleSettings()` reads the bag the config stores for
  add-ons (`ext`, kept as it is); `useSaveModuleSetting()` saves one.
- **Fill the About box's footer**, the space left of Close:
  `setAboutFooter(<Component />)`.

It uses nothing of the app but `src/moduleKit.ts`.

## When `MODULE_API` rises

An add-on built once keeps running on later versions of the app. So before a
change to something `src/moduleKit.ts` hands out, or to a class of
`src/providers.ts`, ask what a file built before it would do:

- something new beside what is there: nothing, the number stays;
- a name, a parameter or a type changed or gone, or the same name now meaning
  something else: raise the number, and every add-on must be built again.
