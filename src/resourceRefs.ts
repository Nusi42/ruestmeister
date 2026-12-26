// A RESOURCE NAMED BY REFERENCE (SSOT `_resourceRefComment`): the nav
// rail's figures and the filling caps point at a resource id the SSOT
// already spells — a curated member of a Home group, a keyLegs path, the
// crypts' prefix — instead of writing the game's string a second time. One
// resolver for every such list, so "which resource is this entry" has one
// answer.

import gameSurface from "./gameSurface";

export type ResourceRef =
  | { group: string; at: number }
  | { group: string; first: number }
  | { ref: string }
  | { prefixRef: string }
  | { id: string };

/** What an entry names: exact ids, or a prefix whose ids add up. */
export type ResolvedRef = { ids: string[] } | { prefix: string };

export type ResourceGroupDef = {
  id: string;
  members?: string[];
  prefixes?: string[];
  rowOf?: Record<string, string>;
};
export const RESOURCE_GROUPS = gameSurface.resourceGroups as ResourceGroupDef[];

/** The group a resource id is in: the first that lists it or its prefix. */
export const resourceGroupOf = (id: string): ResourceGroupDef | undefined =>
  RESOURCE_GROUPS.find((g) => g.members?.includes(id) || g.prefixes?.some((p) => id.startsWith(p)));

/** The string at a dotted path of the SSOT, or a thrown error naming it —
 *  a broken reference is a bug in the file, found at module load. */
export function ssotString(path: string): string {
  let at: unknown = gameSurface;
  for (const part of path.split(".")) {
    at = at != null && typeof at === "object" ? (at as Record<string, unknown>)[part] : undefined;
  }
  if (typeof at !== "string") throw new Error(`SSOT path ${path} is not a string`);
  return at;
}

function members(group: string): string[] {
  const g = RESOURCE_GROUPS.find((x) => x.id === group);
  if (!g?.members) throw new Error(`SSOT resourceGroups has no members in ${group}`);
  return g.members;
}

function member(group: string, at: number): string {
  const id = members(group)[at];
  if (id == null) throw new Error(`SSOT resourceGroups ${group} has no member ${at}`);
  return id;
}

export function resolveRef(r: ResourceRef): ResolvedRef {
  if ("prefixRef" in r) return { prefix: ssotString(r.prefixRef) };
  if ("ref" in r) return { ids: [ssotString(r.ref)] };
  if ("id" in r) return { ids: [r.id] };
  if ("first" in r) {
    const all = members(r.group);
    if (all.length < r.first) throw new Error(`SSOT resourceGroups ${r.group} has < ${r.first}`);
    return { ids: all.slice(0, r.first) };
  }
  return { ids: [member(r.group, r.at)] };
}

/** The one id a single-resource entry names (a `first` or `prefixRef` is a
 *  list, and an error here). */
export function refId(r: ResourceRef): string {
  const res = resolveRef(r);
  if (!("ids" in res) || res.ids.length !== 1) throw new Error("not a single resource");
  return res.ids[0]!;
}
