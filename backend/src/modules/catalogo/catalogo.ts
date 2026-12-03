import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsBoolean, IsIn, IsLatitude, IsLongitude, IsNumber, IsOptional, IsString, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { DataSource, Repository } from 'typeorm';
import { Public, Roles, UsuarioActual, UsuarioToken } from '../../common/auth';
import { Coordenada, coordsALineString, lineStringACoords, longitudPolilinea, puntoACoord } from '../../domain/geo';
import { Rol } from '../../domain/enums';
import { Empresa, Muelle, Ruta } from '../../infrastructure/database/entities';

// ---------- DTOs ----------
class PuntoDto {
  @ApiProperty() @IsLatitude() lat: number;
  @ApiProperty() @IsLongitude() lng: number;
}

export class CrearMuelleDto {
  @ApiProperty({ example: 'TUM' }) @Matches(/^[A-Z0-9-]{2,20}$/, { message: 'Código de muelle: mayúsculas, números y guiones' }) idMuelle: string;
  @ApiProperty() @IsString() @Length(3, 100) nombre: string;
  @ApiProperty() @IsString() @Length(2, 100) comunidad: string;
  @ApiProperty({ enum: ['PUERTO', 'BAHIA', 'RIO'] }) @IsIn(['PUERTO', 'BAHIA', 'RIO']) tipo: string;
  @ApiProperty() @IsLatitude() lat: number;
  @ApiProperty() @IsLongitude() lng: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(9.9) caladoMinimoMts?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) tasaUsoCop?: number;
}

export class CrearRutaDto {
  @ApiProperty() @IsString() origenId: string;
  @ApiProperty() @IsString() destinoId: string;
  @ApiPropertyOptional({ description: 'Puntos intermedios del canal autorizado', type: [PuntoDto] })
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PuntoDto)
  waypoints?: PuntoDto[];
  @ApiProperty({ enum: ['BAHIA_INTERNA', 'MAR_ABIERTO', 'ESTERO_RIO'] }) @IsIn(['BAHIA_INTERNA', 'MAR_ABIERTO', 'ESTERO_RIO']) zona: string;
  @ApiProperty() @IsBoolean() marAbierto: boolean;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0.3) @Max(5) caladoRequeridoMts?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(3, 120) nombre?: string;
}

export class ActualizarRutaDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() activa?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(3, 120) nombre?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['BAHIA_INTERNA', 'MAR_ABIERTO', 'ESTERO_RIO']) zona?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() marAbierto?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0.3) @Max(5) caladoRequeridoMts?: number;
  @ApiPropertyOptional({ type: [PuntoDto] }) @IsOptional() @ArrayMinSize(0) @ValidateNested({ each: true }) @Type(() => PuntoDto) waypoints?: PuntoDto[];
}

// ---------- Vistas ----------
export function vistaMuelle(m: Muelle) {
  const c = puntoACoord(m.ubicacion as never);
  return { idMuelle: m.idMuelle, nombre: m.nombre, comunidad: m.comunidad, tipo: m.tipo, lat: c?.lat, lng: c?.lng, esFlotante: m.esFlotante, caladoMinimoMts: m.caladoMinimoMts, tasaUsoCop: m.tasaUsoCop, activo: m.activo };
}

export function vistaRuta(r: Ruta, conTrazado = true) {
  return {
    codigoRuta: r.codigoRuta,
    nombre: r.nombre,
    origen: r.origen ? vistaMuelle(r.origen) : { idMuelle: r.origenId },
    destino: r.destino ? vistaMuelle(r.destino) : { idMuelle: r.destinoId },
    distanciaMillas: r.distanciaMillas,
    tiempoPromedioMin: r.tiempoPromedioMin,
    zona: r.zona,
    marAbierto: r.marAbierto,
    caladoRequeridoMts: r.caladoRequeridoMts,
    activa: r.activa,
    creadaPorEmpresa: r.creadaPorEmpresa,
    ...(conTrazado ? { trazado: lineStringACoords(r.trazadoCanal as never) } : {}),
  };
}

