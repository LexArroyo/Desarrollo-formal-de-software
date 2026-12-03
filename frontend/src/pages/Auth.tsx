import { Anchor, KeyRound, Radar, Shield, Ship, User } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { avisar } from '../components/Layout';
import { Aviso, Boton, Campo, Entrada, Selector, Tarjeta } from '../components/ui';
import { api, mensajeError } from '../lib/api';
import { INICIO_POR_ROL, useAuth, type Usuario } from '../lib/auth';

function Marco({ titulo, subtitulo, children }: { titulo: string; subtitulo?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-md py-6">
      <h1 className="text-3xl font-semibold">{titulo}</h1>
      {subtitulo && <p className="mt-2 text-tenue">{subtitulo}</p>}
      <Tarjeta className="mt-6">{children}</Tarjeta>
    </div>
  );
}

const DEMO = [
  { correo: 'pasajero@rutasegura.co', rol: 'Pasajero comunitario', icono: <User className="size-4" /> },
  { correo: 'capitan@rutasegura.co', rol: 'Capitán (El Pacífico)', icono: <Anchor className="size-4" /> },
  { correo: 'operador@rutasegura.co', rol: 'Operador / cooperativa', icono: <Ship className="size-4" /> },
  { correo: 'dimar@rutasegura.co', rol: 'Autoridad DIMAR', icono: <Radar className="size-4" /> },
  { correo: 'admin@rutasegura.co', rol: 'Administrador', icono: <Shield className="size-4" /> },
];

