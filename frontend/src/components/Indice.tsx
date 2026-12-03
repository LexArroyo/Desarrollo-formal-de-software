import { CloudSun, Ship, Siren, Waves } from 'lucide-react';
import { cx } from './ui';

const COLOR: Record<string, string> = { VERDE: 'var(--exito)', AMBAR: 'var(--ambar)', ROJO: 'var(--peligro)' };

export function semaforoDe(score: number, clasificacion?: string) {
  if (clasificacion === 'RESTRINGIDO' || clasificacion === 'NO_RECOMENDADO') return 'ROJO';
  if (clasificacion === 'PRECAUCION') return 'AMBAR';
  if (clasificacion === 'RECOMENDADO') return 'VERDE';
  return score >= 75 ? 'VERDE' : score >= 55 ? 'AMBAR' : 'ROJO';
}

/** Indicador circular (Gauge) del Índice de Seguridad Fluvial — CU-04 paso 3. */
export function Medidor({ score, semaforo, tam = 150, etiqueta }: { score: number; semaforo: string; tam?: number; etiqueta?: string }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const arco = c * 0.75;
  const lleno = arco * Math.max(0, Math.min(100, score)) / 100;
  return (
    <svg width={tam} height={tam} viewBox="0 0 100 100" role="img" aria-label={`Índice de seguridad ${score} por ciento`}>
      <g transform="rotate(135 50 50)">
        <circle cx="50" cy="50" r={r} fill="none" stroke="currentColor" strokeOpacity="0.1" strokeWidth="9" strokeDasharray={`${arco} ${c}`} strokeLinecap="round" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={COLOR[semaforo]} strokeWidth="9" strokeDasharray={`${lleno} ${c}`} strokeLinecap="round" style={{ transition: 'stroke-dasharray .8s ease' }} />
      </g>
      <text x="50" y="52" textAnchor="middle" fontSize="22" fontWeight="800" fill="currentColor">
        {score}%
      </text>
      <text x="50" y="66" textAnchor="middle" fontSize="7.5" fontWeight="700" fill={COLOR[semaforo]} style={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>
        {etiqueta ?? ''}
      </text>
    </svg>
  );
}

export function ChipIndice({ score, clasificacion, className }: { score: number; clasificacion?: string; className?: string }) {
  const s = semaforoDe(score, clasificacion);
  const tono = s === 'VERDE' ? 'bg-exito-suave text-exito' : s === 'AMBAR' ? 'bg-ambar-suave text-[oklch(0.45_0.1_60)]' : 'bg-peligro-suave text-peligro';
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold', tono, className)} title="Índice de Seguridad Fluvial">
      <span className="size-2 rounded-full" style={{ background: COLOR[s] }} />
      IS {score}%
    </span>
  );
}

const ICONOS: Record<string, typeof CloudSun> = { clima: CloudSun, marea: Waves, historial: Siren, lancha: Ship };

export function DesgloseIndice({ indice }: { indice: any }) {
  return (
    <ul className="space-y-2.5">
      {indice.factores.map((f: any) => {
        const Icono = ICONOS[f.clave] ?? CloudSun;
        const s = f.valor >= 75 ? 'VERDE' : f.valor >= 55 ? 'AMBAR' : 'ROJO';
        return (
          <li key={f.clave} className="flex items-start gap-3">
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-marea-suave text-marea">
              <Icono className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-semibold">{f.nombre}</span>
                <span className="tabular-nums text-xs text-tenue">
                  {Math.round(f.valor)} × {f.peso} = <b className="text-tinta">{f.aporte}</b>
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-tinta/10">
                <div className="h-full rounded-full" style={{ width: `${f.valor}%`, background: COLOR[s] }} />
              </div>
              <div className="mt-1 text-xs text-tenue">{f.descripcion}</div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
