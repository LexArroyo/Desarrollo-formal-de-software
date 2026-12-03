import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';

const PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d).{8,64}$/;
const PASSWORD_MSG = 'La contraseña debe tener al menos 8 caracteres, con letras y números';

export class RegistroDto {
  @ApiProperty({ example: 'Valentina Rentería' }) @IsString() @Length(3, 120) nombreCompleto: string;
  @ApiProperty({ example: 'valentina@correo.co' }) @IsEmail({}, { message: 'Correo electrónico inválido' }) correo: string;
  @ApiProperty({ example: '3151234567' }) @Matches(/^\+?\d{7,15}$/, { message: 'Número de teléfono inválido' }) telefono: string;
  @ApiProperty({ example: 'Clave2026' }) @Matches(PASSWORD_REGEX, { message: PASSWORD_MSG }) password: string;
  @ApiPropertyOptional({ enum: ['TURISTA', 'COMUNITARIO'] }) @IsOptional() @IsIn(['TURISTA', 'COMUNITARIO']) tipoUsuario?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) comunidadResidencia?: string;
}

export class LoginDto {
  @ApiProperty({ description: 'Correo electrónico o número de teléfono', example: 'pasajero@rutasegura.co' }) @IsString() @MinLength(5) identificador: string;
  @ApiProperty({ example: 'RutaSegura2026*' }) @IsString() @MinLength(1) password: string;
}

export class RecuperarDto {
  @ApiProperty({ description: 'Correo o teléfono registrado' }) @IsString() @MinLength(5) identificador: string;
}

export class RestablecerDto {
  @ApiProperty() @IsString() @MinLength(5) identificador: string;
  @ApiProperty({ example: '123456' }) @Matches(/^\d{6}$/, { message: 'El código tiene 6 dígitos' }) codigo: string;
  @ApiProperty() @Matches(PASSWORD_REGEX, { message: PASSWORD_MSG }) nuevaPassword: string;
}

export class CambiarPasswordDto {
  @ApiProperty() @IsString() actual: string;
  @ApiProperty() @Matches(PASSWORD_REGEX, { message: PASSWORD_MSG }) nueva: string;
}

export class PerfilDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(3, 120) nombreCompleto?: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() correo?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\+?\d{7,15}$/) telefono?: string;
  @ApiPropertyOptional({ enum: ['CC', 'TI', 'CE', 'PAS', 'RC'] }) @IsOptional() @IsIn(['CC', 'TI', 'CE', 'PAS', 'RC']) tipoDocumento?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^[A-Za-z0-9-]{4,30}$/) numDocumento?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) comunidadResidencia?: string;
  @ApiPropertyOptional({ enum: ['TURISTA', 'COMUNITARIO'] }) @IsOptional() @IsIn(['TURISTA', 'COMUNITARIO']) tipoUsuario?: string;
}

export class DocumentoDto {
  @ApiProperty({ enum: ['CC', 'TI', 'CE', 'PAS', 'RC'] }) @IsIn(['CC', 'TI', 'CE', 'PAS', 'RC']) tipoDocumento: string;
  @ApiProperty() @Matches(/^[A-Za-z0-9-]{4,30}$/, { message: 'Número de documento inválido' }) numDocumento: string;
}
