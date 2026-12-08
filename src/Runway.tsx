import { useLayoutEffect, useRef, useState } from "react";
import type { Report } from "../lib/report/build.ts";
import { fmtDate, rate } from "./format.ts";

const DAY = 86_400_000;

export function useWidth<T extends HTMLElement>(fallback = 960) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** The signature: credits left drawn as a runway. Each centerline dash is a day; it ends where credits run out. */
export function Runway({ report }: { report: Report }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const f = report.forecast;
  const now = Date.parse(report.asOf);
  const resetMs = Date.parse(report.period.end);
  const daysToReset = Math.max(0.5, (resetMs - now) / DAY);
  const runsOut = f.kind === "runs_out";
  const daysLeft = runsOut ? f.daysLeft : daysToReset;
  const horizon = daysToReset;

  const small = W < 640;
  const H = small ? 140 : 156;
  const x0 = 2, x1 = W - 2;
  const x = (d: number) => x0 + (Math.min(d, horizon) / horizon) * (x1 - x0);
  const top = 44, sh = small ? 50 : 62, mid = top + sh / 2;
  const xEnd = x(daysLeft);

  // Centerline: one dash per day while days are wide enough; otherwise a steady dash rhythm.
  const dayW = (x1 - x0) / horizon;
  const dashes: [number, number][] = [];
  const startX = x0 + 46;
  if (dayW >= 14) {
    for (let d = 0; d < daysLeft; d++) {
      const a = Math.max(startX, x(d) + dayW * 0.22), b = Math.min(xEnd - 10, x(d + 1) - dayW * 0.22);
      if (b - a > 3) dashes.push([a, b]);
    }
  } else {
    for (let a = startX; a < xEnd - 18; a += 22) dashes.push([a, Math.min(a + 12, xEnd - 10)]);
  }

  // Days-remaining signs, placed where that many days are left.
  const whole = Math.floor(daysLeft);
  const step = Math.max(1, Math.ceil(whole / (small ? 4 : 8)));
  const signs: { k: number; cx: number }[] = [];
  for (let k = step; k <= whole; k += step) {
    const cx = x(daysLeft - k);
    if (cx > x0 + 16 && xEnd - cx > 22) signs.push({ k, cx });
  }

  const endLabel = runsOut ? `Sites pause ~${fmtDate(f.pauseAt, true)}` : "Credits last the period";
  const resetLabel = `Credits reset ${fmtDate(report.period.end)}`;
  const resetNear = small || !runsOut || x1 - xEnd < 210;
  const keys = Array.from({ length: 6 }, (_, i) => i);

  return (
    <div ref={ref} className="runway-wrap">
      <svg className="runway" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={runsOut ? `${f.daysLeft.toFixed(1)} days of credits left. ${endLabel}. ${resetLabel}.` : `${resetLabel}. Credits last until then at the current pace.`}>
        <defs>
          <pattern id="chev" width="34" height={sh} patternUnits="userSpaceOnUse" x={xEnd}>
            <path d={`M16 4 L5 ${sh / 2} L16 ${sh - 4}`} fill="none" stroke="var(--signal)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.5" />
          </pattern>
        </defs>

        {/* overrun: sites paused until reset */}
        {runsOut && x1 - xEnd > 6 && (
          <g>
            <rect x={xEnd} y={top} width={x1 - xEnd} height={sh} rx="6" fill="var(--asphalt-raised)" />
            <rect x={xEnd} y={top} width={x1 - xEnd} height={sh} rx="6" fill="url(#chev)" />
          </g>
        )}

        {/* runway surface */}
        <rect x={x0} y={top} width={Math.max(8, xEnd - x0)} height={sh} rx="6" fill="var(--asphalt-high)" />
        <line x1={x0 + 6} x2={xEnd - 6} y1={top + 5} y2={top + 5} stroke="var(--paint)" strokeOpacity="0.35" strokeWidth="2" strokeLinecap="round" />
        <line x1={x0 + 6} x2={xEnd - 6} y1={top + sh - 5} y2={top + sh - 5} stroke="var(--paint)" strokeOpacity="0.35" strokeWidth="2" strokeLinecap="round" />

        {/* threshold piano keys at today's end */}
        {keys.map((i) => (
          <rect key={i} x={x0 + 10} y={top + 10 + i * ((sh - 20) / 6) + 1.5} width={26} height={(sh - 20) / 6 - 3} rx="1.5" fill="var(--paint)" opacity="0.9" />
        ))}

        {dashes.map(([a, b], i) => (
          <line key={i} x1={a} x2={b} y1={mid} y2={mid} stroke="var(--paint)" strokeWidth="3" strokeLinecap="round" opacity="0.85" />
        ))}

        {/* runway end bar */}
        <rect x={xEnd - 6} y={top + 6} width="4" height={sh - 12} rx="2" fill="var(--paint)" />

        {/* approach light: runs from today to the end once, then stays as the end light */}
        <circle className="approach" cx={xEnd - 16} cy={mid} r="5" fill={runsOut ? "var(--signal)" : "var(--paint)"}
          style={{ ["--from" as string]: `${x0 + 40 - (xEnd - 16)}px` }} />

        {/* labels above the strip */}
        <text x={x0} y={top - 14} fill="var(--paint-dim)" fontSize="13">Today</text>
        <text x={Math.min(xEnd, x1)} y={top - 14} fill="var(--paint)" fontSize="13" fontWeight="600"
          textAnchor={x1 - xEnd < 120 ? "end" : xEnd < 200 || small ? "start" : "middle"}>{endLabel}</text>
        {!resetNear && <text x={x1} y={top - 14} fill="var(--paint-dim)" fontSize="13" textAnchor="end">{resetLabel}</text>}

        {/* days-remaining signs */}
        {signs.map(({ k, cx }) => (
          <g key={k} transform={`translate(${cx} ${top + sh + 22})`}>
            <rect x="-13" y="-13" width="26" height="26" rx="3" fill="#0e0d0b" stroke="var(--edge)" />
            <text className="sign-num" x="0" y="1" fill="var(--paint)" fontSize="17" textAnchor="middle" dominantBaseline="central">{k}</text>
          </g>
        ))}
        {signs.length > 0 && !small && (
          <text x={Math.max(...signs.map((s) => s.cx)) + 22} y={top + sh + 27} fill="var(--paint-faint)" fontSize="12">days left at that point</text>
        )}
      </svg>
      <p className="runway-legend">
        {resetNear && <span>{resetLabel}</span>}
        {runsOut && <span>Chevrons: days your sites would stay paused</span>}
      </p>
    </div>
  );
}

