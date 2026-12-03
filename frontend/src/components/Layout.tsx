import { Anchor, Bell, LogOut, Menu, Radar, Shield, Ship, Ticket, User, Wifi, WifiOff, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { get } from '../lib/api';
import { INICIO_POR_ROL, useAuth, type Rol } from '../lib/auth';
import { useEventoSocket } from '../lib/socket';
import { Cargando, cx } from './ui';

export function Logo({ claro }: { claro?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-2.5" aria-label="Ruta Segura — inicio">
      <img src="/icono.svg" alt="" className="size-9 rounded-xl" />
      <div className="leading-none">
        <div className={cx('font-display text-[17px] font-bold tracking-tight', claro && 'text-white')}>Ruta Segura</div>
        <div className="text-[9.5px] font-semibold uppercase tracking-[0.2em] text-marea">transporte fluvial · Buenaventura</div>
      </div>
    </Link>
  );
}

/** Avisos emergentes globales. */
export function avisar(texto: string, tono: 'exito' | 'peligro' | 'marea' | 'ambar' = 'marea') {
  window.dispatchEvent(new CustomEvent('rs:aviso', { detail: { texto, tono } }));
}

function Avisos() {
  const [lista, setLista] = useState<{ id: number; texto: string; tono: string }[]>([]);
  useEffect(() => {
    const fn = (e: Event) => {
      const d = (e as CustomEvent).detail;
      const id = Date.now() + Math.random();
      setLista((l) => [...l.slice(-3), { id, ...d }]);
      setTimeout(() => setLista((l) => l.filter((x) => x.id !== id)), 6000);
    };
    window.addEventListener('rs:aviso', fn);
    return () => window.removeEventListener('rs:aviso', fn);
  }, []);
  const tonos: Record<string, string> = { exito: 'bg-exito text-white', peligro: 'bg-peligro text-white', marea: 'bg-marea text-white', ambar: 'bg-ambar text-[oklch(0.25_0.05_60)]' };
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[2000] flex flex-col items-center gap-2 px-4">
      {lista.map((a) => (
        <div key={a.id} className={cx('pointer-events-auto max-w-md rounded-xl px-4 py-3 text-sm font-semibold shadow-xl', tonos[a.tono])}>
          {a.texto}
        </div>
      ))}
    </div>
  );
}

function useEnLinea() {
  const [enLinea, setEnLinea] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setEnLinea(true);
    const off = () => setEnLinea(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return enLinea;
}

function Campana() {
  const { usuario } = useAuth();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!usuario) return;
    get<{ total: number }>('/notificaciones/no-leidas')
      .then((r) => setN(r.total))
      .catch(() => undefined);
  }, [usuario]);
  useEventoSocket('notificacion', (x: any) => {
    setN((v) => v + 1);
    avisar(`${x.titulo}: ${x.mensaje}`.slice(0, 160), x.tipo === 'SOS' || x.tipo === 'SEGURIDAD' ? 'ambar' : 'marea');
  });
  if (!usuario) return null;
  return (
    <Link to="/notificaciones" onClick={() => setN(0)} className="relative rounded-xl p-2 text-tenue hover:bg-tinta/5 hover:text-tinta" aria-label={`Notificaciones${n ? `, ${n} sin leer` : ''}`}>
      <Bell className="size-5" />
      {n > 0 && <span className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-peligro px-1 text-[10px] font-bold text-white">{n > 9 ? '9+' : n}</span>}
    </Link>
  );
}

const NAV: Record<Rol | 'ANONIMO', { a: string; texto: string; icono: ReactNode }[]> = {
  ANONIMO: [{ a: '/', texto: 'Buscar viajes', icono: <Ship className="size-4" /> }],
  PASAJERO: [
    { a: '/', texto: 'Buscar viajes', icono: <Ship className="size-4" /> },
    { a: '/mis-viajes', texto: 'Mis viajes', icono: <Ticket className="size-4" /> },
  ],
  CAPITAN: [{ a: '/capitan', texto: 'Terminal del capitán', icono: <Anchor className="size-4" /> }],
  OPERADOR: [
    { a: '/operador', texto: 'Portal operador', icono: <Ship className="size-4" /> },
    { a: '/', texto: 'Buscador público', icono: <Ticket className="size-4" /> },
  ],
  AUTORIDAD: [{ a: '/dimar', texto: 'Consola DIMAR', icono: <Radar className="size-4" /> }],
  ADMIN: [
    { a: '/admin', texto: 'Administración', icono: <Shield className="size-4" /> },
    { a: '/dimar', texto: 'Consola DIMAR', icono: <Radar className="size-4" /> },
    { a: '/', texto: 'Buscador', icono: <Ship className="size-4" /> },
  ],
};

