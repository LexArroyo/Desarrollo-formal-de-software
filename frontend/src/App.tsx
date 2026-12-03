import { lazy, Suspense } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { Layout, Protegida } from './components/Layout';
import { Cargando } from './components/ui';
import { Inicio } from './pages/Inicio';
import { Ingresar, Recuperar, Registro, RegistroEmpresa } from './pages/Auth';

const Viaje = lazy(() => import('./pages/Viaje'));
const Pago = lazy(() => import('./pages/Pago'));
const MisViajes = lazy(() => import('./pages/MisViajes'));
const Tiquete = lazy(() => import('./pages/Tiquete'));
const Seguimiento = lazy(() => import('./pages/Seguimiento'));
const Notificaciones = lazy(() => import('./pages/Notificaciones'));
const Perfil = lazy(() => import('./pages/Perfil'));
const Capitan = lazy(() => import('./pages/capitan/Capitan'));
const TerminalViaje = lazy(() => import('./pages/capitan/TerminalViaje'));
const Operador = lazy(() => import('./pages/operador/Operador'));
const ConsolaDimar = lazy(() => import('./pages/autoridad/ConsolaDimar'));
const Admin = lazy(() => import('./pages/admin/Admin'));

export function App() {
  return (
    <Suspense fallback={<Cargando />}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Inicio />} />
          <Route path="viaje/:id" element={<Viaje />} />
          <Route path="seguimiento/:id" element={<Seguimiento />} />
          <Route path="ingresar" element={<Ingresar />} />
          <Route path="registro" element={<Registro />} />
          <Route path="recuperar" element={<Recuperar />} />
          <Route path="empresas/registro" element={<RegistroEmpresa />} />
          <Route path="pago/:id" element={<Protegida><Pago /></Protegida>} />
          <Route path="mis-viajes" element={<Protegida><MisViajes /></Protegida>} />
          <Route path="tiquete/:id" element={<Protegida><Tiquete /></Protegida>} />
          <Route path="notificaciones" element={<Protegida><Notificaciones /></Protegida>} />
          <Route path="perfil" element={<Protegida><Perfil /></Protegida>} />
          <Route path="capitan" element={<Protegida roles={['CAPITAN']}><Capitan /></Protegida>} />
          <Route path="capitan/viaje/:id" element={<Protegida roles={['CAPITAN']}><TerminalViaje /></Protegida>} />
          <Route path="operador" element={<Protegida roles={['OPERADOR']}><Operador /></Protegida>} />
          <Route path="dimar" element={<Protegida roles={['AUTORIDAD', 'ADMIN']}><ConsolaDimar /></Protegida>} />
          <Route path="admin" element={<Protegida roles={['ADMIN']}><Admin /></Protegida>} />
          <Route
            path="*"
            element={
              <div className="py-20 text-center">
                <h1 className="text-6xl font-bold">404</h1>
                <p className="mt-2 text-tenue">Esta página no existe.</p>
                <Link to="/" className="mt-6 inline-block rounded-xl bg-marea px-5 py-2.5 font-bold text-white">
                  Volver al inicio
                </Link>
              </div>
            }
          />
        </Route>
      </Routes>
    </Suspense>
  );
}