/** Daily credits for the last 14 days and today so far, with the pace the forecast uses. */
export function BurnBars({ report }: { report: Report }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const days = report.burn;
  const pace = "burnPerDay" in report.forecast ? report.forecast.burnPerDay : null;
  const max = Math.max(...days.map((d) => d.total), pace ?? 0, 0.0001);
  const H = 150, top = 22, base = H - 24, n = days.length;
  const gap = W < 500 ? 4 : 8;
  const bw = (W - gap * (n - 1)) / n;
  const y = (v: number) => base - (v / max) * (base - top);
  const yesterday = days.filter((d) => !d.live).at(-1);
  return (
    <div ref={ref}>
      <svg className="bars" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={`Daily credits over the last ${n} days. Yesterday ${yesterday?.total.toFixed(1)}.${pace !== null ? ` Forecast pace ${pace.toFixed(1)} a day.` : ""}`}>
        <defs>
          <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="3" height="6" fill="var(--paint-faint)" />
          </pattern>
        </defs>
        {days.map((d, i) => {
          const h = Math.max(2, base - y(d.total));
          const isY = d === yesterday;
          return (
            <g key={d.date}>
              <rect x={i * (bw + gap)} y={base - h} width={bw} height={h} rx={Math.min(3, bw / 3)}
                fill={d.live ? "url(#hatch)" : isY ? "var(--paint)" : "var(--edge-strong)"}>
                <title>{`${fmtDate(d.date)}: ${rate(d.total)} credits${d.live ? " so far" : ""}`}</title>
              </rect>
              {isY && <text x={i * (bw + gap) + bw / 2} y={base - h - 7} textAnchor="middle" fill="var(--paint)" fontSize="13" fontWeight="600">{d.total >= 100 ? Math.round(d.total) : rate(d.total)}</text>}
            </g>
          );
        })}
        {pace !== null && (
          <g>
            <line x1="0" x2={W} y1={y(pace)} y2={y(pace)} stroke="var(--signal)" strokeWidth="1.5" strokeDasharray="5 5" strokeLinecap="round" />
            <text x="0" y={y(pace) - 6} fill="var(--signal)" fontSize="12">{`forecast pace ${rate(pace)}/day`}</text>
          </g>
        )}
        <text x="0" y={H - 4} fill="var(--paint-faint)" fontSize="12">{fmtDate(days[0]?.date ?? "")}</text>
        <text x={W} y={H - 4} fill="var(--paint-faint)" fontSize="12" textAnchor="end">today so far</text>
      </svg>
    </div>
  );
}
