/**
 * Pure calculations for the slider drag gesture (PTE-AUD-021, Stage 3A).
 *
 * The slider uses React Native's responder system directly (View responder props), not
 * PanResponder, so there is no `gestureState`. Movement is derived from the `pageX` / `pageY`
 * of the touch event against the values recorded at touch start, and positions on the track
 * from `locationX` (relative to the track, whose children do not receive touches).
 */

/** Movement (dp) before the gesture direction is decided. */
export const SLIDER_AXIS_SLOP = 8;
/** Horizontal movement must exceed the vertical movement by this factor to capture the drag. */
export const SLIDER_AXIS_RATIO = 1.5;
/** Movement (dp) at or below which a touch that ends counts as a tap. */
export const SLIDER_TAP_SLOP = 8;

export type SliderAxis = 'undecided' | 'horizontal' | 'vertical';

function decimalsOf(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const text = String(value);
  const exp = text.match(/e-(\d+)$/i);
  if (exp) return Number(exp[1]);
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : text.length - dot - 1;
}

/** Decimal places that keep step arithmetic exact for display and comparison (max 10). */
export function stepDecimals(min: number, step: number): number {
  return Math.min(10, Math.max(decimalsOf(min), decimalsOf(step)));
}

/**
 * Snaps `raw` to the nearest of `min + k * step` within [min, max]. When the range is not a
 * whole number of steps, `max` itself is also a stop, so it stays reachable (the plus and minus
 * buttons reach it by clamping too). Floating-point error is rounded away to the step's decimal
 * places.
 */
export function quantize(raw: number, min: number, max: number, step: number): number {
  if (!Number.isFinite(raw)) return min;
  if (!(max > min)) return min;
  const clamped = Math.min(max, Math.max(min, raw));
  if (!(step > 0) || !Number.isFinite(step)) return clamped;
  const decimals = stepDecimals(min, step);
  const kMax = Math.floor((max - min) / step + 1e-9);
  const k = Math.min(kMax, Math.max(0, Math.round((clamped - min) / step)));
  const onGrid = Number((min + k * step).toFixed(decimals));
  const best = Math.abs(max - clamped) < Math.abs(clamped - onGrid) ? max : onGrid;
  return Number(best.toFixed(Math.max(decimals, stepDecimals(max, step))));
}

/**
 * Fraction of the track at physical x position `x` (0 at the start edge). In right-to-left
 * layouts the start edge is on the right, so the fraction is mirrored. Returns undefined
 * while the track has no measured width.
 */
export function fractionFromX(x: number, width: number, rtl: boolean): number | undefined {
  if (!(width > 0) || !Number.isFinite(x)) return undefined;
  const f = Math.min(1, Math.max(0, x / width));
  return rtl ? 1 - f : f;
}

export function valueFromX(
  x: number,
  width: number,
  min: number,
  max: number,
  step: number,
  rtl: boolean
): number | undefined {
  const f = fractionFromX(x, width, rtl);
  if (f === undefined) return undefined;
  return quantize(min + f * (max - min), min, max, step);
}

/** Decides whether a movement from the touch start is a horizontal drag or a vertical scroll. */
export function decideAxis(dx: number, dy: number): SliderAxis {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (Math.max(ax, ay) < SLIDER_AXIS_SLOP) return 'undecided';
  return ax > SLIDER_AXIS_RATIO * ay ? 'horizontal' : 'vertical';
}

/** Fraction (0–1) of the range that `value` represents, for drawing the fill and thumb. */
export function fractionOfValue(value: number, min: number, max: number): number {
  if (!(max > min)) return 0;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}
