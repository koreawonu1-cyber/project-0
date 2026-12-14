// Wave-label placement: no Elliott label may drop out or overlap.
// Off-view pivots keep edge tags; clustered pivots (right-edge
// 4/5/A, subdivision a/b/c under the main badge) spread apart.
import { describe, expect, test } from "bun:test";
import {
  layoutWaveLabels,
  offViewArrow,
  type WaveLabelBox,
} from "../client/src/waveLabels";

const box = (
  id: string,
  dotX: number,
  dotY: number,
  prefDy = -17,
  priority = 0,
  width = 24,
): WaveLabelBox => ({
  id,
  text: id,
  dotX,
  dotY,
  prefDy,
  width,
  height: 17,
  priority,
});

function expectNoOverlap(
  placed: ReturnType<typeof layoutWaveLabels>,
  plotW: number,
  plotH: number,
) {
  for (const p of placed) {
    expect(p.lx - p.width / 2).toBeGreaterThanOrEqual(0);
    expect(p.lx + p.width / 2).toBeLessThanOrEqual(plotW);
    expect(p.ly - p.height / 2).toBeGreaterThanOrEqual(0);
    expect(p.ly + p.height / 2).toBeLessThanOrEqual(plotH);
  }
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i];
      const b = placed[j];
      if (!a || !b) continue;
      const overlapX =
        Math.min(a.lx + a.width / 2, b.lx + b.width / 2) -
        Math.max(a.lx - a.width / 2, b.lx - b.width / 2);
      const overlapY =
        Math.min(a.ly + a.height / 2, b.ly + b.height / 2) -
        Math.max(a.ly - a.height / 2, b.ly - b.height / 2);
      expect(overlapX <= 0 || overlapY <= 0).toBe(true);
    }
  }
}

describe("layoutWaveLabels", () => {
  test("full 0-1-2-3-4-5 impulse: every label placed, none overlapping", () => {
    const plotW = 800;
    const plotH = 460;
    const pts: [string, number, number][] = [
      ["0", 40, 400], ["1", 180, 260], ["2", 280, 340],
      ["3", 470, 120], ["4", 580, 210], ["5", 720, 60],
    ];
    const placed = layoutWaveLabels(
      pts.map(([id, x, y], i) => box(id, x, y, i % 2 ? -17 : 23)),
      plotW,
      plotH,
    );
    expect(placed.map((p) => p.id).sort()).toEqual(["0", "1", "2", "3", "4", "5"]);
    expectNoOverlap(placed, plotW, plotH);
    // Tags stay near their pivots when there is room.
    for (const p of placed) {
      expect(Math.abs(p.lx - p.dotX)).toBeLessThan(4);
    }
  });

  test("off-view pivots keep edge tags instead of vanishing", () => {
    const plotW = 700;
    const plotH = 420;
    const placed = layoutWaveLabels(
      [
        box("0", -900, -300), // far left + above (parent-degree origin)
        box("A", -260, -80),
        box("B", 350, 380, 23),
        box("C", 560, 140),
        box("D", 660, 230, 23),
      ],
      plotW,
      plotH,
    );
    expect(placed).toHaveLength(5);
    expectNoOverlap(placed, plotW, plotH);
    const byId = new Map(placed.map((p) => [p.id, p]));
    expect(byId.get("0")?.dotInView).toBe(false);
    expect(byId.get("0")?.lx).toBeLessThan(40); // clamped to left edge
    expect(byId.get("B")?.dotInView).toBe(true);
    expect(offViewArrow(-900, -300, plotW, plotH).prefix).toBe("←");
    expect(offViewArrow(350, -50, plotW, plotH).prefix).toBe("↑");
    expect(offViewArrow(900, 200, plotW, plotH).suffix).toBe("→");
    expect(offViewArrow(350, 200, plotW, plotH).prefix).toBe("");
  });

  test("right-edge cluster (main D + subdivision a/b/c + target) spreads out", () => {
    // Mirrors the reported default screen: D badge at the right
    // edge with a/b/c subdivision tags and a target tag all wanting
    // the same corner on a phone-width plot.
    const plotW = 330;
    const plotH = 380;
    const placed = layoutWaveLabels(
      [
        box("C", 250, 150, -17, 0),
        box("D", 318, 235, 23, 0),
        box("a", 300, 250, 34, 2, 16),
        box("b", 312, 225, 34, 2, 16),
        box("c", 322, 240, 34, 2, 16),
        box("target", 250, 228, -9, 6, 90),
      ],
      plotW,
      plotH,
    );
    expect(placed).toHaveLength(6);
    expectNoOverlap(placed, plotW, plotH);
  });

  test("edge tags escape the top-left legend obstacle", () => {
    // Default screen: ←A / ←(0) / ←(2) all clamp to the top-left
    // corner where the OHLC legend sits; they must move below it.
    const plotW = 760;
    const plotH = 460;
    const legend = { x: 0, y: 0, width: 400, height: 78 };
    const placed = layoutWaveLabels(
      [
        box("A", -300, -120),
        box("(0)", -900, -400, -24, 1, 40),
        box("(2)", -500, -200, -24, 1, 40),
        box("B", 380, 400, 23),
      ],
      plotW,
      plotH,
      [legend],
    );
    expect(placed).toHaveLength(4);
    expectNoOverlap(placed, plotW, plotH);
    for (const p of placed) {
      const underLegend =
        p.lx - p.width / 2 < legend.width && p.ly - p.height / 2 < legend.height;
      expect(underLegend).toBe(false);
    }
  });

  test("duplicate labels (W-X-Y-X-Z) both survive placement", () => {
    const placed = layoutWaveLabels(
      [
        box("W-1", 100, 100), box("X-1", 200, 200, 23),
        box("Y", 300, 120), box("X-2", 400, 210, 23), box("Z", 500, 110),
      ],
      700,
      420,
    );
    expect(placed.filter((p) => p.id.startsWith("X"))).toHaveLength(2);
    expectNoOverlap(placed, 700, 420);
  });
});
