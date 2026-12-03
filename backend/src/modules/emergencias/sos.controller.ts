import { Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Roles, UsuarioActual, UsuarioToken } from '../../common/auth';
import { Rol, TipoEmergencia } from '../../domain/enums';
import { SosService } from './sos.service';

export class SosDto {
  @ApiProperty() @IsUUID() idViaje: string;
  @ApiProperty({ enum: Object.values(TipoEmergencia) }) @IsIn(Object.values(TipoEmergencia)) tipoAlerta: string;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(-90) @Max(90) lat?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(-180) @Max(180) lng?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(80) velocidadNudos?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() rumboGrados?: number;
  @ApiPropertyOptional({ description: 'SOS Silencioso: no emite sonido en cabina ni avisa a pasajeros (asalto / piratería)' }) @IsOptional() @IsBoolean() silencioso?: boolean;
  @ApiPropertyOptional({ description: 'Se transmitió también por baliza satelital (Garmin / Iridium)' }) @IsOptional() @IsBoolean() satelital?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(0, 500) descripcion?: string;
}

@ApiTags('Emergencias SOS (CU-06)')
@ApiBearerAuth()
@Controller('sos')
export class SosController {
  constructor(private readonly sos: SosService) {}

  @Roles(Rol.CAPITAN, Rol.ADMIN)
  @Post()
  disparar(@Body() dto: SosDto, @UsuarioActual() u: UsuarioToken) {
    return this.sos.disparar(dto, u);
  }
}
