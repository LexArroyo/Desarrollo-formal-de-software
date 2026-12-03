import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Building2, ClipboardList, FileSearch, Map as MapaIcono, Play, Plus, ShieldCheck, Square, Tag, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { avisar } from '../../components/Layout';
import { Aviso, Boton, Campo, Cargando, Dato, Encabezado, Entrada, Insignia, Modal, Pestanas, Selector, Tabla, Tarjeta } from '../../components/ui';
import { API_BASE, del, get, mensajeError, patch, post, sesion } from '../../lib/api';
import { cop, duracion, ESTADO_VIAJE, fecha, fechaHora, fechaISO, hora, METODOS_PAGO, ZONAS } from '../../lib/formato';

type P = 'reportes' | 'usuarios' | 'empresas' | 'rutas' | 'viajes' | 'promociones' | 'auditoria' | 'simulacion';
const COLORES = ['#0f766e', '#f59e0b', '#2563eb', '#7c3aed', '#db2777', '#059669', '#dc2626', '#0891b2'];

export default function Admin() {
  const [p, setP] = useState<P>('reportes');
  return (
    <div>
      <Encabezado antetitulo="Panel de configuración global" titulo="Administración del sistema">
        Gestión de accesos y roles, empresas transportadoras, rutas, viajes, promociones, reportes y auditoría de seguridad.
      </Encabezado>
      <Pestanas
        valor={p}
        cambiar={setP}
        className="mb-6"
        opciones={[
          { id: 'reportes', texto: 'Reportes', icono: <BarChart3 className="size-4" /> },
          { id: 'usuarios', texto: 'Usuarios', icono: <Users className="size-4" /> },
          { id: 'empresas', texto: 'Empresas', icono: <Building2 className="size-4" /> },
          { id: 'rutas', texto: 'Rutas y muelles', icono: <MapaIcono className="size-4" /> },
          { id: 'viajes', texto: 'Viajes', icono: <ClipboardList className="size-4" /> },
          { id: 'promociones', texto: 'Promociones', icono: <Tag className="size-4" /> },
          { id: 'auditoria', texto: 'Auditoría', icono: <ShieldCheck className="size-4" /> },
          { id: 'simulacion', texto: 'Simulación', icono: <Play className="size-4" /> },
        ]}
      />
      {p === 'reportes' && <Reportes />}
      {p === 'usuarios' && <Usuarios />}
      {p === 'empresas' && <Empresas />}
      {p === 'rutas' && <RutasMuelles />}
      {p === 'viajes' && <ViajesAdmin />}
      {p === 'promociones' && <Promociones />}
      {p === 'auditoria' && <Auditoria />}
      {p === 'simulacion' && <Simulacion />}
    </div>
  );
}

