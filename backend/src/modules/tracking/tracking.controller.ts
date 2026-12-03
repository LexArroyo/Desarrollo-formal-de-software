import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsDateString, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Public, Roles, UsuarioActual, UsuarioToken } from '../../common/auth';
import { Rol } from '../../domain/enums';
import { TelemetriaService } from './telemetria.service';

export class MuestraGpsDto {
  @ApiPropertyOptional({ description: 'Identificador generado en el dispositivo (idempotencia del reenvío)' }) @IsOptional() @IsString() @Length(1, 64) muestraId?: string;
  @ApiProperty() @IsNumber() @Min(-90) @Max(90) lat: number;
  @ApiProperty() @IsNumber() @Min(-180) @Max(180) lng: number;
  @ApiProperty() @IsNumber() @Min(0) @Max(80) velocidadNudos: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() rumboGrados?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() altitudMts?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() precisionMts?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() nivelBateria?: number;
  @ApiProperty() @IsDateString() timestamp: string;
}

export class TelemetriaDto {
  @ApiProperty() @IsUUID() idViaje: string;
  @ApiProperty({ type: MuestraGpsDto }) @ValidateNested() @Type(() => MuestraGpsDto) muestra: MuestraGpsDto;
}

export class LoteTelemetriaDto {
  @ApiProperty() @IsUUID() idViaje: string;
  @ApiProperty({ type: [MuestraGpsDto] }) @ArrayMinSize(1) @ArrayMaxSize(5000) @ValidateNested({ each: true }) @Type(() => MuestraGpsDto) muestras: MuestraGpsDto[];
}

@ApiTags('Telemetría y seguimiento (CU-03, CU-05, RF32)')
@Controller('telemetria')
export class TrackingController {
  constructor(private readonly telemetria: TelemetriaService) {}

  /** Una muestra GPS en línea (alternativa HTTP al tópico MQTT fleet/{matricula}/telemetry). */
  @ApiBearerAuth()
  @Roles(Rol.CAPITAN, Rol.ADMIN)
  @Post()
  una(@Body() dto: TelemetriaDto, @UsuarioActual() u: UsuarioToken) {
    return this.telemetria.ingerir(dto.idViaje, [dto.muestra], 'HTTP', u);
  }

  /** CU-05 pasos 4-6 / CP-04: lote Store-and-Forward. Responde ACK con los muestraId recibidos para purgar el almacenamiento local. */
  @ApiBearerAuth()
  @Roles(Rol.CAPITAN, Rol.ADMIN)
  @Post('lote')
  lote(@Body() dto: LoteTelemetriaDto, @UsuarioActual() u: UsuarioToken) {
    return this.telemetria.ingerir(dto.idViaje, dto.muestras, 'LOTE', u);
  }

  /** CU-03: seguimiento satelital público (pasajero o familiar). */
  @Public()
  @Get('viajes/:id/seguimiento')
  seguimiento(@Param('id', ParseUUIDPipe) id: string) {
    return this.telemetria.seguimiento(id);
  }
}
