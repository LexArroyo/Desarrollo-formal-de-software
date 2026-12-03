import { cx } from './ui';

/** RF14 / RF15: mapa de asientos de la lancha (proa arriba, 4 puestos por fila). */
export function MapaAsientos({ asientos, ocupados, bloqueados, seleccion, alternar, maximo }: { asientos: string[]; ocupados: string[]; bloqueados: string[]; seleccion: string[]; alternar: (a: string) => void; maximo: number }) {
  const filas: string[][] = [];
  for (let i = 0; i < asientos.length; i += 4) filas.push(asientos.slice(i, i + 4));
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-4 text-[11px] text-tenue">
        <Leyenda clase="bg-tarjeta ring-1 ring-borde" texto="Disponible" />
        <Leyenda clase="bg-ambar" texto="Tu selección" />
        <Leyenda clase="bg-tinta/15" texto="Ocupado" />
        <Leyenda clase="bg-tinta/15 bg-[repeating-linear-gradient(45deg,transparent,transparent_3px,rgba(0,0,0,.12)_3px,rgba(0,0,0,.12)_5px)]" texto="En compra" />
      </div>
      <div className="mx-auto max-w-[280px] rounded-t-[120px] rounded-b-3xl bg-crema px-5 pt-14 pb-5 ring-1 ring-borde">
        <div className="mb-4 text-center text-[10px] font-bold uppercase tracking-[0.3em] text-tenue">Proa</div>
        <div className="space-y-2">
          {filas.map((fila, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_14px_1fr_1fr] gap-2">
              {fila.flatMap((a, j) => {
                const ocupado = ocupados.includes(a);
                const bloqueado = bloqueados.includes(a);
                const mio = seleccion.includes(a);
                const deshabilitado = ocupado || bloqueado;
                const pasillo = j === 2 ? [<span key={`pasillo-${a}`} aria-hidden />] : [];
                return [
                  ...pasillo,
                    <button
                      key={a}
                      type="button"
                      disabled={deshabilitado}
                      onClick={() => alternar(a)}
                      aria-pressed={mio}
                      aria-label={`Asiento ${a}${ocupado ? ' ocupado' : bloqueado ? ' en compra' : ''}`}
                      className={cx(
                        'h-10 rounded-lg text-xs font-bold transition',
                        ocupado && 'cursor-not-allowed bg-tinta/15 text-tinta/35',
                        bloqueado && 'cursor-not-allowed bg-tinta/15 bg-[repeating-linear-gradient(45deg,transparent,transparent_3px,rgba(0,0,0,.12)_3px,rgba(0,0,0,.12)_5px)] text-tinta/35',
                        mio && 'bg-ambar text-[oklch(0.25_0.05_60)] shadow',
                        !ocupado && !bloqueado && !mio && 'bg-tarjeta ring-1 ring-borde hover:ring-marea',
                      )}
                    >
                      {a}
                    </button>,
                ];
              })}
            </div>
          ))}
        </div>
        <div className="mt-4 text-center text-[10px] font-bold uppercase tracking-[0.3em] text-tenue">Popa · motores</div>
      </div>
    </div>
  );
}

function Leyenda({ clase, texto }: { clase: string; texto: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={cx('size-3.5 rounded', clase)} />
      {texto}
    </span>
  );
}