function Reportes() {
  const [desde, setDesde] = useState(fechaISO(-29));
  const [hasta, setHasta] = useState(fechaISO(0));
  const r = useQuery({ queryKey: ['reportes', desde, hasta], queryFn: () => get(`/admin/reportes?desde=${desde}&hasta=${hasta}`) });
  const d = r.data;
  return (
    <div className="space-y-5">
      <Tarjeta className="flex flex-wrap items-end gap-3">
        <Campo etiqueta="Desde">
          <Entrada type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </Campo>
        <Campo etiqueta="Hasta">
          <Entrada type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </Campo>
        <Boton variante="suave" onClick={() => window.print()}>
          Imprimir reporte
        </Boton>
      </Tarjeta>
      {!d ? (
        <Cargando />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Dato etiqueta="Ventas" valor={cop(d.resumen.ventas)} />
            <Dato etiqueta="Ganancias (comisión)" valor={cop(d.resumen.ganancias)} tono="exito" />
            <Dato etiqueta="Tiquetes" valor={d.resumen.tiquetes} detalle={`${d.resumen.reservas} reservas`} />
            <Dato etiqueta="Reembolsos" valor={cop(d.resumen.reembolsos)} tono="peligro" />
            <Dato etiqueta="Descuentos" valor={cop(d.resumen.descuentos)} tono="ambar" />
            <Dato etiqueta="Ocupación promedio" valor={`${d.resumen.ocupacionPromedio}%`} />
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <Tarjeta>
              <h2 className="mb-3 font-semibold">Ventas y ganancias por día</h2>
              <div className="h-64">
                <ResponsiveContainer>
                  <AreaChart data={d.ventasPorDia}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                    <XAxis dataKey="dia" tickFormatter={(x) => x.slice(5)} tick={{ fontSize: 11 }} />
                    <YAxis tickFormatter={(x) => `${Math.round(x / 1000)}k`} tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(x: number) => cop(x)} />
                    <Area dataKey="ventas" name="Ventas" stroke="#0f766e" fill="#0f766e" fillOpacity={0.25} />
                    <Area dataKey="ganancias" name="Ganancias" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.35} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Tarjeta>
            <Tarjeta>
              <h2 className="mb-3 font-semibold">Ventas por empresa</h2>
              <div className="h-64">
                <ResponsiveContainer>
                  <BarChart data={d.porEmpresa}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                    <XAxis dataKey="empresa" tick={{ fontSize: 10 }} tickFormatter={(x: string) => x.split(' ').slice(0, 2).join(' ')} />
                    <YAxis tickFormatter={(x) => `${Math.round(x / 1000)}k`} tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(x: number) => cop(x)} />
                    <Bar dataKey="ventas" name="Ventas">
                      {d.porEmpresa.map((e: any, i: number) => (
                        <Cell key={i} fill={e.color ?? COLORES[i % COLORES.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Tarjeta>
            <Tarjeta>
              <h2 className="mb-3 font-semibold">Métodos de pago</h2>
              <div className="h-64">
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={d.porMetodo} dataKey="ventas" nameKey="metodo" innerRadius={55} outerRadius={95} label={(x: any) => METODOS_PAGO[x.metodo] ?? x.metodo}>
                      {d.porMetodo.map((_: any, i: number) => (
                        <Cell key={i} fill={COLORES[i % COLORES.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(x: number) => cop(x)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </Tarjeta>
            <Tarjeta>
              <h2 className="mb-3 font-semibold">Usuarios, viajes y empresas</h2>
              <div className="grid grid-cols-3 gap-4 text-sm">
                <div>
                  <div className="mb-1 text-xs font-semibold uppercase text-tenue">Usuarios por rol</div>
                  {d.usuariosPorRol.map((u: any) => (
                    <div key={u.rol} className="flex justify-between">
                      <span>{u.rol.toLowerCase()}</span>
                      <b>
                        {u.total} <span className="text-xs font-normal text-exito">+{u.nuevos}</span>
                      </b>
                    </div>
                  ))}
                </div>
                <div>
                  <div className="mb-1 text-xs font-semibold uppercase text-tenue">Viajes por estado</div>
                  {d.viajesPorEstado.map((v: any) => (
                    <div key={v.estado} className="flex justify-between">
                      <span>{ESTADO_VIAJE[v.estado]?.texto ?? v.estado}</span>
                      <b>{v.total}</b>
                    </div>
                  ))}
                </div>
                <div>
                  <div className="mb-1 text-xs font-semibold uppercase text-tenue">Empresas</div>
                  {d.empresasPorEstado.map((e: any) => (
                    <div key={e.estado} className="flex justify-between">
                      <span>{e.estado.toLowerCase()}</span>
                      <b>{e.total}</b>
                    </div>
                  ))}
                </div>
              </div>
            </Tarjeta>
          </div>
          <Tabla columnas={['Empresa', 'Reservas', 'Tiquetes', 'Ventas', 'Comisión plataforma', 'Neto empresa']} vacio={!d.porEmpresa.length}>
            {d.porEmpresa.map((e: any) => (
              <tr key={e.empresa}>
                <td className="px-3 py-2 font-semibold">{e.empresa}</td>
                <td className="px-3 py-2">{e.reservas}</td>
                <td className="px-3 py-2">{e.tiquetes}</td>
                <td className="px-3 py-2">{cop(e.ventas)}</td>
                <td className="px-3 py-2">{cop(e.comision)}</td>
                <td className="px-3 py-2">{cop(e.neto_empresa)}</td>
              </tr>
            ))}
          </Tabla>
          <Tabla columnas={['Ruta', 'Reservas', 'Tiquetes', 'Ventas']} vacio={!d.porRuta.length}>
            {d.porRuta.map((e: any) => (
              <tr key={e.ruta}>
                <td className="px-3 py-2">{e.ruta}</td>
                <td className="px-3 py-2">{e.reservas}</td>
                <td className="px-3 py-2">{e.tiquetes}</td>
                <td className="px-3 py-2">{cop(e.ventas)}</td>
              </tr>
            ))}
          </Tabla>
        </>
      )}
    </div>
  );
}

function Usuarios() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [rol, setRol] = useState('');
  const [verif, setVerif] = useState('');
  const [busqueda, setBusqueda] = useState({ q: '', rol: '', verif: '' });
  const lista = useQuery({ queryKey: ['admin-usuarios', busqueda], queryFn: () => get(`/admin/usuarios?q=${encodeURIComponent(busqueda.q)}&rol=${busqueda.rol}&verificacion=${busqueda.verif}`) });
  const [edit, setEdit] = useState<any>(null);
  async function cambiar(u: any, cambios: any) {
    try {
      await patch(`/admin/usuarios/${u.idUsuario}`, cambios);
      qc.invalidateQueries({ queryKey: ['admin-usuarios'] });
      avisar('Usuario actualizado', 'exito');
    } catch (e) {
      avisar(mensajeError(e), 'peligro');
    }
  }
  async function verDocumento(u: any) {
    const r = await fetch(`${API_BASE}/admin/usuarios/${u.idUsuario}/documento`, { headers: { Authorization: `Bearer ${sesion.token()}` } });
    if (!r.ok) return avisar('El usuario no tiene documento disponible', 'ambar');
    window.open(URL.createObjectURL(await r.blob()), '_blank');
  }
  return (
    <Tarjeta>
      <form
        className="mb-4 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setBusqueda({ q, rol, verif });
        }}
      >
        <Campo etiqueta="Buscar" className="min-w-[220px] flex-1">
          <Entrada value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre, correo, teléfono o documento" />
        </Campo>
        <Campo etiqueta="Rol">
          <Selector value={rol} onChange={(e) => setRol(e.target.value)}>
            <option value="">Todos</option>
            {['PASAJERO', 'CAPITAN', 'OPERADOR', 'AUTORIDAD', 'ADMIN'].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </Selector>
        </Campo>
        <Campo etiqueta="Verificación">
          <Selector value={verif} onChange={(e) => setVerif(e.target.value)}>
            <option value="">Todas</option>
            <option value="PENDIENTE">Pendientes de revisión</option>
            <option value="VERIFICADO">Verificados</option>
            <option value="RECHAZADO">Rechazados</option>
          </Selector>
        </Campo>
        <Boton type="submit">Buscar</Boton>
      </form>
      {lista.isLoading ? (
        <Cargando />
      ) : (
        <>
          <p className="mb-2 text-xs text-tenue">{lista.data.total} usuarios</p>
          <Tabla columnas={['Usuario', 'Contacto', 'Rol', 'Empresa', 'Identidad', 'Estado', 'Acciones']} vacio={!lista.data.items.length}>
            {lista.data.items.map((u: any) => (
              <tr key={u.idUsuario}>
                <td className="px-3 py-2">
                  <b>{u.nombreCompleto}</b>
                  <div className="text-xs text-tenue">
                    {u.tipoDocumento ?? ''} {u.numDocumento ?? ''} · {u.tipoUsuario.toLowerCase()}
                  </div>
                </td>
                <td className="px-3 py-2 text-xs">
                  {u.correo}
                  <br />
                  {u.telefono}
                </td>
                <td className="px-3 py-2">
                  <Insignia tono="marea">{u.rol.toLowerCase()}</Insignia>
                </td>
                <td className="px-3 py-2 text-xs">{u.empresa?.razonSocial ?? '—'}</td>
                <td className="px-3 py-2">
                  <Insignia tono={u.estadoVerificacion === 'VERIFICADO' ? 'exito' : u.estadoVerificacion === 'PENDIENTE' ? 'ambar' : u.estadoVerificacion === 'RECHAZADO' ? 'peligro' : 'neutro'}>{u.estadoVerificacion.toLowerCase().replace('_', ' ')}</Insignia>
                  {u.documentoArchivo && (
                    <button onClick={() => verDocumento(u)} className="ml-1 text-xs text-marea underline">
                      ver
                    </button>
                  )}
                </td>
                <td className="px-3 py-2">
                  <Insignia tono={u.activo ? 'exito' : 'peligro'}>{u.activo ? 'activa' : 'bloqueada'}</Insignia>
                </td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-1">
                    {u.estadoVerificacion === 'PENDIENTE' && (
                      <>
                        <Boton variante="exito" onClick={() => cambiar(u, { estadoVerificacion: 'VERIFICADO' })}>
                          Verificar
                        </Boton>
                        <Boton variante="suave" onClick={() => cambiar(u, { estadoVerificacion: 'RECHAZADO' })}>
                          Rechazar
                        </Boton>
                      </>
                    )}
                    <Boton variante={u.activo ? 'suave' : 'primario'} onClick={() => cambiar(u, { activo: !u.activo })}>
                      {u.activo ? 'Bloquear' : 'Activar'}
                    </Boton>
                    <Boton variante="fantasma" onClick={() => setEdit(u)}>
                      Editar
                    </Boton>
                  </div>
                </td>
              </tr>
            ))}
          </Tabla>
        </>
      )}
      {edit && <EditarUsuario u={edit} cerrar={() => setEdit(null)} guardar={async (c) => { await cambiar(edit, c); setEdit(null); }} />}
    </Tarjeta>
  );
}

function EditarUsuario({ u, cerrar, guardar }: { u: any; cerrar: () => void; guardar: (c: any) => Promise<void> }) {
  const [f, setF] = useState({ nombreCompleto: u.nombreCompleto, correo: u.correo, telefono: u.telefono, rol: u.rol, tipoUsuario: u.tipoUsuario });
  return (
    <Modal abierto cerrar={cerrar} titulo={`Modificar cuenta · ${u.nombreCompleto}`}>
      <div className="space-y-3">
        <Campo etiqueta="Nombre">
          <Entrada value={f.nombreCompleto} onChange={(e) => setF({ ...f, nombreCompleto: e.target.value })} />
        </Campo>
        <Campo etiqueta="Correo">
          <Entrada value={f.correo} onChange={(e) => setF({ ...f, correo: e.target.value })} />
        </Campo>
        <Campo etiqueta="Teléfono">
          <Entrada value={f.telefono} onChange={(e) => setF({ ...f, telefono: e.target.value })} />
        </Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo etiqueta="Rol">
            <Selector value={f.rol} onChange={(e) => setF({ ...f, rol: e.target.value })}>
              {['PASAJERO', 'CAPITAN', 'OPERADOR', 'AUTORIDAD', 'ADMIN'].map((r) => (
                <option key={r}>{r}</option>
              ))}
            </Selector>
          </Campo>
          <Campo etiqueta="Tipo de usuario">
            <Selector value={f.tipoUsuario} onChange={(e) => setF({ ...f, tipoUsuario: e.target.value })}>
              <option value="TURISTA">Turista</option>
              <option value="COMUNITARIO">Comunitario</option>
            </Selector>
          </Campo>
        </div>
        <Boton className="w-full" onClick={() => guardar(f)}>
          Guardar
        </Boton>
      </div>
    </Modal>
  );
}

function Empresas() {
  const qc = useQueryClient();
  const lista = useQuery({ queryKey: ['admin-empresas'], queryFn: () => get<any[]>('/admin/empresas') });
  async function estado(id: string, e: string) {
    try {
      await patch(`/admin/empresas/${id}/estado`, { estado: e });
      qc.invalidateQueries({ queryKey: ['admin-empresas'] });
      avisar(`Empresa ${e.toLowerCase()}`, 'exito');
    } catch (err) {
      avisar(mensajeError(err), 'peligro');
    }
  }
  async function eliminar(id: string) {
    if (!confirm('¿Eliminar definitivamente la empresa y sus usuarios?')) return;
    try {
      await del(`/admin/empresas/${id}`);
      qc.invalidateQueries({ queryKey: ['admin-empresas'] });
      avisar('Empresa eliminada', 'exito');
    } catch (err) {
      avisar(mensajeError(err), 'peligro');
    }
  }
  return (
    <Tarjeta>
      {lista.isLoading ? (
        <Cargando />
      ) : (
        <Tabla columnas={['Empresa', 'NIT', 'Habilitación', 'Flota', 'Capitanes', 'Viajes', 'Estado', 'Acciones']} vacio={!lista.data?.length}>
          {lista.data?.map((e) => (
            <tr key={e.id_empresa}>
              <td className="px-3 py-2">
                <span className="flex items-center gap-2 font-semibold">
                  <span className="size-2.5 rounded-full" style={{ background: e.color }} />
                  {e.razon_social}
                </span>
                <span className="text-xs text-tenue">
                  {e.correo} · {e.telefono}
                </span>
              </td>
              <td className="px-3 py-2 text-xs">{e.nit}</td>
              <td className="px-3 py-2 text-xs">{e.habilitacion_mintransporte ?? '—'}</td>
              <td className="px-3 py-2">{e.embarcaciones}</td>
              <td className="px-3 py-2">{e.capitanes}</td>
              <td className="px-3 py-2">{e.viajes}</td>
              <td className="px-3 py-2">
                <Insignia tono={e.estado === 'APROBADA' ? 'exito' : e.estado === 'PENDIENTE' ? 'ambar' : 'peligro'}>{e.estado.toLowerCase()}</Insignia>
              </td>
              <td className="px-3 py-2">
                <div className="flex flex-wrap gap-1">
                  {e.estado !== 'APROBADA' && (
                    <Boton variante="exito" onClick={() => estado(e.id_empresa, 'APROBADA')}>
                      Aprobar
                    </Boton>
                  )}
                  {e.estado === 'APROBADA' && (
                    <Boton variante="suave" onClick={() => estado(e.id_empresa, 'SUSPENDIDA')}>
                      Suspender
                    </Boton>
                  )}
                  <Boton variante="fantasma" onClick={() => eliminar(e.id_empresa)} disabled={e.viajes > 0} title={e.viajes > 0 ? 'Tiene viajes: suspéndala' : undefined}>
                    Eliminar
                  </Boton>
                </div>
              </td>
            </tr>
          ))}
        </Tabla>
      )}
    </Tarjeta>
  );
}

function RutasMuelles() {
  const qc = useQueryClient();
  const rutas = useQuery({ queryKey: ['rutas-todas'], queryFn: () => get<any[]>('/catalogo/rutas?todas=1') });
  const [nuevo, setNuevo] = useState(false);
  const [m, setM] = useState({ idMuelle: '', nombre: '', comunidad: '', tipo: 'BAHIA', lat: '', lng: '', tasaUsoCop: '0' });
  const [error, setError] = useState<string | null>(null);
  async function alternar(r: any) {
    await patch(`/catalogo/rutas/${r.codigoRuta}`, { activa: !r.activa });
    qc.invalidateQueries({ queryKey: ['rutas-todas'] });
  }
  async function crearMuelle(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await post('/catalogo/muelles', { ...m, lat: Number(m.lat), lng: Number(m.lng), tasaUsoCop: Number(m.tasaUsoCop) });
      avisar('Muelle registrado', 'exito');
      setNuevo(false);
      qc.invalidateQueries({ queryKey: ['muelles'] });
    } catch (err) {
      setError(mensajeError(err));
    }
  }
  return (
    <Tarjeta>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-semibold">Rutas de la plataforma (RF48)</h2>
        <Boton onClick={() => setNuevo(true)}>
          <Plus className="size-4" /> Nuevo muelle
        </Boton>
      </div>
      {rutas.isLoading ? (
        <Cargando />
      ) : (
        <Tabla columnas={['Código', 'Ruta', 'Zona', 'Distancia', 'Tiempo', 'Calado', 'Estado', '']} vacio={!rutas.data?.length}>
          {rutas.data?.map((r) => (
            <tr key={r.codigoRuta}>
              <td className="px-3 py-2 font-mono text-xs">{r.codigoRuta}</td>
              <td className="px-3 py-2">{r.nombre}</td>
              <td className="px-3 py-2 text-xs">
                {ZONAS[r.zona]} {r.marAbierto && '· bocana abierta'}
              </td>
              <td className="px-3 py-2">{Number(r.distanciaMillas).toFixed(1)} mn</td>
              <td className="px-3 py-2">{duracion(r.tiempoPromedioMin)}</td>
              <td className="px-3 py-2">{r.caladoRequeridoMts} m</td>
              <td className="px-3 py-2">
                <Insignia tono={r.activa ? 'exito' : 'neutro'}>{r.activa ? 'activa' : 'inactiva'}</Insignia>
              </td>
              <td className="px-3 py-2 text-right">
                <Boton variante="fantasma" onClick={() => alternar(r)}>
                  {r.activa ? 'Desactivar' : 'Activar'}
                </Boton>
              </td>
            </tr>
          ))}
        </Tabla>
      )}
      <Modal abierto={nuevo} cerrar={() => setNuevo(false)} titulo="Registrar muelle o embarcadero">
        <form onSubmit={crearMuelle} className="grid grid-cols-2 gap-3">
          <Campo etiqueta="Código">
            <Entrada value={m.idMuelle} onChange={(e) => setM({ ...m, idMuelle: e.target.value.toUpperCase() })} required placeholder="TUM" />
          </Campo>
          <Campo etiqueta="Tipo">
            <Selector value={m.tipo} onChange={(e) => setM({ ...m, tipo: e.target.value })}>
              <option value="BAHIA">Bahía / costa</option>
              <option value="RIO">Río / estero</option>
              <option value="PUERTO">Puerto</option>
            </Selector>
          </Campo>
          <Campo etiqueta="Nombre" className="col-span-2">
            <Entrada value={m.nombre} onChange={(e) => setM({ ...m, nombre: e.target.value })} required />
          </Campo>
          <Campo etiqueta="Comunidad" className="col-span-2">
            <Entrada value={m.comunidad} onChange={(e) => setM({ ...m, comunidad: e.target.value })} required />
          </Campo>
          <Campo etiqueta="Latitud">
            <Entrada type="number" step="any" value={m.lat} onChange={(e) => setM({ ...m, lat: e.target.value })} required />
          </Campo>
          <Campo etiqueta="Longitud">
            <Entrada type="number" step="any" value={m.lng} onChange={(e) => setM({ ...m, lng: e.target.value })} required />
          </Campo>
          <Campo etiqueta="Tasa de uso (COP por pasajero)" className="col-span-2">
            <Entrada type="number" value={m.tasaUsoCop} onChange={(e) => setM({ ...m, tasaUsoCop: e.target.value })} />
          </Campo>
          {error && <Aviso tono="peligro" className="col-span-2">{error}</Aviso>}
          <Boton type="submit" className="col-span-2">
            Registrar
          </Boton>
        </form>
      </Modal>
    </Tarjeta>
  );
}

function ViajesAdmin() {
  const qc = useQueryClient();
  const [desde, setDesde] = useState(fechaISO(0));
  const [hasta, setHasta] = useState(fechaISO(1));
  const [estado, setEstado] = useState('');
  const lista = useQuery({ queryKey: ['admin-viajes', desde, hasta, estado], queryFn: () => get<any[]>(`/viajes/gestion/lista?desde=${desde}&hasta=${hasta}${estado ? `&estado=${estado}` : ''}`) });
  async function cancelar(v: any) {
    const motivo = prompt('Motivo de la cancelación (los pasajeros reciben reembolso total):');
    if (!motivo) return;
    try {
      await post(`/viajes/${v.idViaje}/estado`, { estado: 'CANCELADO', motivo });
      qc.invalidateQueries({ queryKey: ['admin-viajes'] });
      avisar('Viaje cancelado', 'exito');
    } catch (e) {
      avisar(mensajeError(e), 'peligro');
    }
  }
  return (
    <Tarjeta>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Campo etiqueta="Desde">
          <Entrada type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </Campo>
        <Campo etiqueta="Hasta">
          <Entrada type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </Campo>
        <Campo etiqueta="Estado">
          <Selector value={estado} onChange={(e) => setEstado(e.target.value)}>
            <option value="">Todos</option>
            {Object.entries(ESTADO_VIAJE).map(([k, v]) => (
              <option key={k} value={k}>
                {v.texto}
              </option>
            ))}
          </Selector>
        </Campo>
        <span className="pb-3 text-sm text-tenue">{lista.data?.length ?? 0} viajes</span>
      </div>
      {lista.isLoading ? (
        <Cargando />
      ) : (
        <Tabla columnas={['Salida', 'Ruta', 'Empresa', 'Embarcación', 'Ocupación', 'IS', 'Estado', '']} vacio={!lista.data?.length}>
          {lista.data?.map((v) => (
            <tr key={v.idViaje}>
              <td className="px-3 py-2 whitespace-nowrap">
                {fecha(v.fechaHoraSalida)} <b>{hora(v.fechaHoraSalida)}</b>
              </td>
              <td className="px-3 py-2">{v.ruta}</td>
              <td className="px-3 py-2 text-xs">{v.empresa?.razonSocial}</td>
              <td className="px-3 py-2">{v.embarcacion?.nombre}</td>
              <td className="px-3 py-2">
                {v.capacidad - v.cuposDisponibles}/{v.capacidad}
              </td>
              <td className="px-3 py-2">{v.indiceSeguridad.score}%</td>
              <td className="px-3 py-2">
                <Insignia tono={ESTADO_VIAJE[v.estado]?.tono}>{ESTADO_VIAJE[v.estado]?.texto}</Insignia>
              </td>
              <td className="px-3 py-2 text-right">
                {['PROGRAMADO', 'RETRASADO', 'ABORDANDO'].includes(v.estado) && (
                  <Boton variante="fantasma" onClick={() => cancelar(v)}>
                    Cancelar
                  </Boton>
                )}
              </td>
            </tr>
          ))}
        </Tabla>
      )}
    </Tarjeta>
  );
}

function Promociones() {
  const qc = useQueryClient();
  const lista = useQuery({ queryKey: ['promos'], queryFn: () => get<any[]>('/admin/promociones') });
  const [f, setF] = useState({ codigo: '', descripcion: '', porcentaje: '10', montoFijoCop: '', validoHasta: fechaISO(90), usosMaximos: '' });
  const [error, setError] = useState<string | null>(null);
  async function crear(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await post('/admin/promociones', {
        codigo: f.codigo,
        descripcion: f.descripcion,
        validoHasta: `${f.validoHasta}T23:59:59-05:00`,
        ...(f.porcentaje ? { porcentaje: Number(f.porcentaje) } : {}),
        ...(f.montoFijoCop ? { montoFijoCop: Number(f.montoFijoCop) } : {}),
        ...(f.usosMaximos ? { usosMaximos: Number(f.usosMaximos) } : {}),
      });
      avisar('Promoción creada', 'exito');
      qc.invalidateQueries({ queryKey: ['promos'] });
    } catch (err) {
      setError(mensajeError(err));
    }
  }
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
      <Tarjeta>
        <Tabla columnas={['Código', 'Descripción', 'Descuento', 'Usos', 'Vence', 'Estado', '']} vacio={!lista.data?.length}>
          {lista.data?.map((p) => (
            <tr key={p.codigo}>
              <td className="px-3 py-2 font-mono font-bold">{p.codigo}</td>
              <td className="px-3 py-2 text-xs">{p.descripcion}</td>
              <td className="px-3 py-2">{p.porcentaje ? `${p.porcentaje}%` : cop(p.montoFijoCop)}</td>
              <td className="px-3 py-2">
                {p.usos}/{p.usosMaximos ?? '∞'}
              </td>
              <td className="px-3 py-2 text-xs">{fecha(p.validoHasta)}</td>
              <td className="px-3 py-2">
                <Insignia tono={p.activa ? 'exito' : 'neutro'}>{p.activa ? 'activa' : 'inactiva'}</Insignia>
              </td>
              <td className="px-3 py-2 text-right">
                <Boton variante="fantasma" onClick={async () => { await patch(`/admin/promociones/${p.codigo}`, { activa: !p.activa }); qc.invalidateQueries({ queryKey: ['promos'] }); }}>
                  {p.activa ? 'Desactivar' : 'Activar'}
                </Boton>
              </td>
            </tr>
          ))}
        </Tabla>
      </Tarjeta>
      <Tarjeta>
        <h2 className="font-semibold">Nueva promoción (RF18)</h2>
        <form onSubmit={crear} className="mt-3 space-y-3">
          <Entrada placeholder="CÓDIGO" value={f.codigo} onChange={(e) => setF({ ...f, codigo: e.target.value.toUpperCase() })} required aria-label="Código" />
          <Entrada placeholder="Descripción" value={f.descripcion} onChange={(e) => setF({ ...f, descripcion: e.target.value })} required aria-label="Descripción" />
          <div className="grid grid-cols-2 gap-2">
            <Campo etiqueta="Porcentaje">
              <Entrada type="number" value={f.porcentaje} onChange={(e) => setF({ ...f, porcentaje: e.target.value, montoFijoCop: '' })} />
            </Campo>
            <Campo etiqueta="o monto fijo">
              <Entrada type="number" value={f.montoFijoCop} onChange={(e) => setF({ ...f, montoFijoCop: e.target.value, porcentaje: '' })} />
            </Campo>
            <Campo etiqueta="Vence">
              <Entrada type="date" value={f.validoHasta} onChange={(e) => setF({ ...f, validoHasta: e.target.value })} />
            </Campo>
            <Campo etiqueta="Usos máximos">
              <Entrada type="number" value={f.usosMaximos} onChange={(e) => setF({ ...f, usosMaximos: e.target.value })} />
            </Campo>
          </div>
          {error && <Aviso tono="peligro">{error}</Aviso>}
          <Boton type="submit" className="w-full">
            Crear promoción
          </Boton>
        </form>
      </Tarjeta>
    </div>
  );
}

function Auditoria() {
  const [resultado, setResultado] = useState('');
  const [accion, setAccion] = useState('');
  const lista = useQuery({ queryKey: ['auditoria', resultado, accion], queryFn: () => get<any[]>(`/admin/auditoria?resultado=${resultado}&accion=${encodeURIComponent(accion)}`) });
  return (
    <Tarjeta>
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <Campo etiqueta="Resultado">
          <Selector value={resultado} onChange={(e) => setResultado(e.target.value)}>
            <option value="">Todos</option>
            <option value="OK">OK</option>
            <option value="DENEGADO">Denegados (seguridad)</option>
            <option value="ERROR">Errores</option>
          </Selector>
        </Campo>
        <Campo etiqueta="Acción contiene">
          <Entrada value={accion} onChange={(e) => setAccion(e.target.value)} placeholder="LOGIN, SOS, ZARPE, PAGO…" />
        </Campo>
      </div>
      {lista.isLoading ? (
        <Cargando />
      ) : (
        <Tabla columnas={['Fecha', 'Acción', 'Rol', 'Recurso', 'Resultado', 'IP', 'Detalle']} vacio={!lista.data?.length}>
          {lista.data?.map((a) => (
            <tr key={a.id}>
              <td className="px-3 py-1.5 text-xs whitespace-nowrap">{fechaHora(a.createdAt)}</td>
              <td className="px-3 py-1.5 font-mono text-xs">{a.accion}</td>
              <td className="px-3 py-1.5 text-xs">{a.rol ?? '—'}</td>
              <td className="max-w-[220px] truncate px-3 py-1.5 text-xs" title={a.recurso}>
                {a.recurso}
              </td>
              <td className="px-3 py-1.5">
                <Insignia tono={a.resultado === 'OK' ? 'exito' : 'peligro'}>{a.resultado}</Insignia>
              </td>
              <td className="px-3 py-1.5 text-xs">{a.ip ?? ''}</td>
              <td className="max-w-[240px] truncate px-3 py-1.5 font-mono text-[11px] text-tenue" title={JSON.stringify(a.detalle)}>
                {a.detalle ? JSON.stringify(a.detalle) : ''}
              </td>
            </tr>
          ))}
        </Tabla>
      )}
      <p className="mt-3 flex items-center gap-1.5 text-xs text-tenue">
        <FileSearch className="size-4" /> Incluye inicios de sesión, accesos denegados (CP-09), consultas del Índice de Seguridad, pagos, zarpes y emergencias.
      </p>
    </Tarjeta>
  );
}

function Simulacion() {
  const [cantidad, setCantidad] = useState('4');
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <Tarjeta className="max-w-2xl">
      <h2 className="text-xl font-semibold">Simulador de flota (demostración)</h2>
      <p className="mt-1 text-sm text-tenue">
        Pone a navegar viajes de hoy (excepto los del capitán de demostración) con telemetría sintética que respeta 9,5 nudos en la bahía interna y la velocidad crucero en mar abierto. Útil para ver el radar DIMAR, el seguimiento de pasajeros y las alertas sin terminales reales.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-2">
        <Campo etiqueta="Lanchas a simular">
          <Entrada type="number" min={1} max={12} value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
        </Campo>
        <Boton
          onClick={async () => {
            const r = await post('/admin/simulacion/iniciar', { cantidad: Number(cantidad) });
            setMsg(`${r.iniciados} lanchas navegando en simulación. Ábrelas en la Consola DIMAR.`);
          }}
        >
          <Play className="size-4" /> Iniciar simulación
        </Boton>
        <Boton
          variante="suave"
          onClick={async () => {
            const r = await post('/admin/simulacion/detener');
            setMsg(`${r.detenidos} lanchas simuladas detenidas (arribadas).`);
          }}
        >
          <Square className="size-4" /> Detener
        </Boton>
      </div>
      {msg && <Aviso tono="marea" className="mt-4">{msg}</Aviso>}
    </Tarjeta>
  );
}
