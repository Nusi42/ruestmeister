// ADD-ONS (docs/modules.md): signed files the app loads before it renders, and
// the settings they keep. What one can answer is `src/providers.ts`; what it
// may use of the app is `src/moduleKit.ts`.
import { useSyncExternalStore, type ReactNode } from "react";
import { api } from "./api";
import { providers } from "./providers";

let settings: Readonly<Record<string, unknown>> = {};
const wake = new Set<() => void>();
const onChange = (f: () => void) => {
  wake.add(f);
  return () => void wake.delete(f);
};

/** The add-ons' settings (`AppConfig.ext`), as the config last read or saved. */
export const moduleSettings = (): Readonly<Record<string, unknown>> => settings;

/** `moduleSettings`, waking the component when they change. */
export const useModuleSettings = () => useSyncExternalStore(onChange, moduleSettings);

/** The config's own call, as it is read and saved. */
export function takeModuleSettings(next: Readonly<Record<string, unknown>> | undefined): void {
  if ((next ?? settings) === settings) return;
  settings = next ?? {};
  for (const f of wake) f();
}

let footer: ReactNode = null;
/** The About box's footer left of Close; nothing is there by default. */
export const aboutFooter = (): ReactNode => footer;
export function setAboutFooter(node: ReactNode): void {
  footer = node;
}

/** Loads the add-ons, once, before the first render. One that fails is said in
 *  the log and leaves the app as it was. */
export async function loadModules(): Promise<void> {
  const files = await api.moduleFiles().catch(() => []);
  for (const { name, version, code } of files) {
    if (code == null) continue;
    const before = { providers: { ...providers }, footer };
    const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    try {
      // The app's parts are asked for only where a file needs them.
      const [parts, made] = await Promise.all([
        import("./moduleKit").then((m) => m.parts),
        import(/* @vite-ignore */ url) as Promise<{ default: (app: object) => void }>,
      ]);
      made.default(parts);
      console.info(`add-on ${name} ${version} loaded`);
    } catch (e) {
      // What it had set before it failed goes with it.
      Object.assign(providers, before.providers);
      footer = before.footer;
      console.error(`add-on ${name} ${version} failed:`, e);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}
