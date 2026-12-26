# License texts that nothing in the build can produce

`scripts/gen-third-party-notices.mjs` pulls most license texts out of the
packages that use them. These are for software inside `bepinex.zip`,
which ships no license files of its own:

- `LGPL-2.1.txt` — BepInEx. Copied from `bepinex-source.zip` (its `LICENSE`).
- `LGPL-3.0.txt` — Il2CppInterop. The canonical text from gnu.org.
- `GPL-3.0.txt` — which the LGPL 3 builds on. The canonical text.

Add a file here only when no shipped package carries the text.
