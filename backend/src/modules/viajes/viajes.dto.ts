import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export class BuscarViajesDto {
  @ApiProperty({ example: 'BUN-TUR' }) @IsString() origen: string;
  @ApiPropertyOptional({ example: 'JUA' }) @IsOptional() @IsString() destino?: string;
  @ApiPropertyOptional({ example: '2026-12-05' }) @IsOptional() @Matches(FECHA) fecha?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10) pasajeros?: number;
  @ApiPropertyOptional({ enum: ['salida', 'precio', 'duracion', 'seguridad', 'cupos'] }) @IsOptional() @IsIn(['salida', 'precio', 'duracion', 'seguridad', 'cupos']) orden?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() precioMax?: number;
  @ApiPropertyOptional({ example: '06:00' }) @IsOptional() @Matches(HORA) horaDesde?: string;
  @ApiPropertyOptional({ example: '12:00' }) @IsOptional() @Matches(HORA) horaHasta?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() empresa?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() duracionMax?: number;
  @ApiPropertyOptional({ enum: ['LANCHA', 'MOTONAVE', 'PANGA'] }) @IsOptional() @IsIn(['LANCHA', 'MOTONAVE', 'PANGA']) tipoEmbarcacion?: string;
}

export class ProgramarViajesDto {
  @ApiProperty({ example: 'BUN-JUA' }) @IsString() codigoRuta: string;
  @ApiProperty({ example: 'MC-01-0101' }) @IsString() matriculaLancha: string;
  @ApiProperty() @IsUUID() capitanId: string;
  @ApiProperty({ example: '2026-12-10', description: 'Primera fecha' }) @Matches(FECHA) fecha: string;
  @ApiPropertyOptional({ example: '2026-12-20', description: 'Repetir diariamente hasta esta fecha (inclusive)' }) @IsOptional() @Matches(FECHA) hastaFecha?: string;
  @ApiPropertyOptional({ example: [1, 3, 5], description: 'Días de la semana (0 = domingo) cuando se repite' }) @IsOptional() @IsArray() @IsInt({ each: true }) diasSemana?: number[];
  @ApiProperty({ example: ['08:00', '14:00'] }) @ArrayMinSize(1) @ArrayMaxSize(12) @Matches(HORA, { each: true }) horas: string[];
  @ApiPropertyOptional({ description: 'Duración en minutos (por defecto el tiempo promedio de la ruta)' }) @IsOptional() @IsInt() @Min(5) @Max(720) duracionMin?: number;
  @ApiProperty({ example: 35000 }) @IsNumber() @Min(1000) tarifaCop: number;
  @ApiPropertyOptional({ example: 25000 }) @IsOptional() @IsNumber() @Min(0) tarifaComunitariaCop?: number;
}

export class TarifaDto {
  @ApiProperty() @IsNumber() @Min(1000) tarifaCop: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) tarifaComunitariaCop?: number;
}

export class ActualizarViajeDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() capitanId?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() fechaHoraSalida?: string;
}

export const ESTADOS_DESTINO = ['RETRASADO', 'ABORDANDO', 'EN_NAVEGACION', 'ARRIBADO', 'FINALIZADO', 'CANCELADO'] as const;

export class CambiarEstadoDto {
  @ApiProperty({ enum: ESTADOS_DESTINO }) @IsIn(ESTADOS_DESTINO as unknown as string[]) estado: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(0, 250) motivo?: string;
  @ApiPropertyOptional({ description: 'Minutos de retraso (estado RETRASADO)' }) @IsOptional() @IsInt() @Min(1) @Max(600) retrasoMin?: number;
}

export class ManifiestoDto {
  @ApiProperty({ description: 'Chalecos salvavidas colocados verificados por el despachador' }) @IsInt() @Min(0) chalecosVerificados: number;
}

export class CalificarDto {
  @ApiProperty({ minimum: 1, maximum: 5 }) @IsInt() @Min(1) @Max(5) puntuacion: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(0, 500) comentario?: string;
}
