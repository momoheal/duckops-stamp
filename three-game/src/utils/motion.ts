export function motionReduced() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
