import React from 'react';
import { formatPrice } from '../engine/crtModel';
import type { Candle } from '../types/scanner';

export const CHART_COLORS = {
  wellBg: '#090e17',
  wellBorder: '#1a2638',
  gridLine: '#152031',
  axisText: '#7c90ab',
  bull: '#26d99a',
  bear: '#ff5a7a',
  pillBg: '#0b111c',
  live: '#00E5CC',
  blue: '#60a5fa',
  amber: '#f5b942',
  purple: '#c084fc',
};

export interface LevelTagItem {
  key: string;
  label: string;
  price: number;
  stroke: string;
  textFill: string;
  dash?: string;
  opacity?: number;
  strokeWidth?: number;
  /** Shorter label shown next to price if needed */
  shortLabel?: string;
}

export interface PlacedLevelTag extends LevelTagItem {
  lineY: number;
  tagY: number;
}

export function computeDeoverlappedTags(
  items: LevelTagItem[],
  projectY: (price: number) => number,
  minLineY: number,
  maxLineY: number,
  minTagY: number,
  maxTagY: number,
  minGap = 18
): PlacedLevelTag[] {
  const placed: PlacedLevelTag[] = items
    .map((item) => {
      const rawY = projectY(item.price);
      const lineY = Math.max(minLineY, Math.min(maxLineY, rawY));
      const tagY = Math.max(minTagY, Math.min(maxTagY, lineY));
      return { ...item, lineY, tagY };
    })
    .sort((a, b) => a.tagY - b.tagY);

  for (let i = 1; i < placed.length; i++) {
    if (placed[i].tagY - placed[i - 1].tagY < minGap) {
      placed[i].tagY = placed[i - 1].tagY + minGap;
    }
  }
  if (placed.length > 0 && placed[placed.length - 1].tagY > maxTagY) {
    placed[placed.length - 1].tagY = maxTagY;
    for (let i = placed.length - 2; i >= 0; i--) {
      if (placed[i + 1].tagY - placed[i].tagY < minGap) {
        placed[i].tagY = Math.max(minTagY, placed[i + 1].tagY - minGap);
      }
    }
  }
  return placed;
}

/**
 * Picks a contiguous slice of candles centered around [focusStartT, focusEndT]
 * with balanced leading and trailing breathing room so setups never hug the edges.
 */
export function computeCenteredWindow(
  candles: Candle[],
  focusStartT: number,
  focusEndT: number,
  maxCount: number,
  padBars = 8
): { slice: Candle[]; startIdx: number; coversRange: boolean } {
  if (candles.length === 0) {
    return { slice: [], startIdx: 0, coversRange: false };
  }
  const firstT = candles[0].t;
  const lastT = candles[candles.length - 1].t;
  if (lastT < focusStartT || firstT > focusEndT) {
    const startIdx = Math.max(0, candles.length - Math.min(candles.length, maxCount));
    return { slice: candles.slice(startIdx), startIdx, coversRange: false };
  }

  let iStart = candles.findIndex((c) => c.t >= focusStartT);
  if (iStart === -1) iStart = 0;

  let iEnd = candles.length - 1;
  for (let i = candles.length - 1; i >= iStart; i--) {
    if (candles[i].t <= focusEndT) {
      iEnd = i;
      break;
    }
  }

  const targetLen = Math.min(candles.length, maxCount);
  const focusLen = iEnd - iStart + 1;

  let winStart: number;
  let winEnd: number;

  if (focusLen + padBars * 2 <= targetLen) {
    // Center the focus range within the full target window
    const extra = targetLen - focusLen;
    const leftExtra = Math.floor(extra / 2);
    winStart = iStart - leftExtra;
    winEnd = winStart + targetLen - 1;
    if (winStart < 0) {
      winStart = 0;
      winEnd = Math.min(candles.length - 1, targetLen - 1);
    } else if (winEnd >= candles.length) {
      winEnd = candles.length - 1;
      winStart = Math.max(0, winEnd - targetLen + 1);
    }
  } else if (focusLen <= targetLen) {
    const extra = targetLen - focusLen;
    const leftExtra = Math.floor(extra / 2);
    winStart = Math.max(0, iStart - leftExtra);
    winEnd = Math.min(candles.length - 1, winStart + targetLen - 1);
    winStart = Math.max(0, winEnd - targetLen + 1);
  } else {
    // Focus range exceeds maxCount: keep tail so recent action / exit stays visible
    winEnd = Math.min(candles.length - 1, iEnd + Math.min(padBars, 4));
    winStart = Math.max(0, winEnd - targetLen + 1);
  }

  return {
    slice: candles.slice(winStart, winEnd + 1),
    startIdx: winStart,
    coversRange: true,
  };
}

interface ChartGridProps {
  padL: number;
  padT: number;
  plotW: number;
  plotH: number;
  minP: number;
  maxP: number;
  /** Y coordinates of placed level tags so overlapping grid labels are hidden cleanly */
  occupiedYs?: number[];
  ticks?: number;
}

