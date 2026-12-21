// Drawing objects on the chart (Word / TradingView style): each one can be selected, moved, restyled and deleted.

export type LineStyleName = "solid" | "dashed" | "dotted";

export interface Point { time: number; price: number }

interface Base { id: string; color: string; width: number; style: LineStyleName }
export type Drawing =
  | (Base & { type: "hline"; price: number })
  | (Base & { type: "trend"; a: Point; b: Point })
  /** Long/short position tool: entry, stop and target prices over a span of time. */
  | (Base & { type: "position"; side: "long" | "short"; entry: Point; sl: number; tp: number; end: number });

export const DRAW_COLOR = "#e6eef6";

export const newId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const dashArray = (s: LineStyleName, w: number) => (s === "dashed" ? `${w * 4} ${w * 3}` : s === "dotted" ? `${w} ${w * 2}` : undefined);

export const drawingName = (d: Drawing) => (d.type === "hline" ? "Horizontal line" : d.type === "trend" ? "Trend line" : d.side === "long" ? "Long position" : "Short position");
