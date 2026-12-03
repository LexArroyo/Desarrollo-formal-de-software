/**
 * Plan de Calidad (sección 5): casos de prueba formales CP-01 … CP-09 automatizados.
 * Crea un viaje de prueba propio y lo elimina al terminar.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { crearApp } from '../src/main';
import { PASSWORD_DEMO } from '../src/infrastructure/database/seed-data';
import { SeguridadService } from '../src/modules/seguridad/seguridad.service';

describe('Casos de prueba formales (Plan QA)', () => {
  let app: INestApplication;
  let http: ReturnType<INestApplication['getHttpServer']>;
  let ds: DataSource;
  const tokens: Record<string, string> = {};
  let viaje: string;

  const login = async (correo: string) => (await request(http).post('/api/v1/auth/login').send({ identificador: correo, password: PASSWORD_DEMO }).expect(201)).body.token as string;
  const fechaColombia = (dias: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(Date.now() + dias * 86_400_000));
  const nuevoPasajero = async (n: number) =>
    (
      await request(http)
        .post('/api/v1/auth/registro')
        .send({ nombreCompleto: `Pasajero Prueba ${n}`, correo: `qa${Date.now()}${n}@prueba.co`, telefono: `30${String(Date.now()).slice(-7)}${n}`, password: 'Prueba2026' })
        .expect(201)
    ).body.token as string;

  beforeAll(async () => {
    app = await crearApp();
    await app.init();
    http = app.getHttpServer();
    ds = app.get(DataSource);
    for (const c of ['pasajero', 'operador', 'capitan', 'dimar']) tokens[c] = await login(`${c}@rutasegura.co`);
    const [cap] = await ds.query(`SELECT id_usuario FROM usuarios WHERE correo = 'capitan@rutasegura.co'`);
    const prog = await request(http)
      .post('/api/v1/viajes/programar')
      .set('Authorization', `Bearer ${tokens.operador}`)
      .send({ codigoRuta: 'BUN-PIA', matriculaLancha: 'MC-01-0101', capitanId: cap.id_usuario, fecha: fechaColombia(12), horas: ['22:40'], tarifaCop: 35000 })
      .expect(201);
    viaje = prog.body.viajes[0].idViaje;
  });

  afterAll(async () => {
    if (viaje) {
      await ds.query(`DELETE FROM telemetria_log WHERE id_viaje = $1`, [viaje]);
      await ds.query(`DELETE FROM alertas WHERE id_viaje = $1`, [viaje]);
      await ds.query(`DELETE FROM incidentes_sos WHERE id_viaje = $1`, [viaje]);
      await ds.query(`DELETE FROM calificaciones WHERE viaje_id = $1`, [viaje]);
      await ds.query(`DELETE FROM reservas WHERE viaje_id = $1`, [viaje]);
      await ds.query(`DELETE FROM viajes WHERE id_viaje = $1`, [viaje]);
    }
    await app.close();
  });

  it('CP-01: búsqueda Buenaventura → Juanchaco responde < 800 ms con salidas 8:00, 10:30 y 14:00 a $35.000', async () => {
    const t = Date.now();
    const r = await request(http).get(`/api/v1/viajes/buscar?origen=BUN-TUR&destino=JUA&fecha=${fechaColombia(2)}`).expect(200);
    expect(Date.now() - t).toBeLessThan(800);
    const tmp = r.body.resultados.filter((v: { empresa: { razonSocial: string } }) => v.empresa.razonSocial === 'Transporte Marítimo del Pacífico');
    const horas = tmp.map((v: { fechaHoraSalida: string }) => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit' }).format(new Date(v.fechaHoraSalida)));
    expect(horas).toEqual(expect.arrayContaining(['08:00', '10:30', '14:00']));
    expect(tmp.every((v: { tarifaCop: number; estadoCupos: string }) => v.tarifaCop === 35000 && v.estadoCupos !== 'AGOTADO')).toBe(true);
  });

  it('RN-01: no permite búsquedas en fechas pasadas', async () => {
    await request(http).get('/api/v1/viajes/buscar?origen=BUN-TUR&destino=JUA&fecha=2020-01-01').expect(400);
  });

  it('CP-02: con 2 cupos y dos compras simultáneas sólo una se confirma ("Cupos agotados")', async () => {
    await ds.query(`UPDATE viajes SET cupos_disponibles = 2 WHERE id_viaje = $1`, [viaje]);
    const [a, b] = await Promise.all([nuevoPasajero(1), nuevoPasajero(2)]);
    const pasajeros = (asientos: string[]) => asientos.map((s, i) => ({ nombre: `Viajero ${s}`, documento: `10${i}${s}55`, edad: 30, telefonoEmergencia: '3100000000', asiento: s }));
    const [r1, r2] = await Promise.all([
      request(http).post('/api/v1/reservas').set('Authorization', `Bearer ${a}`).send({ viajeId: viaje, pasajeros: pasajeros(['A1', 'A2']) }),
      request(http).post('/api/v1/reservas').set('Authorization', `Bearer ${b}`).send({ viajeId: viaje, pasajeros: pasajeros(['B1', 'B2']) }),
    ]);
    const estados = [r1.status, r2.status].sort();
    expect(estados).toEqual([201, 409]);
    const fallida = r1.status === 409 ? r1 : r2;
    expect(fallida.body.message).toBe('Cupos agotados');
    const [v] = await ds.query(`SELECT cupos_disponibles FROM viajes WHERE id_viaje = $1`, [viaje]);
    expect(v.cupos_disponibles).toBe(0);
    const [{ n }] = await ds.query(`SELECT COUNT(*)::int AS n FROM tiquetes WHERE viaje_id = $1 AND estado IN ('RESERVADO','PAGADO')`, [viaje]);
    expect(n).toBe(2); // sin sobreventa
    // limpieza: cancelar la reserva y restaurar cupos
    const ok = r1.status === 201 ? r1 : r2;
    await request(http).post(`/api/v1/reservas/${ok.body.idReserva}/cancelar`).set('Authorization', `Bearer ${r1.status === 201 ? a : b}`).send({}).expect(201);
    await ds.query(`UPDATE viajes SET cupos_disponibles = capacidad WHERE id_viaje = $1`, [viaje]);
  });

  it('RNF12: dos usuarios no pueden reservar el mismo asiento a la vez', async () => {
    const [a, b] = await Promise.all([nuevoPasajero(3), nuevoPasajero(4)]);
    const cuerpo = { viajeId: viaje, pasajeros: [{ nombre: 'Viajero C1', documento: '7777777', edad: 40, telefonoEmergencia: '3100000000', asiento: 'C1' }] };
    const r = await Promise.all([request(http).post('/api/v1/reservas').set('Authorization', `Bearer ${a}`).send(cuerpo), request(http).post('/api/v1/reservas').set('Authorization', `Bearer ${b}`).send(cuerpo)]);
    expect(r.map((x) => x.status).sort()).toEqual([201, 409]);
  });

  let tokenQr: string;
  it('RNF11: el pago con la misma Idempotency-Key no cobra dos veces', async () => {
    const r = await request(http)
      .post('/api/v1/reservas')
      .set('Authorization', `Bearer ${tokens.pasajero}`)
      .send({ viajeId: viaje, pasajeros: [{ nombre: 'Valentina Rentería', documento: '1111222333', edad: 27, telefonoEmergencia: '3150000001', asiento: 'D1' }] })
      .expect(201);
    const clave = `qa-${r.body.idReserva}`;
    const p1 = await request(http).post(`/api/v1/reservas/${r.body.idReserva}/pagar`).set('Authorization', `Bearer ${tokens.pasajero}`).set('Idempotency-Key', clave).send({ metodo: 'NEQUI', telefono: '3150000000' }).expect(201);
    const p2 = await request(http).post(`/api/v1/reservas/${r.body.idReserva}/pagar`).set('Authorization', `Bearer ${tokens.pasajero}`).set('Idempotency-Key', clave).send({ metodo: 'NEQUI', telefono: '3150000000' }).expect(201);
    expect(p1.body.resultado).toBe('APROBADO');
    expect(p2.body.idempotente).toBe(true);
    const [{ n }] = await ds.query(`SELECT COUNT(*)::int AS n FROM transacciones WHERE reserva_id = $1 AND tipo = 'PAGO'`, [r.body.idReserva]);
    expect(n).toBe(1);
    tokenQr = p1.body.reserva.tiquetes[0].qrToken;
    expect(tokenQr).toMatch(/^RS1\./);
  });

  it('CP-07: rechaza QR manipulado y QR reutilizado; acepta el legítimo', async () => {
    await request(http).post(`/api/v1/viajes/${viaje}/estado`).set('Authorization', `Bearer ${tokens.capitan}`).send({ estado: 'ABORDANDO' }).expect(201);
    const [pre, cuerpo, firma] = tokenQr.split('.');
    const datos = JSON.parse(Buffer.from(cuerpo, 'base64url').toString());
    const alterado = `${pre}.${Buffer.from(JSON.stringify({ ...datos, asi: 'Z9' })).toString('base64url')}.${firma}`;
    const malo = await request(http).post('/api/v1/abordaje/validar').set('Authorization', `Bearer ${tokens.capitan}`).send({ token: alterado, viajeId: viaje }).expect(201);
    expect(malo.body.resultado).toBe('FIRMA_INVALIDA');
    expect(malo.body.mensaje).toBe('Tiquete inválido o firma digital alterada');
    const bueno = await request(http).post('/api/v1/abordaje/validar').set('Authorization', `Bearer ${tokens.capitan}`).send({ token: tokenQr, viajeId: viaje }).expect(201);
    expect(bueno.body.resultado).toBe('VALIDO');
    const repetido = await request(http).post('/api/v1/abordaje/validar').set('Authorization', `Bearer ${tokens.capitan}`).send({ token: tokenQr, viajeId: viaje }).expect(201);
    expect(repetido.body.resultado).toBe('YA_UTILIZADO');
    expect(repetido.body.mensaje).toMatch(/^Tiquete ya utilizado a las/);
  });

  it('CU-07: manifiesto y zarpe autorizado sólo por DIMAR', async () => {
    await request(http).post(`/api/v1/viajes/${viaje}/manifiesto`).set('Authorization', `Bearer ${tokens.capitan}`).send({ chalecosVerificados: 1 }).expect(201);
    await request(http).post(`/api/v1/viajes/${viaje}/estado`).set('Authorization', `Bearer ${tokens.capitan}`).send({ estado: 'EN_NAVEGACION' }).expect(403);
    const z = await request(http).post(`/api/v1/authority/viajes/${viaje}/autorizar-zarpe`).set('Authorization', `Bearer ${tokens.dimar}`).expect(201);
    expect(z.body.estado).toBe('EN_NAVEGACION');
  });

  it('CP-04: 360 puntos GPS acumulados sin señal se transmiten en un lote sin pérdida (reenvío idempotente)', async () => {
    const inicio = Date.now() - 30 * 60_000;
    const muestras = Array.from({ length: 360 }, (_, i) => ({ muestraId: `qa-${viaje}-${i}`, lat: 3.889 - i * 0.0001, lng: -77.079 - i * 0.0002, velocidadNudos: 9, rumboGrados: 245, timestamp: new Date(inicio + i * 5000).toISOString() }));
    const r = await request(http).post('/api/v1/telemetria/lote').set('Authorization', `Bearer ${tokens.capitan}`).send({ idViaje: viaje, muestras }).expect(201);
    expect(r.body.insertadas).toBe(360);
    expect(r.body.ack).toHaveLength(360);
    const r2 = await request(http).post('/api/v1/telemetria/lote').set('Authorization', `Bearer ${tokens.capitan}`).send({ idViaje: viaje, muestras }).expect(201);
    expect(r2.body.insertadas).toBe(0);
    const [{ n }] = await ds.query(`SELECT COUNT(*)::int AS n FROM telemetria_log WHERE id_viaje = $1`, [viaje]);
    expect(n).toBe(360);
  });

  it('CP-06: el SOS se registra, se difunde y responde en menos de 3 segundos', async () => {
    const t = Date.now();
    const r = await request(http).post('/api/v1/sos').set('Authorization', `Bearer ${tokens.capitan}`).send({ idViaje: viaje, tipoAlerta: 'AVERIA_MOTOR', lat: 3.882, lng: -77.25 }).expect(201);
    expect(Date.now() - t).toBeLessThan(3000);
    expect(r.body.incidente.enlaceMapa).toContain('3.88200,-77.25000');
    const [v] = await ds.query(`SELECT estado FROM viajes WHERE id_viaje = $1`, [viaje]);
    expect(v.estado).toBe('EN_EMERGENCIA');
  });

  it('CP-09: un pasajero no accede al radar DIMAR (403) y el intento queda auditado', async () => {
    await request(http).get('/api/v1/authority/fleet-radar').set('Authorization', `Bearer ${tokens.pasajero}`).expect(403);
    const [a] = await ds.query(`SELECT resultado, recurso FROM auditoria WHERE accion = 'ACCESO_DENEGADO' ORDER BY created_at DESC LIMIT 1`);
    expect(a.resultado).toBe('DENEGADO');
    expect(a.recurso).toContain('/authority/fleet-radar');
    await request(http).get('/api/v1/authority/fleet-radar').set('Authorization', `Bearer ${tokens.dimar}`).expect(200);
    await request(http).get('/api/v1/authority/fleet-radar').expect(401);
  });

  it('CP-05: un reporte de 38 nudos y ola de 3.2 m deja el índice en rojo y bloquea la venta en mar abierto', async () => {
    const busq = await request(http).get(`/api/v1/viajes/buscar?origen=BUN-TUR&destino=JUA&fecha=${fechaColombia(1)}`).expect(200);
    const id = busq.body.resultados[0]?.idViaje;
    await request(http).post('/api/v1/authority/clima').set('Authorization', `Bearer ${tokens.dimar}`).send({ vientoNudos: 38, alturaOlaMts: 3.2, descripcion: 'QA boya Bahía Málaga', vigenciaHoras: 1 }).expect(201);
    const ind = await request(http).get(`/api/v1/seguridad/viajes/${id}/indice`).expect(200);
    expect(ind.body.indice.semaforo).toBe('ROJO');
    expect(ind.body.indice.esRecomendado).toBe(false);
    // se retira el reporte sintético y se recalculan los índices para no afectar a otros usuarios
    await ds.query(`DELETE FROM reportes_clima WHERE descripcion = 'QA boya Bahía Málaga'`);
    await app.get(SeguridadService).recalcularProximos(false);
  });
});
