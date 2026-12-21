// Drawing objects on the chart (Word / TradingView style): each one can be selected, moved, restyled and deleted.

export type LineStyleName = "solid" | "dashed" | "dotted";

export interface Point { time: number; price: number }

interface Base { id: string; color: string; width: number; style: LineStyleName }
export type Drawing =
  | (Base & { type: "hline"; price: number })
  | (Base & { type: "trend"; a: Point; b: Point });

export const DRAW_COLOR = "#e6eef6";

export const newId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const dashArray = (s: LineStyleName, w: number) => (s === "dashed" ? `${w * 4} ${w * 3}` : s === "dotted" ? `${w} ${w * 2}` : undefined);

export const drawingName = (d: Drawing) => (d.type === "hline" ? "Horizontal line" : "Trend line");
