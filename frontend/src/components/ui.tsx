import { Loader2, X } from 'lucide-react';
import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variante = 'primario' | 'acento' | 'peligro' | 'suave' | 'fantasma' | 'exito';
const VARIANTES: Record<Variante, string> = {
  primario: 'bg-marea text-white hover:brightness-110 dark:text-fondo',
  acento: 'bg-ambar text-[oklch(0.25_0.05_60)] hover:brightness-105',
  peligro: 'bg-peligro text-white hover:brightness-110',
  exito: 'bg-exito text-white hover:brightness-110 dark:text-fondo',
  suave: 'bg-tarjeta text-tinta ring-1 ring-borde hover:ring-marea/50',
  fantasma: 'text-tenue hover:text-tinta hover:bg-tinta/5',
};

export function Boton({ variante = 'primario', cargando, grande, className, children, disabled, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: Variante; cargando?: boolean; grande?: boolean }) {
  return (
    <button
      {...p}
      disabled={disabled || cargando}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-bold transition disabled:cursor-not-allowed disabled:opacity-50',
        grande ? 'min-h-14 px-6 text-base' : 'min-h-10 px-4 text-sm',
        VARIANTES[variante],
        className,
      )}
    >
      {cargando && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Tarjeta({ className, children, ...p }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...p} className={cx('tarjeta p-5', className)}>
      {children}
    </div>
  );
}

export function Campo({ etiqueta, ayuda, error, children, className }: { etiqueta: string; ayuda?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1.5 block text-[12px] font-semibold uppercase tracking-wide text-tenue">{etiqueta}</span>
      {children}
      {ayuda && !error && <span className="mt-1 block text-xs text-tenue">{ayuda}</span>}
      {error && <span className="mt-1 block text-xs font-semibold text-peligro">{error}</span>}
    </label>
  );
}

export const Entrada = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx('campo', p.className)} />;
export const Selector = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx('campo', p.className)} />;
export const Texto = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx('campo', p.className)} />;

type Tono = 'marea' | 'ambar' | 'peligro' | 'exito' | 'neutro';
const TONOS: Record<Tono, string> = {
  marea: 'bg-marea-suave text-marea-oscura',
  ambar: 'bg-ambar-suave text-[oklch(0.45_0.1_60)] dark:text-ambar',
  peligro: 'bg-peligro-suave text-peligro',
  exito: 'bg-exito-suave text-exito',
  neutro: 'bg-tinta/8 text-tenue',
};
export function Insignia({ tono = 'neutro', children, className }: { tono?: Tono; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide', TONOS[tono], className)}>{children}</span>;
}

export function Aviso({ tono = 'marea', titulo, children, className }: { tono?: Tono; titulo?: ReactNode; children?: ReactNode; className?: string }) {
  const borde: Record<Tono, string> = { marea: 'border-marea/40', ambar: 'border-ambar/60', peligro: 'border-peligro/60', exito: 'border-exito/50', neutro: 'border-borde' };
  return (
    <div role={tono === 'peligro' ? 'alert' : 'status'} className={cx('rounded-xl border-l-4 px-4 py-3 text-sm', TONOS[tono], borde[tono], className)}>
      {titulo && <div className="font-bold">{titulo}</div>}
      {children && <div className={cx(!!titulo && 'mt-0.5', 'opacity-90')}>{children}</div>}
    </div>
  );
}

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-sm text-tenue">
      <Loader2 className="size-5 animate-spin text-marea" /> {texto}
    </div>
  );
}

export function Vacio({ icono, titulo, children }: { icono?: ReactNode; titulo: string; children?: ReactNode }) {
  return (
    <div className="py-10 text-center">
      {icono && <div className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-marea-suave text-marea">{icono}</div>}
      <div className="font-display text-lg font-semibold">{titulo}</div>
      {children && <div className="mx-auto mt-1 max-w-md text-sm text-tenue">{children}</div>}
    </div>
  );
}

export function Dato({ etiqueta, valor, detalle, tono, icono }: { etiqueta: string; valor: ReactNode; detalle?: ReactNode; tono?: Tono; icono?: ReactNode }) {
  return (
    <div className="tarjeta p-4">
      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-tenue">
        {etiqueta}
        {icono && <span className={cx('grid size-7 place-items-center rounded-lg', TONOS[tono ?? 'marea'])}>{icono}</span>}
      </div>
      <div className="mt-1.5 text-2xl font-extrabold tabular-nums">{valor}</div>
      {detalle && <div className="mt-0.5 text-xs text-tenue">{detalle}</div>}
    </div>
  );
}

export function Pestanas<T extends string>({ opciones, valor, cambiar, className }: { opciones: { id: T; texto: string; icono?: ReactNode; contador?: number }[]; valor: T; cambiar: (v: T) => void; className?: string }) {
  return (
    <div role="tablist" className={cx('flex gap-1 overflow-x-auto rounded-xl bg-tinta/5 p-1', className)}>
      {opciones.map((o) => (
        <button
          key={o.id}
          role="tab"
          aria-selected={valor === o.id}
          onClick={() => cambiar(o.id)}
          className={cx('flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold transition', valor === o.id ? 'bg-tarjeta text-tinta shadow-sm' : 'text-tenue hover:text-tinta')}
        >
          {o.icono}
          {o.texto}
          {!!o.contador && <span className="rounded-full bg-peligro px-1.5 text-[10px] text-white">{o.contador}</span>}
        </button>
      ))}
    </div>
  );
}

export function Modal({ abierto, cerrar, titulo, children, ancho = 'max-w-lg' }: { abierto: boolean; cerrar: () => void; titulo: string; children: ReactNode; ancho?: string }) {
  useEffect(() => {
    if (!abierto) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && cerrar();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [abierto, cerrar]);
  if (!abierto) return null;
  return (
    <div className="fixed inset-0 z-[1000] grid place-items-center bg-black/45 p-4" onClick={cerrar}>
      <div role="dialog" aria-modal="true" aria-label={titulo} className={cx('tarjeta max-h-[92dvh] w-full overflow-y-auto bg-tarjeta p-5', ancho)} onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="text-xl font-semibold">{titulo}</h2>
          <button onClick={cerrar} aria-label="Cerrar" className="rounded-lg p-1.5 text-tenue hover:bg-tinta/5">
            <X className="size-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Tabla({ columnas, children, vacio }: { columnas: ReactNode[]; children: ReactNode; vacio?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-xl ring-1 ring-borde">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="bg-tinta/5 text-[11px] uppercase tracking-wide text-tenue">
          <tr>
            {columnas.map((c, i) => (
              <th key={i} className="px-3 py-2.5 font-semibold">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-borde">{children}</tbody>
      </table>
      {vacio && <div className="py-8 text-center text-sm text-tenue">Sin registros</div>}
    </div>
  );
}

export function Encabezado({ antetitulo, titulo, children, acciones }: { antetitulo?: string; titulo: string; children?: ReactNode; acciones?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {antetitulo && <p className="text-[12px] font-semibold uppercase tracking-[0.2em] text-marea">{antetitulo}</p>}
        <h1 className="mt-1 text-3xl font-semibold text-balance sm:text-4xl">{titulo}</h1>
        {children && <p className="mt-2 max-w-2xl text-tenue">{children}</p>}
      </div>
      {acciones}
    </div>
  );
}
