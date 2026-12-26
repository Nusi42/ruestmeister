/**
 * An easter egg: every 10 minutes there is a 0.5%
 * chance that the Farm row in the nav rail reads "Fart" for 30 seconds,
 * with a small gas cloud puffing out of it. Long enough for a screenshot,
 * then it goes back to "Farm". Under reduced motion the name still swaps;
 * the cloud and the wobble stay still.
 */
import { Box } from "@mui/material";
import { useEffect, useState } from "react";
import { REDUCED_MOTION } from "./motion";
import { CONTROLS } from "./theme";
import { MINUTE_MS } from "./timeUnits";

const ROLL_MS = 10 * MINUTE_MS;
const CHANCE = 0.005;
const SHOWN_MS = 30_000;
const PUFF_MS = 2400;

const KEYFRAMES = {
  "@keyframes ruestmeister-fart-wobble": {
    "0%": { transform: "scale(1)" },
    "30%": { transform: "scale(1.15, 0.9) rotate(-3deg)" },
    "60%": { transform: "scale(0.95, 1.08) rotate(2deg)" },
    "100%": { transform: "scale(1)" },
  },
  "@keyframes ruestmeister-fart-puff": {
    "0%": { transform: "translate(0, 0) scale(.3)", opacity: 0 },
    "15%": { opacity: 0.85 },
    "100%": { transform: "translate(var(--dx), var(--dy)) scale(1.6)", opacity: 0 },
  },
} as const;

/** One puff of the cloud: a soft green-brown blob that drifts off and fades. */
const PUFFS = [
  { dx: "16px", dy: "-9px", size: 14, delay: 0 },
  { dx: "26px", dy: "1px", size: 12, delay: 300 },
  { dx: "12px", dy: "7px", size: 10, delay: 650 },
  { dx: "30px", dy: "-6px", size: 13, delay: 1000 },
];

/** True for 30 s after a lucky roll. The roll runs every 10 minutes. */
function useFart(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let off: number | undefined;
    const fart = () => {
      setOn(true);
      window.clearTimeout(off);
      off = window.setTimeout(() => setOn(false), SHOWN_MS);
    };
    const roll = window.setInterval(() => {
      if (Math.random() < CHANCE) fart();
    }, ROLL_MS);
    return () => {
      window.clearInterval(roll);
      window.clearTimeout(off);
    };
  }, []);
  return on;
}

/** The Farm row's name: "Farm", or now and then "Fart" in a little cloud. */
export function FarmNavLabel(props: { farm: string; fart: string }) {
  const on = useFart();
  return (
    <Box component="span" sx={{ position: "relative", display: "inline-block", ...KEYFRAMES }}>
      <Box
        // A new key replays the wobble on the way in AND on the way back.
        key={on ? "fart" : "farm"}
        component="span"
        sx={{
          display: "inline-block",
          transformOrigin: "left bottom",
          animation: `ruestmeister-fart-wobble 500ms ease-out`,
          [REDUCED_MOTION]: { animation: "none" },
        }}
      >
        {on ? props.fart : props.farm}
      </Box>
      {on &&
        PUFFS.map((p, i) => (
          <Box
            key={i}
            component="span"
            aria-hidden
            style={{ "--dx": p.dx, "--dy": p.dy } as React.CSSProperties}
            sx={{
              position: "absolute",
              left: "100%",
              top: CONTROLS.center,
              width: p.size,
              height: p.size,
              mt: `${-p.size / 2}px`,
              borderRadius: CONTROLS.circle,
              pointerEvents: "none",
              background: "radial-gradient(circle, rgba(190,215,90,.95), rgba(150,170,60,0))",
              filter: "blur(1px)",
              opacity: 0,
              animation: `ruestmeister-fart-puff ${PUFF_MS}ms ease-out ${p.delay}ms infinite`,
              [REDUCED_MOTION]: {
                animation: "none",
                opacity: 0.5,
                transform: `translate(${p.dx}, ${p.dy})`,
              },
            }}
          />
        ))}
    </Box>
  );
}
