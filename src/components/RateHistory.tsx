"use client";

import { useEffect, useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import { CURRENCY_META, type Currency } from "@/lib/currencies";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";
const REFRESH_MS = 15 * 60_000;
const MID = "Mid-market";

/** Fixed colour per provider, so a provider keeps its colour whatever is shown or hidden. */
const SERIES_COLORS: Record<string, string> = {
  Pesa: "#257de0",
  Wise: "#f47230",
  "Taptap Send": "#00b894",
  LemFi: "#f2a600",
  "Western Union": "#ee7fac",
  Xoom: "#008a17",
  Sendwave: "#6a4ce2",
};
const ORDER = Object.keys(SERIES_COLORS);

const RANGES = [
  { days: 1, label: "24 hours" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
] as const;
type Days = (typeof RANGES)[number]["days"];

type Point = [t: number, rate: number];
type History = {
  currency: Currency;
  days: number;
  series: Record<string, Point[]>;
  latest: Record<string, number>;
  updatedAt: string | null;
};

const H = 300;
const M = { top: 16, right: 16, bottom: 30, left: 60 };

const rateText = (n: number) =>
  `₦${n.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const axisRate = (n: number) => `₦${n.toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;

function when(t: number, days: number): string {
  const d = new Date(t * 1000);
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (days === 1) return time;
  return `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}, ${time}`;
}

/** Round tick values covering [lo, hi]. */
function niceTicks(lo: number, hi: number, count = 4): number[] {
  const span = hi - lo || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

function xTicks(t0: number, t1: number, days: number): { t: number; label: string }[] {
  const out: { t: number; label: string }[] = [];
  const stepH = days === 1 ? 6 : days === 7 ? 24 : 24 * 7;
  const d = new Date(t0 * 1000);
  d.setMinutes(0, 0, 0);
  if (days === 1) d.setHours(Math.ceil(d.getHours() / 6) * 6);
  else d.setHours(24, 0, 0, 0);
  for (let t = d.getTime() / 1000; t <= t1; t += stepH * 3600) {
    const x = new Date(t * 1000);
    out.push({
      t,
      label:
        days === 1
          ? x.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
          : x.toLocaleDateString("en-GB", days === 7 ? { weekday: "short", day: "numeric" } : { day: "numeric", month: "short" }),
    });
  }
  return out;
}

export function RateHistory({ currency }: { currency: Currency }) {
  const [days, setDays] = useState<Days>(7);
  const [data, setData] = useState<History | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [hover, setHover] = useState<number | null>(null);
  const [width, setWidth] = useState(720);
  // A callback ref, because the chart box only exists once there is history to draw.
  const [box, setBox] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!box) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(box);
    return () => ro.disconnect();
  }, [box]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const load = async () => {
      try {
        const res = await fetch(`${API_BASE}api/history.php?from=${currency}&days=${days}`, { signal: controller.signal });
        if (!res.ok) throw new Error(String(res.status));
        const next = (await res.json()) as History;
        if (!cancelled) {
          setData(next);
          setStatus("ready");
        }
      } catch (e) {
        if (!cancelled && (e as Error).name !== "AbortError") setStatus("error");
      }
    };
    const first = setTimeout(load, 0);
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [currency, days]);

  const fresh = data?.currency === currency && data.days === days ? data : null;

  // Providers in fixed order, then any provider the colour list doesn't know yet.
  const names = useMemo(() => {
    const keys = Object.keys(fresh?.series ?? {}).filter((k) => k !== MID && (fresh?.series[k].length ?? 0) > 0);
    return [...ORDER.filter((k) => keys.includes(k)), ...keys.filter((k) => !ORDER.includes(k)).sort()];
  }, [fresh]);
  const mid = useMemo(() => fresh?.series[MID] ?? [], [fresh]);
  const shown = names.filter((n) => !hidden.has(n) && SERIES_COLORS[n]);

  const times = useMemo(() => {
    const all = new Set<number>();
    for (const n of names) for (const [t] of fresh!.series[n]) all.add(t);
    for (const [t] of mid) all.add(t);
    return [...all].sort((a, b) => a - b);
  }, [names, mid, fresh]);

  const plotW = width - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const enough = times.length >= 2;

  const visibleRates = [...shown.flatMap((n) => fresh!.series[n].map((p) => p[1])), ...mid.map((p) => p[1])];
  const lo = visibleRates.length ? Math.min(...visibleRates) : 0;
  const hi = visibleRates.length ? Math.max(...visibleRates) : 1;
  const pad = Math.max((hi - lo) * 0.08, 1);
  const yTicks = niceTicks(lo - pad, hi + pad);
  const y0 = Math.min(yTicks[0], lo - pad);
  const y1 = Math.max(yTicks[yTicks.length - 1], hi + pad);
  const t0 = times[0] ?? 0;
  const t1 = times[times.length - 1] ?? 1;
  const bucket = days === 30 ? 21600 : days === 7 ? 3600 : 900;

  const x = (t: number) => M.left + ((t - t0) / (t1 - t0 || 1)) * plotW;
  const y = (r: number) => M.top + (1 - (r - y0) / (y1 - y0 || 1)) * plotH;

  /** SVG path that breaks where readings are missing for more than two slots. */
  const path = (pts: Point[]) =>
    pts
      .map(([t, r], i) => `${i === 0 || t - pts[i - 1][0] > bucket * 2.5 ? "M" : "L"}${x(t).toFixed(1)},${y(r).toFixed(1)}`)
      .join("");

  const at = (n: string, t: number) => fresh?.series[n]?.find((p) => p[0] === t)?.[1];

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const t = t0 + ((e.clientX - rect.left) / rect.width) * (t1 - t0);
    let best = 0;
    for (let i = 1; i < times.length; i++) if (Math.abs(times[i] - t) < Math.abs(times[best] - t)) best = i;
    setHover(best);
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (!enough) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const step = e.key === "ArrowLeft" ? -1 : 1;
      setHover((h) => Math.min(times.length - 1, Math.max(0, (h ?? times.length - 1) + step)));
    } else if (e.key === "Escape") setHover(null);
  };

  const hoverT = hover !== null ? times[hover] : null;
  const readout =
    hoverT === null
      ? []
      : shown
          .map((n) => ({ n, r: at(n, hoverT) }))
          .filter((v): v is { n: string; r: number } => v.r !== undefined)
          .sort((a, b) => b.r - a.r);
  const midAtHover = hoverT === null ? undefined : at(MID, hoverT);

  // Summary per provider for the table and the headline.
  const summary = names.map((n) => {
    const pts = fresh!.series[n];
    const rates = pts.map((p) => p[1]);
    const first = rates[0];
    const last = rates[rates.length - 1];
    return { n, last: fresh!.latest?.[n] ?? last, low: Math.min(...rates), high: Math.max(...rates), change: ((last - first) / first) * 100 };
  });
  const midNow = fresh?.latest?.[MID] ?? null;
  const midChange = midNow !== null && mid.length > 1 ? ((midNow - mid[0][1]) / mid[0][1]) * 100 : null;

  const range = RANGES.find((r) => r.days === days)!;
  const meta = CURRENCY_META[currency];
  const tipLeft = hoverT === null ? 0 : x(hoverT);
  const tipOnLeft = tipLeft > width * 0.6;

  return (
    <section className="board history" aria-labelledby="history-title">
      <div className="board-head">
        <h2 id="history-title">How {meta.symbol}1 to naira has moved</h2>
        <div className="ranges" role="group" aria-label="Time range">
          {RANGES.map((r) => (
            <button key={r.days} type="button" aria-pressed={r.days === days} onClick={() => setDays(r.days)}>
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {status === "error" && !fresh ? (
        <p className="alert">Rate history didn&apos;t load. It will try again in a few minutes.</p>
      ) : !fresh ? (
        <p className="empty">Loading rate history…</p>
      ) : !enough ? (
        <p className="empty">
          Rate history is still building. A reading is saved every 15 minutes, so the chart fills in over
          the next few hours.
        </p>
      ) : (
        <>
          {midNow !== null && midChange !== null && (
            <p className="history-lead">
              The mid-market rate is <strong>{rateText(midNow)}</strong>,{" "}
              {Math.abs(midChange) < 0.005
                ? `unchanged over the last ${range.label}`
                : `${midChange > 0 ? "up" : "down"} ${Math.abs(midChange).toFixed(2)}% over the last ${range.label}`}
              . Higher means more naira for every {meta.symbol}1.
            </p>
          )}

          <ul className="legend" aria-label="Show or hide providers">
            {names.map((n) => (
              <li key={n}>
                <button
                  type="button"
                  aria-pressed={!hidden.has(n)}
                  onClick={() =>
                    setHidden((h) => {
                      const next = new Set(h);
                      if (next.has(n)) next.delete(n);
                      else next.add(n);
                      return next;
                    })
                  }
                >
                  <svg width="16" height="8" aria-hidden="true">
                    <line x1="1" y1="4" x2="15" y2="4" stroke={SERIES_COLORS[n] ?? "var(--muted)"} strokeWidth="2.5" strokeLinecap="round" />
                  </svg>
                  {n}
                </button>
              </li>
            ))}
            {mid.length > 0 && (
              <li className="legend-ref">
                <svg width="16" height="8" aria-hidden="true">
                  <line x1="1" y1="4" x2="15" y2="4" stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="4 3" />
                </svg>
                Mid-market
              </li>
            )}
          </ul>

          <div className="chart" ref={setBox}>
            <svg
              width={width}
              height={H}
              role="img"
              tabIndex={0}
              aria-label={`Line chart of each provider's ${currency} to naira rate over the last ${range.label}. Use the left and right arrow keys to read values. The numbers are also in the table below.`}
              onKeyDown={onKey}
              onBlur={() => setHover(null)}
            >
              {yTicks.map((v) => (
                <g key={v}>
                  <line x1={M.left} x2={width - M.right} y1={y(v)} y2={y(v)} className="grid" />
                  <text x={M.left - 8} y={y(v)} className="tick" textAnchor="end" dominantBaseline="middle">
                    {axisRate(v)}
                  </text>
                </g>
              ))}
              {xTicks(t0, t1, days)
                .filter((tk) => x(tk.t) >= M.left && x(tk.t) <= width - M.right)
                .filter((_, i, all) => all.length <= Math.floor(plotW / 64) || i % Math.ceil(all.length / Math.floor(plotW / 64)) === 0)
                .map((tk) => (
                  <text key={tk.t} x={x(tk.t)} y={H - 8} className="tick" textAnchor="middle">
                    {tk.label}
                  </text>
                ))}
              <line x1={M.left} x2={width - M.right} y1={H - M.bottom} y2={H - M.bottom} className="baseline" />

              {mid.length > 1 && <path d={path(mid)} className="ref-line" />}

              {shown.map((n) => (
                <path key={n} d={path(fresh.series[n])} fill="none" stroke={SERIES_COLORS[n]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              ))}
              {shown.map((n) => {
                const pts = fresh.series[n];
                const [t, r] = pts[pts.length - 1];
                return <circle key={n} cx={x(t)} cy={y(r)} r="4" fill={SERIES_COLORS[n]} stroke="#fff" strokeWidth="2" />;
              })}

              {hoverT !== null && (
                <g aria-hidden="true">
                  <line x1={x(hoverT)} x2={x(hoverT)} y1={M.top} y2={H - M.bottom} className="crosshair" />
                  {readout.map(({ n, r }) => (
                    <circle key={n} cx={x(hoverT)} cy={y(r)} r="4" fill={SERIES_COLORS[n]} stroke="#fff" strokeWidth="2" />
                  ))}
                </g>
              )}

              <rect
                x={M.left}
                y={M.top}
                width={plotW}
                height={plotH}
                fill="transparent"
                onPointerMove={onMove}
                onPointerDown={onMove}
                onPointerLeave={() => setHover(null)}
              />
            </svg>

            {hoverT !== null && (
              <div
                className="tip"
                role="status"
                style={{ left: tipLeft, transform: tipOnLeft ? "translateX(calc(-100% - 12px))" : "translateX(12px)" }}
              >
                <p className="tip-when">{when(hoverT, days)}</p>
                <ul>
                  {readout.map(({ n, r }) => (
                    <li key={n}>
                      <svg width="12" height="8" aria-hidden="true">
                        <line x1="1" y1="4" x2="11" y2="4" stroke={SERIES_COLORS[n]} strokeWidth="2.5" strokeLinecap="round" />
                      </svg>
                      <strong>{rateText(r)}</strong>
                      <span>{n}</span>
                    </li>
                  ))}
                  {midAtHover !== undefined && (
                    <li className="tip-ref">
                      <svg width="12" height="8" aria-hidden="true">
                        <line x1="1" y1="4" x2="11" y2="4" stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="3 2" />
                      </svg>
                      <strong>{rateText(midAtHover)}</strong>
                      <span>Mid-market</span>
                    </li>
                  )}
                </ul>
              </div>
            )}
          </div>

          <details className="history-table">
            <summary>Show the numbers</summary>
            <table>
              <caption>
                {currency} to naira, last {range.label}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Provider</th>
                  <th scope="col">Latest</th>
                  <th scope="col">Lowest</th>
                  <th scope="col">Highest</th>
                  <th scope="col">Change</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((s) => (
                  <tr key={s.n}>
                    <th scope="row">{s.n}</th>
                    <td>{rateText(s.last)}</td>
                    <td>{rateText(s.low)}</td>
                    <td>{rateText(s.high)}</td>
                    <td>
                      {Math.abs(s.change) < 0.005 ? "No change" : `${s.change > 0 ? "+" : "−"}${Math.abs(s.change).toFixed(2)}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}
