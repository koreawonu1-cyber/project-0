// Wave-label placement for the chart overlay.
//
// Every Elliott label (main count 0-1-2-3-4-5/A-E, parent-degree
// (1)-(5), subdivision i-v/a-c, alternate, history years) must stay
// visible: a pivot outside the viewport still gets an edge-clamped
// tag with a direction arrow, and labels that would collide are
// shifted (vertically first, then horizontally) until their boxes
// no longer overlap. The dot itself never moves — it stays on the
// exact candle extreme; only the text tag is displaced, with a
// leader line drawn by the caller when the displacement is large.

export interface WaveLabelBox {
  id: string;
  /** Tag text, already carrying any off-view direction arrow. */
  text: string;
  /** Exact pivot position in plot pixels (may be off-plot). */
  dotX: number;
  dotY: number;
  /** Preferred vertical offset of the tag centre from the dot. */
  prefDy: number;
  width: number;
  height: number;
  /** Lower wins: main count first, captions/targets last. */
  priority: number;
}

export interface PlacedWaveLabel extends WaveLabelBox {
  /** Tag centre in plot pixels, always inside the plot. */
  lx: number;
  ly: number;
  /** Pivot itself is inside the plot (dot + leader line make sense). */
  dotInView: boolean;
}

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));

function overlapArea(
  a: { lx: number; ly: number; width: number; height: number },
  b: { lx: number; ly: number; width: number; height: number },
): number {
  // +5 padding: tags whose boxes merely touch (2px gap) read as
  // one stacked blob at the plot edge (←B over ←3), so placement
  // keeps a visible minimum gap between neighbouring tags.
  const ox =
    Math.min(a.lx + a.width / 2, b.lx + b.width / 2) -
    Math.max(a.lx - a.width / 2, b.lx - b.width / 2) +
    5;
  const oy =
    Math.min(a.ly + a.height / 2, b.ly + b.height / 2) -
    Math.max(a.ly - a.height / 2, b.ly - b.height / 2) +
    5;
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

/** Fixed UI chrome over the plot (OHLC legend, toggle pills) that
 *  labels must not hide under. Top-left origin, plot pixels. */
export interface LabelObstacle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function layoutWaveLabels(
  boxes: WaveLabelBox[],
  plotW: number,
  plotH: number,
  obstacles: LabelObstacle[] = [],
): PlacedWaveLabel[] {
  const placed: PlacedWaveLabel[] = [];
  const obstacleRects = obstacles.map((o) => ({
    lx: o.x + o.width / 2,
    ly: o.y + o.height / 2,
    width: o.width,
    height: o.height,
  }));
  const order = boxes
    .map((box, i) => ({ box, i }))
    .sort((a, b) => {
      if (a.box.priority !== b.box.priority)
        return a.box.priority - b.box.priority;
      const aIn =
        a.box.dotX >= 0 && a.box.dotX <= plotW && a.box.dotY >= 0 && a.box.dotY <= plotH;
      const bIn =
        b.box.dotX >= 0 && b.box.dotX <= plotW && b.box.dotY >= 0 && b.box.dotY <= plotH;
      if (aIn !== bIn) return aIn ? -1 : 1;
      return a.i - b.i;
    });

  for (const { box } of order) {
    const halfW = Math.min(box.width, Math.max(10, plotW - 2)) / 2;
    const halfH = box.height / 2;
    const wantX = clamp(box.dotX, halfW + 1, Math.max(halfW + 1, plotW - halfW - 1));
    const wantY = clamp(
      box.dotY + box.prefDy,
      halfH + 1,
      Math.max(halfH + 1, plotH - halfH - 1),
    );
    // Candidate displacements, cheapest first. Vertical moves cost
    // less than horizontal ones so a tag stays over its own pivot
    // column whenever there is room above/below.
    const candidates: { lx: number; ly: number; cost: number }[] = [];
    for (let dyStep = -10; dyStep <= 10; dyStep++) {
      for (let dxStep = -4; dxStep <= 4; dxStep++) {
        const dx = dxStep * (box.width + 10);
        const dy = dyStep * (box.height + 7);
        const lx = wantX + dx;
        const ly = wantY + dy;
        if (lx - halfW < 0 || lx + halfW > plotW) continue;
        if (ly - halfH < 0 || ly + halfH > plotH) continue;
        candidates.push({ lx, ly, cost: Math.hypot(dx * 1.35, dy) });
      }
    }
    candidates.sort((a, b) => a.cost - b.cost);
    let best: { lx: number; ly: number } | null = null;
    let bestScore = Infinity;
    for (const cand of candidates) {
      const rect = { ...cand, width: box.width, height: box.height };
      let overlap = 0;
      for (const other of placed) overlap += overlapArea(rect, other);
      for (const other of obstacleRects) overlap += overlapArea(rect, other);
      if (overlap === 0) {
        best = cand;
        break;
      }
      const score = overlap + cand.cost * 0.05;
      if (score < bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    const chosen = best ?? { lx: wantX, ly: wantY };
    placed.push({
      ...box,
      lx: chosen.lx,
      ly: chosen.ly,
      dotInView:
        box.dotX >= 0 && box.dotX <= plotW && box.dotY >= 0 && box.dotY <= plotH,
    });
  }
  return placed;
}

/** Direction arrow for a pivot outside the plot; "" when in view. */
export function offViewArrow(
  dotX: number,
  dotY: number,
  plotW: number,
  plotH: number,
): { prefix: string; suffix: string } {
  if (dotX < 0) return { prefix: "←", suffix: "" };
  if (dotX > plotW) return { prefix: "", suffix: "→" };
  if (dotY < 0) return { prefix: "↑", suffix: "" };
  if (dotY > plotH) return { prefix: "↓", suffix: "" };
  return { prefix: "", suffix: "" };
}

/** Rough rendered text width: wide (Hangul/CJK) glyphs ~1em, rest ~0.62em. */
export function estimateTextWidth(text: string, fontSize: number): number {
  let w = 0;
  for (const ch of text) {
    w += /[ᄀ-ᇿ㄰-㆏가-힣一-鿿]/.test(ch)
      ? fontSize
      : fontSize * 0.62;
  }
  return w;
}
