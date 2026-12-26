/**
 * The app's pages, as ids — ONE list, shared by the shell (`NAV` in App.tsx
 * names each) and the agent registry (`app.openPage` offers each). Its own
 * module so the registry can list them without importing the shell, which
 * imports the registry's host.
 */
export const PAGES = [
  "home",
  "battle",
  "routine",
  "farm",
  "summons",
  "arena",
  "champions",
  "gear",
  "relics",
  "optimizer",
  "index",
  "places",
  "teams",
  "sfc",
  "settings",
] as const;

export type Page = (typeof PAGES)[number];