// ---------- Servicio ----------
@Injectable()
export class CatalogoService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Muelle) private readonly muelles: Repository<Muelle>,
    @InjectRepository(Ruta) private readonly rutas: Repository<Ruta>,
    @InjectRepository(Empresa) private readonly empresas: Repository<Empresa>,
  ) {}

  async listarMuelles() {
    return (await this.muelles.find({ where: { activo: true }, order: { tipo: 'ASC', nombre: 'ASC' } })).map(vistaMuelle);
  }

  /** CU-01 paso 2: destinos náuticos alcanzables desde un muelle de origen. */
  async destinosDesde(origenId: string) {
    const rutas = await this.rutas.find({ where: { origenId, activa: true }, relations: { destino: true } });
    return rutas.map((r) => ({ ...vistaMuelle(r.destino), codigoRuta: r.codigoRuta, tiempoPromedioMin: r.tiempoPromedioMin, distanciaMillas: r.distanciaMillas }));
  }

  async listarRutas(todas = false) {
    const rutas = await this.rutas.find({ where: todas ? {} : { activa: true }, relations: { origen: true, destino: true }, order: { codigoRuta: 'ASC' } });
    return rutas.map((r) => vistaRuta(r));
  }

  async crearMuelle(dto: CrearMuelleDto) {
    if (await this.muelles.findOne({ where: { idMuelle: dto.idMuelle } })) throw new BadRequestException('Ya existe un muelle con ese código');
    await this.ds.query(
      `INSERT INTO muelles (id_muelle, nombre, comunidad, tipo, ubicacion, es_flotante, calado_minimo_mts, tasa_uso_cop) VALUES ($1,$2,$3,$4, ST_SetSRID(ST_MakePoint($5,$6),4326), $7, $8, $9)`,
      [dto.idMuelle, dto.nombre, dto.comunidad, dto.tipo, dto.lng, dto.lat, dto.tipo !== 'PUERTO', dto.caladoMinimoMts ?? 1.5, dto.tasaUsoCop ?? 0],
    );
    return vistaMuelle((await this.muelles.findOne({ where: { idMuelle: dto.idMuelle } }))!);
  }

  /** RF39 / RF48: registro de rutas. Distancia y tiempo promedio se calculan del trazado. */
  async crearRuta(dto: CrearRutaDto, u: UsuarioToken) {
    if (u.rol === Rol.OPERADOR) {
      const emp = u.empresaId ? await this.empresas.findOne({ where: { idEmpresa: u.empresaId } }) : null;
      if (!emp || emp.estado !== 'APROBADA') throw new ForbiddenException('La empresa debe estar aprobada para registrar rutas');
    }
    const [origen, destino] = await Promise.all([this.muelles.findOne({ where: { idMuelle: dto.origenId } }), this.muelles.findOne({ where: { idMuelle: dto.destinoId } })]);
    if (!origen || !destino) throw new NotFoundException('Muelle de origen o destino no existe');
    if (origen.idMuelle === destino.idMuelle) throw new BadRequestException('Origen y destino deben ser diferentes');
    const codigo = `${origen.idMuelle}-${destino.idMuelle}`;
    if (await this.rutas.findOne({ where: { codigoRuta: codigo } })) throw new BadRequestException(`La ruta ${codigo} ya existe`);
    const puntos: Coordenada[] = [puntoACoord(origen.ubicacion as never)!, ...(dto.waypoints ?? []), puntoACoord(destino.ubicacion as never)!];
    const distancia = longitudPolilinea(puntos);
    await this.ds.query(
      `INSERT INTO rutas (codigo_ruta, nombre, origen_id, destino_id, distancia_millas, tiempo_promedio_min, trazado_canal, zona, mar_abierto, calado_requerido_mts, creada_por_empresa)
       VALUES ($1,$2,$3,$4,$5,$6, ST_SetSRID(ST_GeomFromGeoJSON($7),4326), $8,$9,$10,$11)`,
      [
        codigo,
        dto.nombre ?? `${origen.comunidad} → ${destino.comunidad}`,
        origen.idMuelle,
        destino.idMuelle,
        distancia.toFixed(2),
        Math.round((distancia / 18) * 60 + 5),
        JSON.stringify(coordsALineString(puntos)),
        dto.zona,
        dto.marAbierto,
        dto.caladoRequeridoMts ?? 1.0,
        u.rol === Rol.OPERADOR ? u.empresaId : null,
      ],
    );
    return vistaRuta((await this.rutas.findOne({ where: { codigoRuta: codigo }, relations: { origen: true, destino: true } }))!);
  }

  async actualizarRuta(codigo: string, dto: ActualizarRutaDto, u: UsuarioToken) {
    const ruta = await this.rutas.findOne({ where: { codigoRuta: codigo }, relations: { origen: true, destino: true } });
    if (!ruta) throw new NotFoundException('Ruta no encontrada');
    if (u.rol === Rol.OPERADOR && ruta.creadaPorEmpresa !== u.empresaId) throw new ForbiddenException('Sólo el administrador o la empresa que creó la ruta pueden modificarla');
    const { waypoints, ...resto } = dto;
    if (Object.keys(resto).length) await this.rutas.update(codigo, resto);
    if (waypoints) {
      const puntos = [puntoACoord(ruta.origen.ubicacion as never)!, ...waypoints, puntoACoord(ruta.destino.ubicacion as never)!];
      const d = longitudPolilinea(puntos);
      await this.ds.query(`UPDATE rutas SET trazado_canal = ST_SetSRID(ST_GeomFromGeoJSON($2),4326), distancia_millas = $3, tiempo_promedio_min = $4 WHERE codigo_ruta = $1`, [
        codigo,
        JSON.stringify(coordsALineString(puntos)),
        d.toFixed(2),
        Math.round((d / 18) * 60 + 5),
      ]);
    }
    return vistaRuta((await this.rutas.findOne({ where: { codigoRuta: codigo }, relations: { origen: true, destino: true } }))!);
  }
}

