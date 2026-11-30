import { useEffect, useState, type ReactNode } from 'react';
import type { trpcClient } from '../../lib/trpc';
import { animateRoll } from './roll-animation';

type Roll = NonNullable<Awaited<ReturnType<typeof trpcClient.cards.play.mutate>>['roll']>;
const motionPreference = '(prefers-reduced-motion: reduce)';

export function RollReveal({ roll, children }: { roll: Roll; children: ReactNode }) {
  const [settled, setSettled] = useState(() => !!window.matchMedia?.(motionPreference).matches);
  const [frame, setFrame] = useState<number[]>([]);
  useEffect(() => {
    if (settled) return;
    const preference = window.matchMedia?.(motionPreference);
    const finish = () => setSettled(true);
    if (preference?.matches) { finish(); return; }
    const onPreference = (event: MediaQueryListEvent) => { if (event.matches) finish(); };
    preference?.addEventListener('change', onPreference);
    const stop = animateRoll(roll, setFrame, finish);
    return () => { stop(); preference?.removeEventListener('change', onPreference); };
  }, [roll, settled]);

  return <>
    <section className="ml-roll" aria-label="Tirada de dados" data-phase={settled ? 'final' : 'rolling'}>
      <h3>{roll.faces.length === 1 ? 'Tirada de un dado' : `Tirada de ${roll.faces.length} dados`} · D{roll.sides}</h3>
      <div className="ml-roll__dice" aria-hidden="true">
        {roll.faces.map((face, i) => <span key={i} className="ml-roll__face">{settled ? face : frame[i] ?? '–'}</span>)}
      </div>
      <p role="status" aria-atomic="true">{settled ? roll.summary : 'Tirando los dados…'}</p>
    </section>
    {settled && children}
  </>;
}