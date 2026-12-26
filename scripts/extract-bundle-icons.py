#!/usr/bin/env python3
"""Pulls named sprites out of Unity AssetBundle files, as WebP.

The worker half of scripts/sync-bundle-icons.mjs — the Node side decides WHICH
bundles and WHICH sprites (every name and path comes from the SSOT there), this
side only knows how to open a UnityFS file and crop a sprite out of its atlas.
Nothing game-specific is spelled here on purpose.

    python scripts/extract-bundle-icons.py <job.json>

job.json:
    { "webp": {"quality": 10, "method": 6},
      "families": { "skills": {
                      "out": "<dir>",
                      "nameRegex": "^\\d+(?:_f\\d+)?_s\\d+$" | null,
                      "containerPrefix": "UI/SkillIcons/" | null,
                      "paths": ["UI/SkillIcons/7490_s1", ...] | null,
                      "skip": {"7490_s1": "<source>", ...} } },
      "jobs": [ { "family": "skills", "file": "<bundle file>", "source": "<source>" } ] }

The per-family settings are sent once and the jobs carry only the bundle,
so a family reading every bundle does not repeat them thousands of times.

A sprite qualifies when its name matches `nameRegex` (if given) AND its
container path starts with `containerPrefix` (if given) AND is one of `paths`
(if given — exact asset paths, the way a record names them). A name in `skip`
is reported but not decoded when it maps to THIS job's `source` (the caller
already has it, from this very bundle); from any other source it is decoded
again, so a picture redrawn in a newer bundle is picked up. One JSON object
per line on stdout:
    {"family","name","path","webp","file","source"}  a sprite written to <out>/<name>.webp
    {"family","name","path","skipped":true}         a sprite the caller already has
    {"file","error"}                                a bundle that could not be read

A SURVEY family extracts nothing and reports what a bundle holds instead:
    "records": {"containerPrefix": "Skills/", "fields": {"id": "A.B", ...}}
        → {"family","file","record": {"id": <value at A.B>, ...}} for every
          MonoBehaviour under the prefix (its serialized fields, read by path)
    "index": true
        → {"family","file","paths": [every sprite's container path]}

Needs UnityPy (`pip install UnityPy`) — it handles the UnityFS container, the
serialized-object layouts per Unity version, texture decoding (DXT5/BC3 here)
and the atlas crop, all of which drift with game updates and none of which is
worth owning.
"""

import json
import os
import re
import sys


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__, file=sys.stderr)
        return 2
    try:
        import UnityPy  # noqa: WPS433 — optional dependency, reported below
    except ImportError:
        print("UnityPy is not installed — run: pip install UnityPy", file=sys.stderr)
        return 3

    with open(sys.argv[1], encoding="utf-8") as fh:
        job = json.load(fh)

    emit = lambda obj: print(json.dumps(obj), flush=True)  # noqa: E731

    # Per-family settings arrive ONCE, in `families`; a job carries only what
    # varies per bundle. (An older shape repeated them in every job, which
    # overflowed the job file once a family started reading every bundle.)
    families = job.get("families") or {}
    compiled = {
        name: re.compile(f["nameRegex"]) if f.get("nameRegex") else None
        for name, f in families.items()
    }

    for j in job["jobs"]:
        family = j["family"]
        fam = families.get(family) or j
        name_re = compiled.get(family)
        prefix = fam.get("containerPrefix") or None
        wanted = set(fam["paths"]) if fam.get("paths") is not None else None
        skip = fam.get("skip") or {}
        source = j.get("source")
        try:
            env = UnityPy.load(j["file"])
        except Exception as e:  # noqa: BLE001 — a bad file is a per-bundle report, not a crash
            emit({"file": j["file"], "error": f"load failed: {e}"})
            continue
        # Container paths (the game's asset paths, `UI/Icons/Markers/Default/0`)
        # are keyed by object; a sprite's own m_Name is only its basename, and
        # the same basename recurs across folders (the marker ids exist as
        # Default/ and Small/ variants), so the path is what tells them apart.
        path_of = {reader.path_id: path for path, reader in env.container.items()}

        if fam.get("records") or fam.get("index"):
            survey(env, path_of, family, j["file"], fam, emit)
            continue

        out = fam["out"]
        os.makedirs(out, exist_ok=True)
        seen = set()
        for obj in env.objects:
            if obj.type.name != "Sprite":
                continue
            path = path_of.get(obj.path_id, "")
            if prefix is not None and not path.startswith(prefix):
                continue
            if wanted is not None and path not in wanted:
                continue
            try:
                sprite = obj.read()
                name = sprite.m_Name
                if name_re is not None and not name_re.match(name):
                    continue
                if name in seen:
                    continue
                seen.add(name)
                if source is not None and skip.get(name) == source:
                    emit({"family": family, "name": name, "path": path, "skipped": True})
                    continue
                webp = os.path.join(out, f"{name}.webp")
                # Pillow comes with UnityPy, so no encoder has to be installed.
                sprite.image.save(webp, "WEBP", **job["webp"])
                emit({"family": family, "name": name, "path": path, "webp": webp,
                      "file": j["file"], "source": source})
            except Exception as e:  # noqa: BLE001
                emit({"file": j["file"], "error": f"sprite failed: {e}"})
    return 0


def field_at(tree, dotted):
    """The value at a dotted path of a serialized object, or None."""
    for key in dotted.split("."):
        if not isinstance(tree, dict):
            return None
        tree = tree.get(key)
    return tree


def survey(env, path_of, family, file, fam, emit):
    """What a bundle HOLDS, without decoding a single texture."""
    if fam.get("index"):
        paths = [path_of[o.path_id] for o in env.objects
                 if o.type.name == "Sprite" and o.path_id in path_of]
        if paths:
            emit({"family": family, "file": file, "paths": paths})
    rec = fam.get("records")
    if not rec:
        return
    prefix = rec["containerPrefix"]
    for path, reader in env.container.items():
        if not path.startswith(prefix):
            continue
        try:
            # An entry can point at nothing (PathID 0), and asking its type
            # then raises — it is simply not a record.
            if reader.type.name != "MonoBehaviour":
                continue
            tree = reader.read_typetree()
        except Exception:  # noqa: BLE001 — a script without a type tree is not a record
            continue
        emit({"family": family, "file": file,
              "record": {k: field_at(tree, v) for k, v in rec["fields"].items()}})


if __name__ == "__main__":
    sys.exit(main())
