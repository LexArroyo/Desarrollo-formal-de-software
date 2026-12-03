import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, In, LessThan, Repository } from 'typeorm';
import { CONFIG } from '../../config';
import { EstadoViaje } from '../../domain/enums';
import { Coordenada, dentroDePoligono, distanciaMillas, GEOCERCA_BAHIA_INTERNA, interpolar, lineStringACoords, rumbo } from '../../domain/geo';
import { Viaje } from '../../infrastructure/database/entities';
import { NotificacionesService } from '../../infrastructure/notifications/notificaciones.service';
import { RealtimeService } from '../../infrastructure/realtime/realtime.service';
import { filasDe } from '../reservas/reservas.service';
import { TelemetriaService } from './telemetria.service';

interface Perfil {
  puntos: { p: Coordenada; t: number; rumbo: number; vel: number }[];
  duracionH: number;
}

/**
 * Simulador de flota (sólo demostración): mueve por su corredor las lanchas marcadas como
 * SIMULACION, respetando 9.5 nudos en la bahía interna (RN-05) y la velocidad crucero fuera de ella.
 * Permite ver el radar DIMAR y el seguimiento de pasajeros con movimiento sin terminales reales.
 */
@Injectable()
export class SimuladorFlotaService {
  private readonly log = new Logger('Simulador');
  private perfiles = new Map<string, Perfil>();

  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Viaje) private readonly viajes: Repository<Viaje>,
    private readonly telemetria: TelemetriaService,
    private readonly realtime: RealtimeService,
    private readonly notificaciones: NotificacionesService,
  ) {}

  private perfil(clave: string, ruta: Coordenada[], crucero: number): Perfil {
    const c = this.perfiles.get(clave);
    if (c) return c;
    const puntos: Perfil['puntos'] = [];
    let t = 0;
    for (let i = 1; i < ruta.length; i++) {
      const a = ruta[i - 1];
      const b = ruta[i];
      const d = distanciaMillas(a, b);
      const n = Math.max(1, Math.ceil(d / 0.1));
      const r = rumbo(a, b);
      for (let k = 0; k < n; k++) {
        const p = interpolar(a, b, k / n);
        const vel = dentroDePoligono(p, GEOCERCA_BAHIA_INTERNA) ? 9.5 : crucero * 0.9;
        puntos.push({ p, t, rumbo: r, vel });
        t += d / n / vel;
      }
    }
    puntos.push({ p: ruta[ruta.length - 1], t, rumbo: puntos[puntos.length - 1]?.rumbo ?? 0, vel: 3 });
    const perfil = { puntos, duracionH: t };
    this.perfiles.set(clave, perfil);
    return perfil;
  }

  @Interval(4000)
  async tick() {
    if (!CONFIG.tareasProgramadas || process.env.SIMULADOR_FLOTA === 'false') return;
    const lista = await this.viajes.find({ where: { estado: In([EstadoViaje.EN_NAVEGACION]), motivoEstado: 'SIMULACION' }, relations: { ruta: true, embarcacion: true } });
    for (const v of lista) {
      try {
        const ruta = lineStringACoords(v.ruta.trazadoCanal as never);
        const perfil = this.perfil(v.codigoRuta + v.matriculaLancha, ruta, v.embarcacion.velocidadCruceroNudos);
        const inicio = new Date(v.horaZarpeReal ?? v.fechaHoraSalida).getTime();
        const horas = (Date.now() - inicio) / 3_600_000;
        if (horas >= perfil.duracionH) {
          await this.arribar(v);
          continue;
        }
        const i = Math.max(0, perfil.puntos.findIndex((x) => x.t > horas) - 1);
        const actual = perfil.puntos[i];
        const siguiente = perfil.puntos[i + 1] ?? actual;
        const f = siguiente.t > actual.t ? (horas - actual.t) / (siguiente.t - actual.t) : 0;
        const p = interpolar(actual.p, siguiente.p, Math.max(0, Math.min(1, f)));
        const ruido = (Math.random() - 0.5) * 0.6;
        await this.telemetria.ingerir(
          v.idViaje,
          [{ muestraId: randomUUID(), lat: p.lat, lng: p.lng, velocidadNudos: Math.max(0, Math.round((actual.vel + ruido) * 10) / 10), rumboGrados: Math.round(actual.rumbo), nivelBateria: 80, precisionMts: 5, timestamp: new Date().toISOString() }],
          'SIMULADO',
        );
      } catch (e) {
        this.log.warn(`Simulación ${v.idViaje}: ${(e as Error).message}`);
      }
    }
    // los viajes simulados que arribaron hace más de 15 minutos se dan por finalizados
    await this.viajes.update({ estado: EstadoViaje.ARRIBADO, motivoEstado: 'SIMULACION', horaArriboReal: LessThan(new Date(Date.now() - 15 * 60_000)) }, { estado: EstadoViaje.FINALIZADO });
  }

  private async arribar(v: Viaje) {
    await this.viajes.update(v.idViaje, { estado: EstadoViaje.ARRIBADO, horaArriboReal: new Date() });
    this.telemetria.invalidar(v.idViaje);
    const evento = { idViaje: v.idViaje, estado: EstadoViaje.ARRIBADO, estadoEtiqueta: 'Arribado' };
    this.realtime.aViaje(v.idViaje, 'viaje:estado', evento);
    this.realtime.aFlota('viaje:estado', evento, v.embarcacion.operadorId);
    await this.notificaciones.notificarPasajerosViaje(v.idViaje, { titulo: 'Viaje arribado', mensaje: `${v.embarcacion.nombreLancha} arribó a destino. ¡Gracias por viajar seguro! Califica el servicio.`, tipo: 'VIAJE' }, ['APP']);
  }

  /** Pone a navegar hasta `cantidad` viajes de hoy para la demostración del radar. */
  async iniciar(cantidad = 4) {
    const candidatos: { id_viaje: string }[] = await this.ds.query(
      `SELECT v.id_viaje FROM viajes v JOIN usuarios u ON u.id_usuario = v.capitan_id
       WHERE v.estado IN ('PROGRAMADO','RETRASADO','ABORDANDO') AND u.correo <> 'capitan@rutasegura.co'
         AND v.fecha_hora_salida BETWEEN NOW() - INTERVAL '4 hours' AND NOW() + INTERVAL '36 hours'
       ORDER BY ABS(EXTRACT(EPOCH FROM (v.fecha_hora_salida - NOW()))) LIMIT $1`,
      [cantidad],
    );
    const ahora = new Date();
    for (const c of candidatos) {
      await this.ds.transaction(async (m) => {
        const abordados = filasDe(await m.query(`UPDATE tiquetes SET estado = 'ABORDADO', abordado_at = NOW() WHERE viaje_id = $1 AND estado = 'PAGADO' RETURNING id_tiquete`, [c.id_viaje])).length;
        await m.query(
          `UPDATE viajes SET estado = 'EN_NAVEGACION', motivo_estado = 'SIMULACION', abordados = abordados + $2, hora_zarpe_real = $3, zarpe_autorizado_at = $3,
             manifiesto_generado_at = COALESCE(manifiesto_generado_at, $3), chalecos_verificados = abordados + $2,
             fecha_hora_arribo_estimada = $3::timestamptz + (fecha_hora_arribo_estimada - fecha_hora_salida)
           WHERE id_viaje = $1`,
          [c.id_viaje, abordados, ahora],
        );
      });
      this.telemetria.invalidar(c.id_viaje);
      this.realtime.aFlota('viaje:estado', { idViaje: c.id_viaje, estado: EstadoViaje.EN_NAVEGACION, estadoEtiqueta: 'En navegación' });
    }
    return { iniciados: candidatos.length };
  }

  async detener() {
    const r = await this.viajes.update({ estado: EstadoViaje.EN_NAVEGACION, motivoEstado: 'SIMULACION' }, { estado: EstadoViaje.ARRIBADO, horaArriboReal: new Date() });
    return { detenidos: r.affected ?? 0 };
  }
}
