import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { animateRoll } from '../apps/web/src/features/hand/roll-animation';

describe('revelación visual de las tiradas', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); });
  afterEach(() => { vi.useRealTimers(); });

  it.each([{ sides: 6, faces: [6] }, { sides: 5, faces: [5, 2, 5] }])('anima $faces dentro de su rango y termina una sola vez', roll => {
    const frames: number[][] = [], finish = vi.fn();
    const original = [...roll.faces];
    animateRoll(roll, frame => frames.push(frame), finish);
    vi.advanceTimersByTime(500);
    expect(finish).not.toHaveBeenCalled();
    expect(frames.length).toBeGreaterThan(5);
    for (const [i, frame] of frames.entries()) {
      expect(frame).toHaveLength(roll.faces.length);
      frame.forEach((face, die) => {
        expect(Number.isInteger(face) && face >= 1 && face <= roll.sides).toBe(true);
        if (i) expect(face).not.toBe(frames[i - 1]![die]);
      });
    }
    vi.advanceTimersByTime(570);
    if (roll.faces.length === 3) {
      expect(frames.at(-1)![0]).toBe(original[0]);
      expect(finish).not.toHaveBeenCalled();
    }
    vi.advanceTimersByTime(1000);
    expect(finish).toHaveBeenCalledTimes(1);
    expect(roll.faces).toEqual(original);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancela sin publicar un resultado ni dejar temporizadores al cerrar', () => {
    const draw = vi.fn(), finish = vi.fn();
    const cancel = animateRoll({ sides: 6, faces: [2] }, draw, finish);
    cancel();
    vi.runAllTimers();
    expect(draw).toHaveBeenCalledTimes(1);
    expect(finish).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});