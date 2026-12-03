import { Column, CreateDateColumn, Entity, JoinColumn, LineString, ManyToOne, OneToMany, Point, PrimaryColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * com.rutasegura.infrastructure — Adaptadores de persistencia (TypeORM ↔ PostgreSQL/PostGIS).
 * El esquema se crea con schema.sql (synchronize desactivado); la estrategia SnakeNamingStrategy
 * traduce camelCase → snake_case.
 */
const num = {
  to: (v?: number | null) => v,
  from: (v?: string | null) => (v === null || v === undefined ? (v as null | undefined) : Number(v)),
};

@Entity('empresas')
export class Empresa {
  @PrimaryGeneratedColumn('uuid', { name: 'id_empresa' }) idEmpresa: string;
  @Column() nit: string;
  @Column() razonSocial: string;
  @Column({ type: 'varchar', nullable: true }) habilitacionMintransporte: string | null;
  @Column({ type: 'varchar', nullable: true }) telefono: string | null;
  @Column({ type: 'varchar', nullable: true }) correo: string | null;
  @Column() color: string;
  @Column() estado: string;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('usuarios')
export class Usuario {
  @PrimaryGeneratedColumn('uuid', { name: 'id_usuario' }) idUsuario: string;
  @Column() nombreCompleto: string;
  @Column() correo: string;
  @Column() telefono: string;
  @Column({ select: false }) passwordHash: string;
  @Column() rol: string;
  @Column() activo: boolean;
  @Column({ type: 'varchar', nullable: true }) tipoDocumento: string | null;
  @Column({ type: 'varchar', nullable: true }) numDocumento: string | null;
  @Column({ type: 'varchar', nullable: true }) comunidadResidencia: string | null;
  @Column() tipoUsuario: string;
  @Column({ type: 'varchar', nullable: true }) documentoArchivo: string | null;
  @Column() estadoVerificacion: string;
  @Column({ type: 'varchar', nullable: true }) licenciaDimar: string | null;
  @Column({ type: 'int', nullable: true }) aniosExperiencia: number | null;
  @Column({ type: 'date', nullable: true }) vigenciaCertificado: string | null;
  @Column({ type: 'uuid', nullable: true }) empresaId: string | null;
  @ManyToOne(() => Empresa, { nullable: true }) @JoinColumn({ name: 'empresa_id' }) empresa?: Empresa | null;
  @Column({ type: 'varchar', nullable: true, select: false }) codigoRecuperacionHash: string | null;
  @Column({ type: 'timestamptz', nullable: true, select: false }) codigoRecuperacionExpira: Date | null;
  @Column({ select: false }) intentosRecuperacion: number;
  @Column({ type: 'timestamptz', nullable: true }) ultimoAcceso: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

@Entity('muelles')
export class Muelle {
  @PrimaryColumn({ name: 'id_muelle' }) idMuelle: string;
  @Column() nombre: string;
  @Column() comunidad: string;
  @Column() tipo: string;
  @Column({ type: 'geometry', spatialFeatureType: 'Point', srid: 4326 }) ubicacion: Point;
  @Column() esFlotante: boolean;
  @Column({ type: 'numeric', transformer: num }) caladoMinimoMts: number;
  @Column({ type: 'numeric', transformer: num }) tasaUsoCop: number;
  @Column() activo: boolean;
}

@Entity('rutas')
export class Ruta {
  @PrimaryColumn({ name: 'codigo_ruta' }) codigoRuta: string;
  @Column() nombre: string;
  @Column() origenId: string;
  @Column() destinoId: string;
  @ManyToOne(() => Muelle) @JoinColumn({ name: 'origen_id' }) origen: Muelle;
  @ManyToOne(() => Muelle) @JoinColumn({ name: 'destino_id' }) destino: Muelle;
  @Column({ type: 'numeric', transformer: num }) distanciaMillas: number;
  @Column() tiempoPromedioMin: number;
  @Column({ type: 'geometry', spatialFeatureType: 'LineString', srid: 4326 }) trazadoCanal: LineString;
  @Column() zona: string;
  @Column() marAbierto: boolean;
  @Column({ type: 'numeric', transformer: num }) caladoRequeridoMts: number;
  @Column({ type: 'uuid', nullable: true }) creadaPorEmpresa: string | null;
  @Column() activa: boolean;
}

@Entity('embarcaciones')
export class Embarcacion {
  @PrimaryColumn({ name: 'matricula_dimar' }) matriculaDimar: string;
  @Column() nombreLancha: string;
  @Column({ type: 'uuid' }) operadorId: string;
  @ManyToOne(() => Empresa) @JoinColumn({ name: 'operador_id' }) operador: Empresa;
  @Column() tipo: string;
  @Column() capacidadPasajeros: number;
  @Column() potenciaMotoresHp: number;
  @Column() numeroMotores: number;
  @Column({ type: 'numeric', transformer: num }) velocidadCruceroNudos: number;
  @Column({ type: 'numeric', nullable: true, transformer: num }) esloraMetros: number | null;
  @Column() chalecosCertificados: number;
  @Column({ type: 'date' }) fechaVenceInspeccion: string;
  @Column({ type: 'date', nullable: true }) polizaVigenteHasta: string | null;
  @Column() estado: string;
}

@Entity('viajes')
export class Viaje {
  @PrimaryGeneratedColumn('uuid', { name: 'id_viaje' }) idViaje: string;
  @Column() codigoRuta: string;
  @ManyToOne(() => Ruta) @JoinColumn({ name: 'codigo_ruta' }) ruta: Ruta;
  @Column() matriculaLancha: string;
  @ManyToOne(() => Embarcacion) @JoinColumn({ name: 'matricula_lancha' }) embarcacion: Embarcacion;
  @Column({ type: 'uuid' }) capitanId: string;
  @ManyToOne(() => Usuario) @JoinColumn({ name: 'capitan_id' }) capitan: Usuario;
  @Column({ type: 'timestamptz' }) fechaHoraSalida: Date;
  @Column({ type: 'timestamptz' }) fechaHoraArriboEstimada: Date;
  @Column({ type: 'numeric', transformer: num }) tarifaCop: number;
  @Column({ type: 'numeric', transformer: num }) tarifaComunitariaCop: number;
  @Column() capacidad: number;
  @Column() cuposDisponibles: number;
  @Column() abordados: number;
  @Column() estado: string;
  @Column() retrasoMin: number;
  @Column({ type: 'varchar', nullable: true }) motivoEstado: string | null;
  @Column() scoreSeguridad: number;
  @Column({ type: 'timestamptz', nullable: true }) manifiestoGeneradoAt: Date | null;
  @Column({ type: 'int', nullable: true }) chalecosVerificados: number | null;
  @Column({ type: 'uuid', nullable: true }) zarpeAutorizadoPor: string | null;
  @Column({ type: 'timestamptz', nullable: true }) zarpeAutorizadoAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) horaZarpeReal: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) horaArriboReal: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('promociones')
export class Promocion {
  @PrimaryColumn() codigo: string;
  @Column() descripcion: string;
  @Column({ type: 'int', nullable: true }) porcentaje: number | null;
  @Column({ type: 'numeric', nullable: true, transformer: num }) montoFijoCop: number | null;
  @Column({ type: 'timestamptz' }) validoDesde: Date;
  @Column({ type: 'timestamptz' }) validoHasta: Date;
  @Column({ type: 'int', nullable: true }) usosMaximos: number | null;
  @Column() usos: number;
  @Column() activa: boolean;
}

@Entity('reservas')
export class Reserva {
  @PrimaryGeneratedColumn('uuid', { name: 'id_reserva' }) idReserva: string;
  @Column() codigo: string;
  @Column({ type: 'uuid', nullable: true }) usuarioId: string | null;
  @ManyToOne(() => Usuario, { nullable: true }) @JoinColumn({ name: 'usuario_id' }) usuario?: Usuario | null;
  @Column({ type: 'uuid' }) viajeId: string;
  @ManyToOne(() => Viaje) @JoinColumn({ name: 'viaje_id' }) viaje: Viaje;
  @Column() cantPasajeros: number;
  @Column({ type: 'numeric', transformer: num }) subtotal: number;
  @Column({ type: 'numeric', transformer: num }) tasaMuelle: number;
  @Column({ type: 'numeric', transformer: num }) descuento: number;
  @Column({ type: 'numeric', transformer: num }) totalPagar: number;
  @Column({ type: 'numeric', transformer: num }) comisionPlataforma: number;
  @Column({ type: 'varchar', nullable: true }) codigoPromo: string | null;
  @Column() estadoPago: string;
  @Column({ type: 'varchar', nullable: true }) metodoPago: string | null;
  @Column({ type: 'varchar', nullable: true }) referenciaPago: string | null;
  @Column() canal: string;
  @Column({ type: 'varchar', nullable: true }) correoContacto: string | null;
  @Column({ type: 'varchar', nullable: true }) telefonoContacto: string | null;
  @Column({ type: 'timestamptz', nullable: true }) expiraAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) pagadoAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) canceladoAt: Date | null;
  @Column({ type: 'numeric', transformer: num }) montoReembolsado: number;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @OneToMany(() => Tiquete, (t) => t.reserva) tiquetes: Tiquete[];
}

