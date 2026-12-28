const active = new WeakMap<HTMLElement, Animation>();

export function highlightLocation(target: Element | null | undefined) {
  if (!(target instanceof HTMLElement)) return;
  active.get(target)?.cancel();

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const tint = "inset 0 0 0 2px #8367d8, inset 0 0 26px #b9a4ff55";
  const frames = reduced ? [tint, tint] : [tint, "inset 0 0 0 2px #b9a4ff55", tint, "inset 0 0 0 2px transparent"];
  active.set(target, target.animate(
    frames.map(boxShadow => ({ boxShadow })),
    { duration: 1750, easing: "ease-out" },
  ));
}

export function locateAndHighlight(
  target: Element | null | undefined,
  options: ScrollIntoViewOptions = { block: "center" },
) {
  if (!target) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView(reduced ? { ...options, behavior: "instant" } : options);
  highlightLocation(target);
}
