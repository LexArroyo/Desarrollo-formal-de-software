import { BadgeCheck, FileUp, KeyRound, UserRound } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { avisar } from '../components/Layout';
import { Aviso, Boton, Campo, Encabezado, Entrada, Insignia, Selector, Tarjeta } from '../components/ui';
import { api, mensajeError, patch, post } from '../lib/api';
import { useAuth } from '../lib/auth';

const VERIFICACION: Record<string, { texto: string; tono: 'exito' | 'ambar' | 'peligro' | 'neutro' }> = {
  VERIFICADO: { texto: 'Identidad verificada', tono: 'exito' },
  PENDIENTE: { texto: 'Documento en revisión', tono: 'ambar' },
  RECHAZADO: { texto: 'Documento rechazado', tono: 'peligro' },
  SIN_DOCUMENTO: { texto: 'Sin documento', tono: 'neutro' },
};

/** RF05 (datos personales), RF06 (documento de identidad) y cambio de contraseña (RF04). */
export default function Perfil() {
  const { usuario, recargar } = useAuth();
  const [f, setF] = useState({ nombreCompleto: '', correo: '', telefono: '', tipoDocumento: 'CC', numDocumento: '', comunidadResidencia: '', tipoUsuario: 'TURISTA' });
  const [archivo, setArchivo] = useState<File | null>(null);
  const [clave, setClave] = useState({ actual: '', nueva: '' });
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState<string | null>(null);

  useEffect(() => {
    if (usuario)
      setF({
        nombreCompleto: usuario.nombreCompleto,
        correo: usuario.correo,
        telefono: usuario.telefono,
        tipoDocumento: usuario.tipoDocumento ?? 'CC',
        numDocumento: usuario.numDocumento ?? '',
        comunidadResidencia: usuario.comunidadResidencia ?? '',
        tipoUsuario: usuario.tipoUsuario,
      });
  }, [usuario]);
  if (!usuario) return null;
  const ver = VERIFICACION[usuario.estadoVerificacion];

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCargando('datos');
    try {
      await patch('/auth/perfil', { ...f, numDocumento: f.numDocumento || undefined, comunidadResidencia: f.comunidadResidencia || undefined });
      await recargar();
      avisar('Datos actualizados', 'exito');
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setCargando(null);
    }
  }

  async function subirDocumento(e: FormEvent) {
    e.preventDefault();
    if (!archivo) return;
    setError(null);
    setCargando('doc');
    try {
      const fd = new FormData();
      fd.append('archivo', archivo);
      fd.append('tipoDocumento', f.tipoDocumento);
      fd.append('numDocumento', f.numDocumento);
      await api('/auth/perfil/documento', { formData: fd });
      await recargar();
      avisar('Documento enviado para verificación', 'exito');
      setArchivo(null);
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setCargando(null);
    }
  }

  async function cambiarClave(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCargando('clave');
    try {
      await post('/auth/cambiar-password', clave);
      setClave({ actual: '', nueva: '' });
      avisar('Contraseña actualizada', 'exito');
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setCargando(null);
    }
  }

  return (
    <div className="mx-auto max-w-4xl">
      <Encabezado antetitulo="Mi cuenta" titulo={usuario.nombreCompleto}>
        <span className="flex flex-wrap items-center gap-2">
          <Insignia tono="marea">{usuario.rol.toLowerCase()}</Insignia>
          <Insignia tono={ver.tono}>{ver.texto}</Insignia>
          {usuario.empresa && <Insignia tono="neutro">{usuario.empresa.razonSocial}</Insignia>}
        </span>
      </Encabezado>
      {error && <Aviso tono="peligro" className="mb-4">{error}</Aviso>}
      <div className="grid gap-6 md:grid-cols-2">
        <Tarjeta>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <UserRound className="size-5 text-marea" /> Datos personales
          </h2>
          <form onSubmit={guardar} className="mt-4 space-y-3">
            <Campo etiqueta="Nombre completo">
              <Entrada value={f.nombreCompleto} onChange={(e) => setF({ ...f, nombreCompleto: e.target.value })} required />
            </Campo>
            <Campo etiqueta="Correo">
              <Entrada type="email" value={f.correo} onChange={(e) => setF({ ...f, correo: e.target.value })} required />
            </Campo>
            <Campo etiqueta="Celular">
              <Entrada value={f.telefono} onChange={(e) => setF({ ...f, telefono: e.target.value })} required />
            </Campo>
            {usuario.rol === 'PASAJERO' && (
              <>
                <Campo etiqueta="Tipo de usuario" ayuda="La tarifa comunitaria requiere documento verificado.">
                  <Selector value={f.tipoUsuario} onChange={(e) => setF({ ...f, tipoUsuario: e.target.value })}>
                    <option value="TURISTA">Turista / visitante</option>
                    <option value="COMUNITARIO">Residente comunitario</option>
                  </Selector>
                </Campo>
                <Campo etiqueta="Comunidad de residencia">
                  <Entrada value={f.comunidadResidencia} onChange={(e) => setF({ ...f, comunidadResidencia: e.target.value })} />
                </Campo>
              </>
            )}
            <Boton type="submit" cargando={cargando === 'datos'}>
              Guardar cambios
            </Boton>
          </form>
        </Tarjeta>
        <div className="space-y-6">
          <Tarjeta>
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <BadgeCheck className="size-5 text-marea" /> Documento de identidad
            </h2>
            <p className="mt-1 text-sm text-tenue">Verificamos tu identidad para la tarifa comunitaria y el manifiesto de zarpe de DIMAR.</p>
            <form onSubmit={subirDocumento} className="mt-4 space-y-3">
              <div className="grid grid-cols-[110px_1fr] gap-2">
                <Selector value={f.tipoDocumento} onChange={(e) => setF({ ...f, tipoDocumento: e.target.value })} aria-label="Tipo de documento">
                  <option value="CC">CC</option>
                  <option value="TI">TI</option>
                  <option value="CE">CE</option>
                  <option value="PAS">Pasaporte</option>
                  <option value="RC">RC</option>
                </Selector>
                <Entrada placeholder="Número" value={f.numDocumento} onChange={(e) => setF({ ...f, numDocumento: e.target.value })} required aria-label="Número de documento" />
              </div>
              <label className="flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed border-borde p-4 text-sm hover:border-marea">
                <FileUp className="size-5 text-marea" />
                <span>{archivo ? archivo.name : 'Foto o PDF del documento (máx. 5 MB)'}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" className="sr-only" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
              </label>
              <Boton type="submit" disabled={!archivo} cargando={cargando === 'doc'}>
                Enviar para verificación
              </Boton>
            </form>
          </Tarjeta>
          <Tarjeta>
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <KeyRound className="size-5 text-marea" /> Cambiar contraseña
            </h2>
            <form onSubmit={cambiarClave} className="mt-4 space-y-3">
              <Entrada type="password" placeholder="Contraseña actual" value={clave.actual} onChange={(e) => setClave({ ...clave, actual: e.target.value })} required autoComplete="current-password" aria-label="Contraseña actual" />
              <Entrada type="password" placeholder="Nueva contraseña (8+ con letras y números)" value={clave.nueva} onChange={(e) => setClave({ ...clave, nueva: e.target.value })} required minLength={8} autoComplete="new-password" aria-label="Nueva contraseña" />
              <Boton type="submit" variante="suave" cargando={cargando === 'clave'}>
                Actualizar contraseña
              </Boton>
            </form>
          </Tarjeta>
        </div>
      </div>
    </div>
  );
}
