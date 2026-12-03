/** Cliente HTTP de la API Ruta Segura (JWT en localStorage). */
export const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
export const API_BASE = `${API_URL}/api/v1`;
const CLAVE_TOKEN = 'rs.token';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public cuerpo: any,
  ) {
    super(message);
  }
}

export const sesion = {
  token: (): string | null => {
    try {
      return localStorage.getItem(CLAVE_TOKEN);
    } catch {
      return null;
    }
  },
  guardar: (t: string | null) => {
    try {
      if (t) localStorage.setItem(CLAVE_TOKEN, t);
      else localStorage.removeItem(CLAVE_TOKEN);
    } catch {
      /* almacenamiento no disponible */
    }
  },
};

type Opciones = { metodo?: string; cuerpo?: unknown; cabeceras?: Record<string, string>; formData?: FormData };

export async function api<T = any>(ruta: string, op: Opciones = {}): Promise<T> {
  const headers: Record<string, string> = { ...(op.cabeceras ?? {}) };
  const token = sesion.token();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (op.cuerpo !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${ruta}`, {
      method: op.metodo ?? (op.cuerpo !== undefined || op.formData ? 'POST' : 'GET'),
      headers,
      body: op.formData ?? (op.cuerpo !== undefined ? JSON.stringify(op.cuerpo) : undefined),
    });
  } catch {
    throw new ApiError(0, 'Sin conexión con el servidor. Revise su red e intente de nuevo.', null);
  }
  const texto = await res.text();
  let datos: any = null;
  try {
    datos = texto ? JSON.parse(texto) : null;
  } catch {
    datos = texto;
  }
  if (!res.ok) {
    if (res.status === 401 && token && !ruta.startsWith('/auth/login')) {
      sesion.guardar(null);
      window.dispatchEvent(new Event('rs:sesion-expirada'));
    }
    const msg = Array.isArray(datos?.message) ? datos.message.join('. ') : (datos?.message ?? `Error ${res.status}`);
    throw new ApiError(res.status, msg, datos);
  }
  return datos as T;
}

export const get = <T = any>(ruta: string) => api<T>(ruta);
export const post = <T = any>(ruta: string, cuerpo?: unknown, cabeceras?: Record<string, string>) => api<T>(ruta, { metodo: 'POST', cuerpo: cuerpo ?? {}, cabeceras });
export const patch = <T = any>(ruta: string, cuerpo?: unknown) => api<T>(ruta, { metodo: 'PATCH', cuerpo: cuerpo ?? {} });
export const del = <T = any>(ruta: string) => api<T>(ruta, { metodo: 'DELETE' });

export function mensajeError(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Ocurrió un error inesperado';
}
