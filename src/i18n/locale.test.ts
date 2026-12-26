/**
 * The clock and number settings (Settings › Language & appearance) reach
 * every format built through `numberLocale` / `timeLocale`, and "As the
 * language" leaves the language's own.
 *
 * Run: `npm run test:unit`.
 */
import {
  fixed,
  localNumbers,
  numberLocale,
  numberSample,
  setAppFormats,
  setAppLocale,
  timeLocale,
} from "./locale";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(what);
};

const N = localNumbers({ maximumFractionDigits: 1 });
const at = Date.UTC(2026, 11, 20, 15, 4);
const stamp = () =>
  new Date(at).toLocaleString(timeLocale(), {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });

setAppLocale("en-US");
setAppFormats("language", "language");
ok(N.format(1234.5) === "1,234.5", `English numbers: ${N.format(1234.5)}`);
ok(stamp() === "12/20, 03:04 PM", `English clock: ${stamp()}`);

setAppFormats("h24", "dot");
ok(N.format(1234.5) === "1.234,5", `dot style, cached format rebuilt: ${N.format(1234.5)}`);
ok(fixed(1.5, 1) === "1,5", `fixed follows the style: ${fixed(1.5, 1)}`);
ok(stamp() === "20/12, 15:04", `24-hour, day first: ${stamp()}`);

setAppFormats("h12", "space");
ok(N.format(1234.5) === "1\u202f234,5", `space style groups with a narrow no-break space`);
ok(numberSample("space") === "1\u202f234,5", "the space style's label");
ok(numberSample("comma") === "1,234.5", "the comma style's label");

setAppLocale("de-DE");
ok(stamp().includes("PM") && stamp().startsWith("20.12."), `German, 12-hour: ${stamp()}`);
setAppFormats("h24", "comma");
ok(stamp() === "20.12., 15:04", `German, 24-hour: ${stamp()}`);
ok(numberLocale() === "en-US" && numberLocale("de-DE") === "en-US", "a style wins over a language");
setAppFormats("language", "language");
ok(numberLocale("de-DE") === "de-DE" && timeLocale() === "de-DE", "as the language");
ok(N.format(1234.5) === "1.234,5", "German numbers");
setAppLocale("en-US");
