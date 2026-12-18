/** Banknote-style engraved line pattern, generated once and drawn behind the best rate. */

const WIDTH = 1200;
const HEIGHT = 520;

function wave(i: number): string {
  const pts: string[] = [];
  for (let x = 0; x <= WIDTH; x += 10) {
    const y =
      HEIGHT / 2 +
      (i - 16) * 9 +
      70 * Math.sin(x * 0.0105 + i * 0.21) * Math.cos(x * 0.0037 - i * 0.12) +
      18 * Math.sin(x * 0.031 + i * 0.5);
    pts.push(`${x},${y.toFixed(1)}`);
  }
  return `M${pts.join(" L")}`;
}

const PATHS = Array.from({ length: 33 }, (_, i) => wave(i));

export function Guilloche() {
  return (
    <svg
      className="guilloche"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS.map((d, i) => (
        <path
          key={i}
          d={d}
          fill="none"
          stroke={i % 4 === 0 ? "#2f8a5e" : "#1d6a48"}
          strokeWidth={i % 4 === 0 ? 1.1 : 0.7}
        />
      ))}
    </svg>
  );
}