export function Ingresar() {
  const { entrar } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [identificador, setId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  async function enviar(e?: FormEvent, cred?: { id: string; pw: string }) {
    e?.preventDefault();
    setError(null);
    setCargando(true);
    try {
      const u = await entrar(cred?.id ?? identificador, cred?.pw ?? password);
      nav(params.get('volver') ?? INICIO_POR_ROL[u.rol], { replace: true });
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setCargando(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-4xl gap-6 py-6 md:grid-cols-2">
      <div>
        <h1 className="text-3xl font-semibold">Ingresar</h1>
        <p className="mt-2 text-tenue">Con tu correo electrónico o número de celular.</p>
        <Tarjeta className="mt-6">
          <form onSubmit={enviar} className="space-y-4">
            <Campo etiqueta="Correo o teléfono">
              <Entrada autoComplete="username" value={identificador} onChange={(e) => setId(e.target.value)} required placeholder="tu@correo.co o 3151234567" />
            </Campo>
            <Campo etiqueta="Contraseña">
              <Entrada type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </Campo>
            {error && <Aviso tono="peligro">{error}</Aviso>}
            <Boton type="submit" grande className="w-full" cargando={cargando}>
              Ingresar
            </Boton>
          </form>
          <div className="mt-4 flex justify-between text-sm">
            <Link to="/recuperar" className="font-semibold text-marea">
              ¿Olvidaste tu contraseña?
            </Link>
            <Link to="/registro" className="font-semibold text-marea">
              Crear cuenta
            </Link>
          </div>
        </Tarjeta>
      </div>
      <div>
        <h2 className="text-xl font-semibold">Cuentas de demostración</h2>
        <p className="mt-1 text-sm text-tenue">
          Contraseña común: <code className="rounded bg-tinta/10 px-1.5 py-0.5 font-bold">RutaSegura2026*</code>
        </p>
        <ul className="mt-4 space-y-2">
          {DEMO.map((d) => (
            <li key={d.correo}>
              <button onClick={() => enviar(undefined, { id: d.correo, pw: 'RutaSegura2026*' })} disabled={cargando} className="tarjeta flex w-full items-center gap-3 p-3 text-left transition hover:ring-2 hover:ring-marea/40">
                <span className="grid size-9 place-items-center rounded-lg bg-marea-suave text-marea">{d.icono}</span>
                <span>
                  <span className="block text-sm font-bold">{d.rol}</span>
                  <span className="block text-xs text-tenue">{d.correo}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function Registro() {
  const { establecer } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ nombreCompleto: '', correo: '', telefono: '', password: '', confirmar: '', tipoUsuario: 'TURISTA', comunidadResidencia: '' });
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (f.password !== f.confirmar) return setError('Las contraseñas no coinciden');
    setError(null);
    setCargando(true);
    try {
      const { confirmar, ...datos } = f;
      void confirmar;
      const r = await api<{ token: string; usuario: Usuario }>('/auth/registro', { cuerpo: { ...datos, comunidadResidencia: datos.comunidadResidencia || undefined } });
      establecer(r.token, r.usuario);
      avisar('¡Cuenta creada! Bienvenido a Ruta Segura', 'exito');
      nav(f.tipoUsuario === 'COMUNITARIO' ? '/perfil' : '/');
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setCargando(false);
    }
  }

  return (
    <Marco titulo="Crear cuenta" subtitulo="Regístrate para comprar tiquetes, recibir notificaciones y seguir tus viajes.">
      <form onSubmit={enviar} className="space-y-4">
        <Campo etiqueta="Nombre completo">
          <Entrada value={f.nombreCompleto} onChange={(e) => setF({ ...f, nombreCompleto: e.target.value })} required minLength={3} autoComplete="name" />
        </Campo>
        <Campo etiqueta="Correo electrónico">
          <Entrada type="email" value={f.correo} onChange={(e) => setF({ ...f, correo: e.target.value })} required autoComplete="email" />
        </Campo>
        <Campo etiqueta="Celular">
          <Entrada type="tel" value={f.telefono} onChange={(e) => setF({ ...f, telefono: e.target.value })} required pattern="\+?\d{7,15}" placeholder="3151234567" autoComplete="tel" />
        </Campo>
        <Campo etiqueta="Tipo de usuario" ayuda="La tarifa comunitaria aplica a residentes del Distrito y consejos comunitarios, previa verificación del documento.">
          <Selector value={f.tipoUsuario} onChange={(e) => setF({ ...f, tipoUsuario: e.target.value })}>
            <option value="TURISTA">Turista / visitante</option>
            <option value="COMUNITARIO">Residente comunitario</option>
          </Selector>
        </Campo>
        {f.tipoUsuario === 'COMUNITARIO' && (
          <Campo etiqueta="Comunidad de residencia">
            <Entrada value={f.comunidadResidencia} onChange={(e) => setF({ ...f, comunidadResidencia: e.target.value })} placeholder="Ej. Juanchaco, Río Raposo" />
          </Campo>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Contraseña" ayuda="Mínimo 8, con letras y números">
            <Entrada type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required minLength={8} autoComplete="new-password" />
          </Campo>
          <Campo etiqueta="Confirmar">
            <Entrada type="password" value={f.confirmar} onChange={(e) => setF({ ...f, confirmar: e.target.value })} required autoComplete="new-password" />
          </Campo>
        </div>
        {error && <Aviso tono="peligro">{error}</Aviso>}
        <Boton type="submit" grande className="w-full" cargando={cargando}>
          Crear cuenta
        </Boton>
        <p className="text-center text-sm text-tenue">
          ¿Ya tienes cuenta?{' '}
          <Link to="/ingresar" className="font-semibold text-marea">
            Ingresar
          </Link>
        </p>
      </form>
    </Marco>
  );
}

export function Recuperar() {
  const nav = useNavigate();
  const [paso, setPaso] = useState<1 | 2>(1);
  const [identificador, setId] = useState('');
  const [codigo, setCodigo] = useState('');
  const [nueva, setNueva] = useState('');
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  async function solicitar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCargando(true);
    try {
      const r = await api<{ mensaje: string; devCodigo?: string }>('/auth/recuperar', { cuerpo: { identificador } });
      setInfo(r.devCodigo ? `${r.mensaje} (Modo desarrollo — código: ${r.devCodigo})` : r.mensaje);
      setPaso(2);
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setCargando(false);
    }
  }

  async function restablecer(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCargando(true);
    try {
      await api('/auth/restablecer', { cuerpo: { identificador, codigo, nuevaPassword: nueva } });
      avisar('Contraseña actualizada. Ya puedes ingresar.', 'exito');
      nav('/ingresar');
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setCargando(false);
    }
  }

  return (
    <Marco titulo="Recuperar contraseña" subtitulo="Te enviaremos un código de verificación de 6 dígitos al correo y al celular registrados.">
      {paso === 1 ? (
        <form onSubmit={solicitar} className="space-y-4">
          <Campo etiqueta="Correo o teléfono registrado">
            <Entrada value={identificador} onChange={(e) => setId(e.target.value)} required />
          </Campo>
          {error && <Aviso tono="peligro">{error}</Aviso>}
          <Boton type="submit" grande className="w-full" cargando={cargando}>
            <KeyRound className="size-5" /> Enviar código
          </Boton>
        </form>
      ) : (
        <form onSubmit={restablecer} className="space-y-4">
          {info && <Aviso tono="marea">{info}</Aviso>}
          <Campo etiqueta="Código de verificación">
            <Entrada inputMode="numeric" pattern="\d{6}" maxLength={6} value={codigo} onChange={(e) => setCodigo(e.target.value)} required className="text-center text-2xl tracking-[0.5em]" />
          </Campo>
          <Campo etiqueta="Nueva contraseña" ayuda="Mínimo 8, con letras y números">
            <Entrada type="password" value={nueva} onChange={(e) => setNueva(e.target.value)} required minLength={8} autoComplete="new-password" />
          </Campo>
          {error && <Aviso tono="peligro">{error}</Aviso>}
          <Boton type="submit" grande className="w-full" cargando={cargando}>
            Cambiar contraseña
          </Boton>
        </form>
      )}
    </Marco>
  );
}

export function RegistroEmpresa() {
  const { establecer } = useAuth();
  const nav = useNavigate();
  const [e, setE] = useState({ nit: '', razonSocial: '', habilitacionMintransporte: '', telefono: '', correo: '' });
  const [r, setR] = useState({ nombreCompleto: '', correo: '', telefono: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  async function enviar(ev: FormEvent) {
    ev.preventDefault();
    setError(null);
    setCargando(true);
    try {
      const limpio = Object.fromEntries(Object.entries(e).filter(([, v]) => v));
      const res = await api<{ token: string; usuario: Usuario }>('/empresas/registro', { cuerpo: { empresa: limpio, representante: r } });
      establecer(res.token, res.usuario);
      avisar('Empresa registrada. Queda pendiente de aprobación por el administrador.', 'exito');
      nav('/operador');
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setCargando(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl py-6">
      <h1 className="text-3xl font-semibold">Registrar empresa transportadora</h1>
      <p className="mt-2 text-tenue">Cooperativas y empresas habilitadas por MinTransporte pueden publicar sus rutas, horarios y tarifas. El registro queda pendiente de aprobación (RF36, RF47).</p>
      <form onSubmit={enviar} className="mt-6 grid gap-6 md:grid-cols-2">
        <Tarjeta className="space-y-4">
          <h2 className="text-lg font-semibold">Datos de la empresa</h2>
          <Campo etiqueta="NIT">
            <Entrada value={e.nit} onChange={(x) => setE({ ...e, nit: x.target.value })} required placeholder="901555666-7" />
          </Campo>
          <Campo etiqueta="Razón social">
            <Entrada value={e.razonSocial} onChange={(x) => setE({ ...e, razonSocial: x.target.value })} required />
          </Campo>
          <Campo etiqueta="Habilitación MinTransporte">
            <Entrada value={e.habilitacionMintransporte} onChange={(x) => setE({ ...e, habilitacionMintransporte: x.target.value })} placeholder="MT-VAL-2026-0001" />
          </Campo>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo etiqueta="Teléfono">
              <Entrada value={e.telefono} onChange={(x) => setE({ ...e, telefono: x.target.value })} />
            </Campo>
            <Campo etiqueta="Correo">
              <Entrada type="email" value={e.correo} onChange={(x) => setE({ ...e, correo: x.target.value })} />
            </Campo>
          </div>
        </Tarjeta>
        <Tarjeta className="space-y-4">
          <h2 className="text-lg font-semibold">Representante / despachador</h2>
          <Campo etiqueta="Nombre completo">
            <Entrada value={r.nombreCompleto} onChange={(x) => setR({ ...r, nombreCompleto: x.target.value })} required />
          </Campo>
          <Campo etiqueta="Correo">
            <Entrada type="email" value={r.correo} onChange={(x) => setR({ ...r, correo: x.target.value })} required />
          </Campo>
          <Campo etiqueta="Celular">
            <Entrada value={r.telefono} onChange={(x) => setR({ ...r, telefono: x.target.value })} required pattern="\+?\d{7,15}" />
          </Campo>
          <Campo etiqueta="Contraseña" ayuda="Mínimo 8, con letras y números">
            <Entrada type="password" value={r.password} onChange={(x) => setR({ ...r, password: x.target.value })} required minLength={8} />
          </Campo>
        </Tarjeta>
        <div className="md:col-span-2">
          {error && <Aviso tono="peligro" className="mb-3">{error}</Aviso>}
          <Boton type="submit" grande cargando={cargando}>
            Registrar empresa
          </Boton>
        </div>
      </form>
    </div>
  );
}