export const ChartGrid: React.FC<ChartGridProps> = ({
  padL,
  padT,
  plotW,
  plotH,
  minP,
  maxP,
  occupiedYs = [],
  ticks = 5,
}) => {
  const fracs =
    ticks === 4
      ? [0.15, 0.38, 0.62, 0.85]
      : ticks === 5
        ? [0.1, 0.3, 0.5, 0.7, 0.9]
        : [0.2, 0.5, 0.8];

  return (
    <g>
      <rect
        x={padL}
        y={padT}
        width={plotW}
        height={plotH}
        fill={CHART_COLORS.wellBg}
        stroke={CHART_COLORS.wellBorder}
        strokeWidth="1"
        rx="4"
      />
      {fracs.map((frac) => {
        const y = padT + frac * plotH;
        const p = maxP - frac * (maxP - minP);
        const collides = occupiedYs.some((oy) => Math.abs(oy - y) < 13);
        return (
          <g key={frac}>
            <line
              x1={padL}
              y1={y}
              x2={padL + plotW}
              y2={y}
              stroke={CHART_COLORS.gridLine}
              strokeWidth="1"
              strokeDasharray="3 4"
            />
            {!collides && (
              <text
                x={padL + plotW + 8}
                y={y + 3.5}
                fill={CHART_COLORS.axisText}
                fontSize="10"
                fontFamily="IBM Plex Mono, ui-monospace, monospace"
              >
                {formatPrice(p)}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
};

interface ChartLevelAxisProps {
  levels: PlacedLevelTag[];
  padL: number;
  plotRightX: number;
  pillW: number;
  showPrices?: boolean;
}

export const ChartLevelAxis: React.FC<ChartLevelAxisProps> = ({
  levels,
  padL,
  plotRightX,
  pillW,
  showPrices = false,
}) => {
  const pillH = 15;
  const pillX = plotRightX + 7;

  return (
    <g fontFamily="IBM Plex Mono, ui-monospace, monospace">
      {levels.map((lvl) => {
        const text = showPrices
          ? `${lvl.shortLabel ?? lvl.label} ${formatPrice(lvl.price)}`
          : (lvl.shortLabel ?? lvl.label);
        const op = lvl.opacity ?? 1;
        return (
          <g key={lvl.key}>
            <line
              x1={padL}
              y1={lvl.lineY}
              x2={plotRightX}
              y2={lvl.lineY}
              stroke={lvl.stroke}
              strokeOpacity={Math.max(0.55, op)}
              strokeWidth={lvl.strokeWidth ?? 1.15}
              strokeDasharray={lvl.dash}
            />
            {/* Connector tick from true line price to de-overlapped pill */}
            <path
              d={`M ${plotRightX} ${lvl.lineY} L ${plotRightX + 4} ${lvl.lineY} L ${pillX} ${lvl.tagY}`}
              fill="none"
              stroke={lvl.stroke}
              strokeOpacity={Math.max(0.5, op * 0.85)}
              strokeWidth="0.9"
            />
            <rect
              x={pillX}
              y={lvl.tagY - pillH / 2}
              width={pillW}
              height={pillH}
              rx="3"
              fill={CHART_COLORS.pillBg}
              fillOpacity="0.96"
              stroke={lvl.stroke}
              strokeOpacity={Math.max(0.55, op)}
              strokeWidth="0.9"
            />
            <text
              x={pillX + 5}
              y={lvl.tagY + 3.5}
              fill={lvl.textFill}
              fillOpacity={Math.max(0.85, op)}
              fontSize={showPrices ? '9.2' : '9.5'}
              fontWeight="700"
            >
              {text}
            </text>
          </g>
        );
      })}
    </g>
  );
};

interface ChartMarkerPillProps {
  x: number;
  y: number;
  label: string;
  color: string;
  placeAbove?: boolean;
  dotR?: number;
  dotStroke?: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export const ChartMarkerPill: React.FC<ChartMarkerPillProps> = ({
  x,
  y,
  label,
  color,
  placeAbove = true,
  dotR = 4,
  dotStroke = '#090e17',
  minX,
  maxX,
  minY,
  maxY,
}) => {
  const pillW = Math.max(26, label.length * 6.5 + 10);
  const pillH = 15;
  const rawPillY = placeAbove ? y - dotR - 4 - pillH / 2 : y + dotR + 4 + pillH / 2;
  const pillCY = Math.max(minY + pillH / 2, Math.min(maxY - pillH / 2, rawPillY));
  const pillCX = Math.max(minX + pillW / 2, Math.min(maxX - pillW / 2, x));

  return (
    <g>
      <circle cx={x} cy={y} r={dotR} fill={color} stroke={dotStroke} strokeWidth="1.5" />
      <rect
        x={pillCX - pillW / 2}
        y={pillCY - pillH / 2}
        width={pillW}
        height={pillH}
        rx="3"
        fill={CHART_COLORS.pillBg}
        fillOpacity="0.95"
        stroke={color}
        strokeOpacity="0.85"
        strokeWidth="0.9"
      />
      <text
        x={pillCX}
        y={pillCY + 3.4}
        textAnchor="middle"
        fill={color}
        fontSize="9.2"
        fontWeight="700"
        fontFamily="IBM Plex Mono, ui-monospace, monospace"
      >
        {label}
      </text>
    </g>
  );
};
