// Times are seconds from the reference video's 05:00 frame (25 fps).
export const smooth = (t: number) => {
  t = Math.max(0, Math.min(1, t));
  return t * t * t * (10 + t * (-15 + 6 * t));
};
// Withdraw the outside fasteners before the cover, and the cover before
// the optical laminate. Reversing at any point retraces the same path.
export function layerTravel(progress:number, depth:number) {
  const delay=depth>2 ? 0 : depth>1.2 ? .105 : depth>.3 ? .295 :
    depth < -1.5 ? .16 : depth < -.6 ? .335 : .425;
  return depth*smooth((progress-delay)/.565);
}
const bell = (x: number, width: number) => Math.exp(-0.5 * (x / width) ** 2);
// The returning scan leaves two moving shoulders around the selected file.
// Their delay grows with distance, so the neighboring files keep moving during
// the first extraction and settle before the second extraction.
export function settlingWave(distance: number, time: number) {
  const age = time - 25.05 - Math.abs(distance) * 0.065;
  const envelope = Math.max(
    -0.42,
    2.15 - 0.17 * (Math.sqrt(distance * distance + 1) - 1),
  );
  const rise = smooth(age / 0.62);
  const ring = age > 0 ? Math.sin(age * 5.1) * Math.exp(-age * 1.3) : 0;
  return envelope * (rise + 0.18 * ring * smooth(age / 0.16));
}
// Adapted from RhineLabFilm's two independent slopes (film/lattice.py).
// Smooth through row zero so the crest and its illumination can move between
// tracks. The adjacent column has its own lower, much flatter shoulder.
export function shelfHeight(row:number, strength:number) {
  const d = Math.min(16,Math.abs(row))
  const x = d < 1 ? d*d*(2-d) : d
  const peak = 2.204 - (row < 0 ? .18*x + .097*smooth(d) : .176*x - .0013*x*x)
  const bank = 1.118 - .093*x - .21*Math.max(0,(.394-strength)/.144)
  const weight = Math.max(0,(strength-.394)/.606)
  return bank + (peak-bank)*weight
}

export function baselineSelectionWave(distance: number, age: number) {
  if (age < 0 || age > 3.2) return 0;
  return (
    0.8 *
    smooth(age / 0.2) *
    Math.exp(-age * 1.15) *
    Math.cos((distance - age * 8) * 0.58) *
    bell(distance - age * 8, 3.4)
  );
}

// Retained for the comparison experiments; the user chose the signed baseline.
export function selectionWave(distance: number, age: number) {
  return Math.max(0, baselineSelectionWave(distance, age));
}

// The source stays still while the crest expands around it. Squaring the
// positive cosine gives the ripple zero velocity at its leading/trailing edge.
export function rippleEnvelope(distance: number, age: number) {
  return (
    smooth(distance / 2.5) * Math.max(0, Math.cos((distance - age * 8) * 0.58))
  );
}

export function columnStrength(lane: number, focus: number, progress = 1) {
  const selected = 0.25 + 0.75 * bell(lane - focus, 0.55);
  return 1 + (selected - 1) * smooth(progress);
}

// A graceful, organic ambient swell across the archive array.
// Three incommensurate slow swells keep the surface softly breathing without harsh repetition.
// Maximum displacement is 0.19 (roughly 5% of a card's height).
export function idleWave(row: number, lane: number, time: number) {
  return (
    0.115 * Math.sin((time * Math.PI * 2) / 6.8 + row * 0.24 - lane * 0.52) +
    0.052 * Math.sin((time * Math.PI * 2) / 11.3 - row * 0.16 + lane * 0.34) +
    0.023 * Math.sin((time * Math.PI * 2) / 16.7 + row * 0.09 + lane * 0.21)
  );
}

export const INSPECTION_LIFT = 4.05;
const ALIGNMENT_EPSILON = 0.001;

// Hold altitude while facing back into the slot. Descent begins only once
// alignment is complete; this also applies to independently returning copies.
export function returnStep(angle: number, dt: number, reduced = false) {
  const next = angle * Math.exp(-dt * (reduced ? 35 : 7));
  return Math.abs(next) <= ALIGNMENT_EPSILON ? 0 : next;
}
export interface Spring {
  value: number;
  velocity: number;
}
export function damp(s: Spring, target: number, rate: number, dt: number) {
  const delta = s.value - target;
  const impulse = s.velocity + rate * delta;
  const decay = Math.exp(-rate * dt);
  s.value = target + (delta + impulse * dt) * decay;
  s.velocity = (s.velocity - rate * impulse * dt) * decay;
}
