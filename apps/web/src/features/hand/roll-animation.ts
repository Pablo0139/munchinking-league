/** Cosmetic frames only. The caller supplies the already committed result; no frame is sent to the API. */
export function animateRoll(roll: { sides: number; faces: readonly number[] },
  draw: (faces: number[]) => void, finish: () => void) {
  const start = performance.now();
  let previous: number[] = [];
  let timer: ReturnType<typeof setTimeout>;
  function tick() {
    const elapsed = performance.now() - start;
    const stopAt = (index: number) => 950 + index * 180;
    if (elapsed >= stopAt(roll.faces.length - 1)) { finish(); return; }
    previous = roll.faces.map((final, i) => {
      if (elapsed >= stopAt(i)) return final;
      const last = previous[i];
      // Pick a different in-range face every frame, so even a single die visibly turns.
      return last === undefined ? 1 + Math.floor(Math.random() * roll.sides)
        : 1 + (last + Math.floor(Math.random() * (roll.sides - 1))) % roll.sides;
    });
    draw(previous);
    timer = setTimeout(tick, elapsed < 650 ? 55 : 95);
  }
  tick();
  return () => clearTimeout(timer);
}