@Entity('tiquetes')
export class Tiquete {
  @PrimaryGeneratedColumn('uuid', { name: 'id_tiquete' }) idTiquete: string;
  @Column({ type: 'uuid' }) reservaId: string;
  @ManyToOne(() => Reserva, (r) => r.tiquetes, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'reserva_id' }) reserva: Reserva;
  @Column({ type: 'uuid' }) viajeId: string;
  @ManyToOne(() => Viaje) @JoinColumn({ name: 'viaje_id' }) viaje: Viaje;
  @Column() asiento: string;
  @Column() nombrePasajero: string;
  @Column() documento: string;
  @Column() edad: number;
  @Column() telefonoEmergencia: string;
  @Column() tipoTarifa: string;
  @Column({ type: 'numeric', transformer: num }) valor: number;
  @Column() estado: string;
  @Column({ type: 'text', nullable: true }) qrToken: string | null;
  @Column({ type: 'timestamptz', nullable: true }) abordadoAt: Date | null;
  @Column({ type: 'uuid', nullable: true }) abordadoPor: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('transacciones')
export class Transaccion {
  @PrimaryGeneratedColumn('uuid', { name: 'id_transaccion' }) idTransaccion: string;
  @Column({ type: 'uuid' }) reservaId: string;
  @Column() tipo: string;
  @Column() metodo: string;
  @Column({ type: 'numeric', transformer: num }) monto: number;
  @Column() estado: string;
  @Column({ type: 'varchar', nullable: true }) referenciaExterna: string | null;
  @Column({ type: 'varchar', nullable: true }) idempotencyKey: string | null;
  @Column({ type: 'varchar', nullable: true }) detalle: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('incidentes_sos')
export class IncidenteSos {
  @PrimaryGeneratedColumn('uuid', { name: 'id_incidente' }) idIncidente: string;
  @Column({ type: 'uuid', nullable: true, name: 'id_viaje' }) idViaje: string | null;
  @ManyToOne(() => Viaje, { nullable: true }) @JoinColumn({ name: 'id_viaje' }) viaje?: Viaje | null;
  @Column({ type: 'varchar', nullable: true }) matricula: string | null;
  @Column({ type: 'uuid', nullable: true }) capitanId: string | null;
  @Column() tipoAlerta: string;
  @Column({ type: 'geometry', spatialFeatureType: 'Point', srid: 4326 }) posicionSos: Point;
  @Column({ type: 'numeric', nullable: true, transformer: num }) velocidadNudos: number | null;
  @Column({ type: 'numeric', nullable: true, transformer: num }) rumboGrados: number | null;
  @Column() personasABordo: number;
  @Column() silencioso: boolean;
  @Column({ type: 'varchar', nullable: true }) descripcion: string | null;
  @Column({ type: 'varchar', nullable: true }) canales: string | null;
  @Column() lanchasNotificadas: number;
  @Column() estadoAtencion: string;
  @Column({ type: 'uuid', nullable: true }) atendidoPor: string | null;
  @Column({ type: 'timestamptz', nullable: true }) atendidoAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) resueltoAt: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('incidentes_historicos')
export class IncidenteHistorico {
  @PrimaryGeneratedColumn() id: number;
  @Column() codigoRuta: string;
  @Column({ type: 'date' }) fecha: string;
  @Column() tipo: string;
  @Column({ type: 'varchar', nullable: true }) descripcion: string | null;
}

@Entity('reportes_clima')
export class ReporteClima {
  @PrimaryGeneratedColumn() id: number;
  @Column() zona: string;
  @Column() fuente: string;
  @Column({ type: 'numeric', transformer: num }) vientoNudos: number;
  @Column({ type: 'numeric', nullable: true, transformer: num }) rafagasNudos: number | null;
  @Column({ type: 'numeric', transformer: num }) alturaOlaMts: number;
  @Column({ type: 'numeric', nullable: true, transformer: num }) lluviaMm: number | null;
  @Column({ type: 'varchar', nullable: true }) descripcion: string | null;
  @Column({ type: 'uuid', nullable: true }) reportadoPor: string | null;
  @Column({ type: 'timestamptz', nullable: true }) vigenteHasta: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('ordenes_puerto')
export class OrdenPuerto {
  @PrimaryGeneratedColumn() id: number;
  @Column() tipo: string;
  @Column() motivo: string;
  @Column() alcance: string;
  @Column() activa: boolean;
  @Column({ type: 'uuid', nullable: true }) emitidaPor: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @Column({ type: 'timestamptz', nullable: true }) levantadaAt: Date | null;
}

@Entity('alertas')
export class Alerta {
  @PrimaryGeneratedColumn() id: number;
  @Column() tipo: string;
  @Column() severidad: string;
  @Column({ type: 'uuid', nullable: true, name: 'id_viaje' }) idViaje: string | null;
  @Column({ type: 'varchar', nullable: true }) matricula: string | null;
  @Column() mensaje: string;
  @Column({ type: 'jsonb', nullable: true }) datos: Record<string, unknown> | null;
  @Column() atendida: boolean;
  @Column({ type: 'uuid', nullable: true }) atendidaPor: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('notificaciones')
export class Notificacion {
  @PrimaryGeneratedColumn() id: number;
  @Column({ type: 'uuid', nullable: true }) usuarioId: string | null;
  @Column({ type: 'varchar', nullable: true }) destino: string | null;
  @Column() canal: string;
  @Column() tipo: string;
  @Column() titulo: string;
  @Column() mensaje: string;
  @Column({ type: 'jsonb', nullable: true }) datos: Record<string, unknown> | null;
  @Column() leida: boolean;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('calificaciones')
export class Calificacion {
  @PrimaryGeneratedColumn() id: number;
  @Column({ type: 'uuid' }) usuarioId: string;
  @ManyToOne(() => Usuario) @JoinColumn({ name: 'usuario_id' }) usuario?: Usuario;
  @Column({ type: 'uuid' }) viajeId: string;
  @Column() puntuacion: number;
  @Column({ type: 'varchar', nullable: true }) comentario: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity('auditoria')
export class Auditoria {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ type: 'uuid', nullable: true }) usuarioId: string | null;
  @Column({ type: 'varchar', nullable: true }) rol: string | null;
  @Column() accion: string;
  @Column({ type: 'varchar', nullable: true }) recurso: string | null;
  @Column() resultado: string;
  @Column({ type: 'varchar', nullable: true }) ip: string | null;
  @Column({ type: 'jsonb', nullable: true }) detalle: Record<string, unknown> | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

export const ENTIDADES = [
  Empresa,
  Usuario,
  Muelle,
  Ruta,
  Embarcacion,
  Viaje,
  Promocion,
  Reserva,
  Tiquete,
  Transaccion,
  IncidenteSos,
  IncidenteHistorico,
  ReporteClima,
  OrdenPuerto,
  Alerta,
  Notificacion,
  Calificacion,
  Auditoria,
];
