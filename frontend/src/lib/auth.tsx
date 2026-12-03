import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, sesion } from './api';
import { reconectarSocket } from './socket';

export type Rol = 'PASAJERO' | 'CAPITAN' | 'OPERADOR' | 'AUTORIDAD' | 'ADMIN';

export interface Usuario {
  idUsuario: string;
  nombreCompleto: string;
  correo: string;
  telefono: string;
  rol: Rol;
  activo: boolean;
  tipoDocumento: string | null;
  numDocumento: string | null;
  comunidadResidencia: string | null;
  tipoUsuario: 'TURISTA' | 'COMUNITARIO';
  estadoVerificacion: 'SIN_DOCUMENTO' | 'PENDIENTE' | 'VERIFICADO' | 'RECHAZADO';
  licenciaDimar: string | null;
  empresaId: string | null;
  empresa?: { idEmpresa: string; razonSocial: string; estado: string; color: string } | null;
}

interface Ctx {
  usuario: Usuario | null;
  cargando: boolean;
  entrar: (identificador: string, password: string) => Promise<Usuario>;
  establecer: (token: string, usuario: Usuario) => void;
  salir: () => void;
  recargar: () => Promise<void>;
}

const AuthContext = createContext<Ctx | null>(null);

export const INICIO_POR_ROL: Record<Rol, string> = {
  PASAJERO: '/',
  CAPITAN: '/capitan',
  OPERADOR: '/operador',
  AUTORIDAD: '/dimar',
  ADMIN: '/admin',
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [cargando, setCargando] = useState(true);

  const recargar = useCallback(async () => {
    if (!sesion.token()) {
      setUsuario(null);
      return;
    }
    try {
      setUsuario(await api<Usuario>('/auth/perfil'));
    } catch {
      setUsuario(null);
    }
  }, []);

  useEffect(() => {
    recargar().finally(() => setCargando(false));
    const expirada = () => setUsuario(null);
    window.addEventListener('rs:sesion-expirada', expirada);
    return () => window.removeEventListener('rs:sesion-expirada', expirada);
  }, [recargar]);

  const establecer = useCallback((token: string, u: Usuario) => {
    sesion.guardar(token);
    setUsuario(u);
    reconectarSocket();
  }, []);

  const entrar = useCallback(
    async (identificador: string, password: string) => {
      const r = await api<{ token: string; usuario: Usuario }>('/auth/login', { cuerpo: { identificador, password } });
      establecer(r.token, r.usuario);
      return r.usuario;
    },
    [establecer],
  );

  const salir = useCallback(() => {
    sesion.guardar(null);
    setUsuario(null);
    reconectarSocket();
  }, []);

  const valor = useMemo(() => ({ usuario, cargando, entrar, establecer, salir, recargar }), [usuario, cargando, entrar, establecer, salir, recargar]);
  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const c = useContext(AuthContext);
  if (!c) throw new Error('useAuth fuera de AuthProvider');
  return c;
}
