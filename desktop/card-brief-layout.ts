import { clampInto, type Rect } from '../src/shared/dock-geometry.js';

/** Window decorations are unchanged. The extra width belongs only to the attached panel. */
export function expandCardForBrief(
  base: Rect,
  area: Rect,
  width: number,
  attachedSide?: 'left' | 'right',
) {
  const left = base.x - area.x;
  const right = area.x + area.width - base.x - base.width;
  const side = attachedSide ?? (right >= width || right >= left ? 'right' : 'left');
  const bounds = clampInto(
    { ...base, x: side === 'left' ? base.x - width : base.x, width: base.width + width },
    area,
  );
  return { side, bounds, base } as const;
}

/** Keep any moves and edge drags the person made while the brief was open. */
export function cardWithoutBrief(
  bounds: Rect,
  layout?: ReturnType<typeof expandCardForBrief>,
): Rect {
  if (!layout) return bounds;
  return {
    ...bounds,
    x: bounds.x + layout.base.x - layout.bounds.x,
    width: bounds.width + layout.base.width - layout.bounds.width,
  };
}
