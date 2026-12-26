// Every resource the SSOT names BY REFERENCE (`_resourceRefComment`) leads
// to a resource the game has: the nav rail's figures and the filling caps.
// A broken path, a group that lost a member or a prefix that matches
// nothing fails here, not as a blank figure on a user's screen.

import gameSurface from "./gameSurface";
import { RESOURCE_ICONS } from "./resourceIcons";
import { resolveRef, type ResourceRef } from "./resourceRefs";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`resourceRefs: ${what}`);
};

const entries: ResourceRef[] = [
  ...(gameSurface.railResources as { items: ResourceRef[] }[]).flatMap((g) => g.items),
  ...(gameSurface.fillingResources as ResourceRef[]),
  ...Object.values(gameSurface.stepResources as Record<string, ResourceRef>),
];
for (const e of entries) {
  const res = resolveRef(e);
  const what = JSON.stringify(e);
  if ("ids" in res) {
    ok(res.ids.length > 0, `${what} names nothing`);
    for (const id of res.ids) ok(id in RESOURCE_ICONS, `${what} → ${id} is no game resource`);
  } else {
    ok(
      Object.keys(RESOURCE_ICONS).some((id) => id.startsWith(res.prefix)),
      `${what} → prefix ${res.prefix} matches no game resource`,
    );
  }
}

// The rail shows each figure once.
const keys = (gameSurface.railResources as { items: ResourceRef[] }[])
  .flatMap((g) => g.items)
  .flatMap((e) => {
    const r = resolveRef(e);
    return "ids" in r ? r.ids : [r.prefix];
  });
ok(new Set(keys).size === keys.length, "a rail figure is listed twice");

// A bad path is an error, never an undefined figure.
let threw = false;
try {
  resolveRef({ ref: "keyLegs.clanBoss.nope" });
} catch {
  threw = true;
}
ok(threw, "a path to nothing throws");