// ---------- Controlador ----------
@ApiTags('Catálogo de muelles y rutas (RF39, RF48)')
@Controller('catalogo')
export class CatalogoController {
  constructor(private readonly catalogo: CatalogoService) {}

  @Public()
  @Get('muelles')
  muelles() {
    return this.catalogo.listarMuelles();
  }

  @Public()
  @Get('muelles/:id/destinos')
  destinos(@Param('id') id: string) {
    return this.catalogo.destinosDesde(id);
  }

  @Public()
  @Get('rutas')
  rutas(@Query('todas') todas?: string) {
    return this.catalogo.listarRutas(todas === '1' || todas === 'true');
  }

  @ApiBearerAuth()
  @Roles(Rol.ADMIN)
  @Post('muelles')
  crearMuelle(@Body() dto: CrearMuelleDto) {
    return this.catalogo.crearMuelle(dto);
  }

  @ApiBearerAuth()
  @Roles(Rol.OPERADOR, Rol.ADMIN)
  @Post('rutas')
  crearRuta(@Body() dto: CrearRutaDto, @UsuarioActual() u: UsuarioToken) {
    return this.catalogo.crearRuta(dto, u);
  }

  @ApiBearerAuth()
  @Roles(Rol.OPERADOR, Rol.ADMIN)
  @Patch('rutas/:codigo')
  actualizarRuta(@Param('codigo') codigo: string, @Body() dto: ActualizarRutaDto, @UsuarioActual() u: UsuarioToken) {
    return this.catalogo.actualizarRuta(codigo, dto, u);
  }
}
