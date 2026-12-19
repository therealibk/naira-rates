import { useId } from "react";

/*
 * The ₦ mark, built Pogun-style from separate slanted blades.
 * Gaps are cut with masks (not white strokes), so the mark sits cleanly on white, on green or on a photo.
 * Each later shape cuts a 1.5-unit gap around itself out of the shapes beneath it.
 */
const STEM_L = "M12 58 L22 6 L31 6 L21 58 Z";
const STEM_R = "M40 58 L50 6 L59 6 L49 58 Z";
const DIAG = "M25 6 L34 6 L46 58 L37 58 Z";
const BAR_1 = "M15.6 23 L59.6 23 L58.8 27 L14.8 27 Z";
const BAR_2 = "M13.6 35 L57.6 35 L56.8 39 L12.8 39 Z";

type Tone = "green" | "white";

export function LogoMark({ size = 32, tone = "green" }: { size?: number; tone?: Tone }) {
  const id = useId().replace(/:/g, "");
  const main = tone === "white" ? "#ffffff" : "#007345";
  const accent = "#3DA778";
  const cut = (paths: string[]) =>
    paths.map((d) => <path key={d} d={d} fill="#000" stroke="#000" strokeWidth={3} strokeLinejoin="miter" />);

  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false">
      <defs>
        <mask id={`${id}-under-all`} maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
          <rect width="64" height="64" fill="#fff" />
          {cut([DIAG, BAR_1, BAR_2])}
        </mask>
        <mask id={`${id}-under-bars`} maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
          <rect width="64" height="64" fill="#fff" />
          {cut([BAR_1, BAR_2])}
        </mask>
      </defs>
      <g mask={`url(#${id}-under-all)`} fill={main}>
        <path d={STEM_L} />
        <path d={STEM_R} />
      </g>
      <path d={DIAG} fill={accent} mask={`url(#${id}-under-bars)`} />
      <path d={BAR_1} fill={main} />
      <path d={BAR_2} fill={main} />
    </svg>
  );
}