export function Layout() {
  const { usuario, salir } = useAuth();
  const enLinea = useEnLinea();
  const loc = useLocation();
  const nav = useNavigate();
  const [menu, setMenu] = useState(false);
  const oscuro = loc.pathname.startsWith('/capitan') || loc.pathname.startsWith('/dimar');
  const ancho = loc.pathname.startsWith('/dimar') || loc.pathname.startsWith('/admin') || loc.pathname.startsWith('/operador') ? 'max-w-[1500px]' : 'max-w-6xl';
  const enlaces = NAV[usuario?.rol ?? 'ANONIMO'];
  useEffect(() => setMenu(false), [loc.pathname]);

  return (
    <div className={cx('min-h-dvh', oscuro && 'oscuro')}>
      {!enLinea && (
        <div className="flex items-center justify-center gap-2 bg-ambar px-4 py-1.5 text-center text-xs font-bold text-[oklch(0.25_0.05_60)]">
          <WifiOff className="size-3.5" /> Sin conexión — mostrando datos guardados en el dispositivo; los registros se enviarán al recuperar la señal.
        </div>
      )}
      <header className="no-imprimir sticky top-0 z-[900] border-b border-borde bg-fondo/85 backdrop-blur">
        <div className={cx('mx-auto flex items-center justify-between gap-4 px-4 py-3 sm:px-6', ancho)}>
          <Logo />
          <nav className="hidden items-center gap-1 md:flex" aria-label="Principal">
            {enlaces.map((e) => (
              <NavLink key={e.a} to={e.a} end className={({ isActive }) => cx('flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold transition', isActive ? 'bg-marea-suave text-marea-oscura' : 'text-tenue hover:text-tinta')}>
                {e.icono}
                {e.texto}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-1">
            <span title={enLinea ? 'Conectado' : 'Sin conexión'} className={cx('hidden rounded-xl p-2 sm:block', enLinea ? 'text-exito' : 'text-ambar')}>
              {enLinea ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}
            </span>
            <Campana />
            {usuario ? (
              <>
                <Link to="/perfil" className="hidden items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm hover:bg-tinta/5 sm:flex">
                  <span className="grid size-8 place-items-center rounded-full bg-marea text-xs font-bold text-white dark:text-fondo">{usuario.nombreCompleto.slice(0, 1)}</span>
                  <span className="max-w-[140px] truncate font-semibold">{usuario.nombreCompleto.split(' ')[0]}</span>
                </Link>
                <button
                  onClick={() => {
                    salir();
                    nav('/');
                  }}
                  className="hidden rounded-xl p-2 text-tenue hover:bg-tinta/5 hover:text-tinta sm:block"
                  aria-label="Cerrar sesión"
                  title="Cerrar sesión"
                >
                  <LogOut className="size-4" />
                </button>
              </>
            ) : (
              <Link to="/ingresar" className="rounded-xl bg-marea px-4 py-2 text-sm font-bold text-white">
                Ingresar
              </Link>
            )}
            <button className="rounded-xl p-2 md:hidden" onClick={() => setMenu((m) => !m)} aria-label="Menú" aria-expanded={menu}>
              {menu ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </div>
        {menu && (
          <nav className="border-t border-borde px-4 py-3 md:hidden" aria-label="Menú móvil">
            {enlaces.map((e) => (
              <NavLink key={e.a} to={e.a} end className="flex items-center gap-2 rounded-xl px-3 py-3 font-semibold">
                {e.icono}
                {e.texto}
              </NavLink>
            ))}
            {usuario && (
              <>
                <NavLink to="/perfil" className="flex items-center gap-2 rounded-xl px-3 py-3 font-semibold">
                  <User className="size-4" /> Mi perfil
                </NavLink>
                <button onClick={() => { salir(); nav('/'); }} className="flex w-full items-center gap-2 rounded-xl px-3 py-3 font-semibold text-peligro">
                  <LogOut className="size-4" /> Cerrar sesión
                </button>
              </>
            )}
          </nav>
        )}
      </header>
      <main className={cx('mx-auto px-4 pt-6 pb-16 sm:px-6', ancho)}>
        <Outlet />
      </main>
      {!oscuro && (
        <footer className="no-imprimir border-t border-borde">
          <div className={cx('mx-auto flex flex-col justify-between gap-2 px-4 py-6 text-xs text-tenue sm:flex-row sm:px-6', ancho)}>
            <span>© 2026 Ruta Segura · Universidad del Pacífico — Ingeniería de Sistemas · Buenaventura</span>
            <span>Emergencias Guardacostas: línea 146 · Capitanía de Puerto de Buenaventura</span>
          </div>
        </footer>
      )}
      <Avisos />
    </div>
  );
}

/** Restringe una ruta a ciertos roles (RNF06). */
export function Protegida({ roles, children }: { roles?: Rol[]; children: ReactNode }) {
  const { usuario, cargando } = useAuth();
  const loc = useLocation();
  if (cargando) return <Cargando />;
  if (!usuario) return <Navigate to={`/ingresar?volver=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (roles && !roles.includes(usuario.rol)) return <Navigate to={INICIO_POR_ROL[usuario.rol]} replace />;
  return <>{children}</>;
}
