import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsDateString, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateNested } from 'class-validator';

export class PasajeroDto {
  @ApiProperty({ example: 'Valentina Rentería' }) @IsString() @Length(3, 120) nombre: string;
  @ApiProperty({ example: '1111222333', description: 'Cédula / tarjeta de identidad / registro civil' }) @Matches(/^[A-Za-z0-9-]{4,30}$/, { message: 'Documento inválido' }) documento: string;
  @ApiProperty({ example: 27 }) @IsInt() @Min(0) @Max(119) edad: number;
  @ApiProperty({ example: '3150000001', description: 'Teléfono de contacto de emergencia' }) @Matches(/^\+?\d{7,15}$/, { message: 'Teléfono de emergencia inválido' }) telefonoEmergencia: string;
  @ApiProperty({ example: 'A1' }) @Matches(/^[A-Z][1-4]$/, { message: 'Asiento inválido' }) asiento: string;
  @ApiPropertyOptional({ enum: ['TURISTA', 'COMUNITARIO'] }) @IsOptional() @IsIn(['TURISTA', 'COMUNITARIO']) tipoTarifa?: string;
}

export class CrearReservaDto {
  @ApiProperty() @IsUUID() viajeId: string;
  @ApiProperty({ type: [PasajeroDto] }) @ArrayMinSize(1) @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => PasajeroDto) pasajeros: PasajeroDto[];
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(3, 30) codigoPromo?: string;
}

class PasajeroCotizacionDto {
  @ApiProperty() @IsInt() @Min(0) @Max(119) edad: number;
  @ApiPropertyOptional({ enum: ['TURISTA', 'COMUNITARIO'] }) @IsOptional() @IsIn(['TURISTA', 'COMUNITARIO']) tipoTarifa?: string;
}

export class CotizarDto {
  @ApiProperty() @IsUUID() viajeId: string;
  @ApiProperty({ type: [PasajeroCotizacionDto] }) @ArrayMinSize(1) @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => PasajeroCotizacionDto) pasajeros: PasajeroCotizacionDto[];
  @ApiPropertyOptional() @IsOptional() @IsString() codigoPromo?: string;
}

export const METODOS_APP = ['NEQUI', 'DAVIPLATA', 'PSE', 'TARJETA', 'EFECTY', 'TAQUILLA'] as const;

export class PagarDto {
  @ApiProperty({ enum: METODOS_APP }) @IsIn(METODOS_APP as unknown as string[]) metodo: string;
  @ApiPropertyOptional({ description: 'Celular Nequi / Daviplata' }) @IsOptional() @Matches(/^\d{10}$/) telefono?: string;
  @ApiPropertyOptional({ description: 'Banco PSE' }) @IsOptional() @IsString() banco?: string;
  @ApiPropertyOptional({ description: 'Token de tarjeta emitido por la pasarela (nunca el número de tarjeta, RNF07)' }) @IsOptional() @IsString() tokenPago?: string;
  @ApiPropertyOptional({ enum: ['APROBADO', 'RECHAZADO'], description: 'Sólo sandbox: fuerza el resultado de la pasarela' }) @IsOptional() @IsIn(['APROBADO', 'RECHAZADO']) simularResultado?: 'APROBADO' | 'RECHAZADO';
}

export class VentaTaquillaDto extends CrearReservaDto {
  @ApiProperty({ description: 'Teléfono para enviar el tiquete por SMS/WhatsApp' }) @Matches(/^\+?\d{7,15}$/) telefonoContacto: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() correoContacto?: string;
}

export class ConfirmarPagoDto {
  @ApiProperty({ description: 'Código de reserva (RS-XXXXXX) o referencia Efecty' }) @IsString() @Length(4, 40) codigo: string;
}

export class ValidarQrDto {
  @ApiProperty() @IsString() @Length(10, 2000) token: string;
  @ApiProperty() @IsUUID() viajeId: string;
}

class ValidacionOfflineDto {
  @ApiProperty() @IsString() token: string;
  @ApiProperty() @IsDateString() escaneadoAt: string;
}

export class SincronizarAbordajeDto {
  @ApiProperty() @IsUUID() viajeId: string;
  @ApiProperty({ type: [ValidacionOfflineDto] }) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => ValidacionOfflineDto) validaciones: ValidacionOfflineDto[];
}

export class CancelarDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(0, 200) motivo?: string;
}
