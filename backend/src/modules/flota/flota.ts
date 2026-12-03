import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsEmail, IsIn, IsInt, IsNumber, IsOptional, IsString, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { Public, Roles, UsuarioActual, UsuarioToken } from '../../common/auth';
import { Rol } from '../../domain/enums';
import { Embarcacion, Empresa, Usuario } from '../../infrastructure/database/entities';
import { AuthService } from '../auth/auth.service';
import { RegistroDto } from '../auth/auth.dto';

// ---------- DTOs ----------
class DatosEmpresaDto {
  @ApiProperty({ example: '901555666-7' }) @Matches(/^\d{6,12}-?\d?$/, { message: 'NIT inválido' }) nit: string;
  @ApiProperty() @IsString() @Length(3, 150) razonSocial: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(3, 40) habilitacionMintransporte?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\+?\d{7,15}$/) telefono?: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() correo?: string;
}

export class RegistroEmpresaDto {
  @ApiProperty({ type: DatosEmpresaDto }) @ValidateNested() @Type(() => DatosEmpresaDto) empresa: DatosEmpresaDto;
  @ApiProperty({ type: RegistroDto, description: 'Representante / despachador que administrará la cuenta' }) @ValidateNested() @Type(() => RegistroDto) representante: RegistroDto;
}

export class ActualizarEmpresaDto {
  @ApiPropertyOptional() @IsOptional() @Matches(/^\+?\d{7,15}$/) telefono?: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() correo?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^#[0-9a-fA-F]{6}$/) color?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(3, 40) habilitacionMintransporte?: string;
}

export class EmbarcacionDto {
  @ApiProperty({ example: 'MC-01-0550' }) @Matches(/^[A-Z]{2}-\d{2}-\d{3,5}$/, { message: 'Matrícula DIMAR con formato XX-00-0000' }) matriculaDimar: string;
  @ApiProperty() @IsString() @Length(2, 100) nombreLancha: string;
  @ApiProperty({ enum: ['LANCHA', 'MOTONAVE', 'PANGA'] }) @IsIn(['LANCHA', 'MOTONAVE', 'PANGA']) tipo: string;
  @ApiProperty() @IsInt() @Min(1) @Max(150) capacidadPasajeros: number;
  @ApiProperty() @IsInt() @Min(5) @Max(3000) potenciaMotoresHp: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(4) numeroMotores?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(3) @Max(45) velocidadCruceroNudos?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(3) @Max(60) esloraMetros?: number;
  @ApiProperty() @IsInt() @Min(1) chalecosCertificados: number;
  @ApiProperty({ example: '2027-06-30' }) @IsDateString() fechaVenceInspeccion: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() polizaVigenteHasta?: string;
}

export class ActualizarEmbarcacionDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 100) nombreLancha?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['LANCHA', 'MOTONAVE', 'PANGA']) tipo?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(150) capacidadPasajeros?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(5) potenciaMotoresHp?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(4) numeroMotores?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(3) @Max(45) velocidadCruceroNudos?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) chalecosCertificados?: number;
  @ApiPropertyOptional() @IsOptional() @IsDateString() fechaVenceInspeccion?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() polizaVigenteHasta?: string;
  @ApiPropertyOptional({ enum: ['OPERATIVA', 'MANTENIMIENTO', 'SUSPENDIDA'] }) @IsOptional() @IsIn(['OPERATIVA', 'MANTENIMIENTO', 'SUSPENDIDA']) estado?: string;
}

export class CapitanDto extends RegistroDto {
  @ApiProperty({ example: 'DIMAR-PAT-1234' }) @IsString() @Length(4, 40) licenciaDimar: string;
  @ApiProperty() @IsInt() @Min(0) @Max(70) aniosExperiencia: number;
  @ApiProperty({ example: '2027-12-31' }) @IsDateString() vigenciaCertificado: string;
}

export class ActualizarCapitanDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() activo?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(4, 40) licenciaDimar?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(70) aniosExperiencia?: number;
  @ApiPropertyOptional() @IsOptional() @IsDateString() vigenciaCertificado?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\+?\d{7,15}$/) telefono?: string;
}

// ---------- Servicio ----------
@Injectable()
export class FlotaService {
  constructor(
    @InjectRepository(Empresa) private readonly empresas: Repository<Empresa>,
    @InjectRepository(Embarcacion) private readonly lanchas: Repository<Embarcacion>,
    @InjectRepository(Usuario) private readonly usuarios: Repository<Usuario>,
    private readonly auth: AuthService,
  ) {}

  private empresaDe(u: UsuarioToken): string {
    if (!u.empresaId) throw new ForbiddenException('Su usuario no está asociado a una empresa transportadora');
    return u.empresaId;
  }

  /** RF36: registro público de empresa transportadora (queda PENDIENTE de aprobación, RF47). */
  async registrarEmpresa(dto: RegistroEmpresaDto) {
    if (await this.empresas.findOne({ where: { nit: dto.empresa.nit } })) throw new ConflictException('Ya existe una empresa con ese NIT');
    const colores = ['#0f766e', '#d97706', '#2563eb', '#7c3aed', '#db2777', '#059669', '#dc2626', '#0891b2'];
    const empresa = await this.empresas.save(
      this.empresas.create({ ...dto.empresa, habilitacionMintransporte: dto.empresa.habilitacionMintransporte ?? null, telefono: dto.empresa.telefono ?? null, correo: dto.empresa.correo ?? null, estado: 'PENDIENTE', color: colores[Math.floor(Math.random() * colores.length)] }),
    );
    try {
      const r = await this.auth.registrar(dto.representante, Rol.OPERADOR, { empresaId: empresa.idEmpresa });
      return { ...r, empresa };
    } catch (e) {
      await this.empresas.delete(empresa.idEmpresa);
      throw e;
    }
  }

  async miEmpresa(u: UsuarioToken) {
    const e = await this.empresas.findOne({ where: { idEmpresa: this.empresaDe(u) } });
    if (!e) throw new NotFoundException('Empresa no encontrada');
    return e;
  }

  async actualizarEmpresa(u: UsuarioToken, dto: ActualizarEmpresaDto) {
    await this.empresas.update(this.empresaDe(u), dto);
    return this.miEmpresa(u);
  }

  async listarEmbarcaciones(u: UsuarioToken) {
    const where = u.rol === Rol.OPERADOR ? { operadorId: this.empresaDe(u) } : {};
    return this.lanchas.find({ where, relations: { operador: true }, order: { nombreLancha: 'ASC' } });
  }

  async crearEmbarcacion(u: UsuarioToken, dto: EmbarcacionDto) {
    if (await this.lanchas.findOne({ where: { matriculaDimar: dto.matriculaDimar } })) throw new ConflictException('La matrícula ya está registrada');
    if (dto.chalecosCertificados < dto.capacidadPasajeros) throw new BadRequestException('Los chalecos certificados deben cubrir la capacidad de pasajeros');
    return this.lanchas.save(
      this.lanchas.create({
        ...dto,
        operadorId: this.empresaDe(u),
        numeroMotores: dto.numeroMotores ?? 1,
        velocidadCruceroNudos: dto.velocidadCruceroNudos ?? 18,
        esloraMetros: dto.esloraMetros ?? null,
        polizaVigenteHasta: dto.polizaVigenteHasta ?? null,
        estado: 'OPERATIVA',
      }),
    );
  }

  async actualizarEmbarcacion(u: UsuarioToken, matricula: string, dto: ActualizarEmbarcacionDto) {
    const l = await this.lanchas.findOne({ where: { matriculaDimar: matricula } });
    if (!l) throw new NotFoundException('Embarcación no encontrada');
    if (u.rol === Rol.OPERADOR && l.operadorId !== u.empresaId) throw new ForbiddenException('La embarcación pertenece a otra empresa');
    const capacidad = dto.capacidadPasajeros ?? l.capacidadPasajeros;
    const chalecos = dto.chalecosCertificados ?? l.chalecosCertificados;
    if (chalecos < capacidad) throw new BadRequestException('Los chalecos certificados deben cubrir la capacidad de pasajeros');
    await this.lanchas.update(matricula, dto);
    return this.lanchas.findOne({ where: { matriculaDimar: matricula } });
  }

  async listarCapitanes(u: UsuarioToken) {
    const where = u.rol === Rol.OPERADOR ? { rol: Rol.CAPITAN, empresaId: this.empresaDe(u) } : { rol: Rol.CAPITAN };
    return this.usuarios.find({ where, relations: { empresa: true }, order: { nombreCompleto: 'ASC' } });
  }

  /** RF38: la empresa registra y administra sus conductores (capitanes / patrones). */
  async crearCapitan(u: UsuarioToken, dto: CapitanDto) {
    const empresaId = this.empresaDe(u);
    const { licenciaDimar, aniosExperiencia, vigenciaCertificado, ...registro } = dto;
    const r = await this.auth.registrar(registro, Rol.CAPITAN, { empresaId, licenciaDimar, aniosExperiencia, vigenciaCertificado });
    return r.usuario;
  }

  async actualizarCapitan(u: UsuarioToken, id: string, dto: ActualizarCapitanDto) {
    const c = await this.usuarios.findOne({ where: { idUsuario: id, rol: Rol.CAPITAN } });
    if (!c) throw new NotFoundException('Capitán no encontrado');
    if (u.rol === Rol.OPERADOR && c.empresaId !== u.empresaId) throw new ForbiddenException('El capitán pertenece a otra empresa');
    await this.usuarios.update(id, { ...dto, ...(dto.telefono ? { telefono: AuthService.normalizarTelefono(dto.telefono) } : {}) });
    return this.usuarios.findOne({ where: { idUsuario: id } });
  }

  async restablecerClaveCapitan(u: UsuarioToken, id: string, nueva: string) {
    const c = await this.usuarios.findOne({ where: { idUsuario: id, rol: Rol.CAPITAN } });
    if (!c || (u.rol === Rol.OPERADOR && c.empresaId !== u.empresaId)) throw new NotFoundException('Capitán no encontrado');
    await this.usuarios.update(id, { passwordHash: await bcrypt.hash(nueva, 10) });
    return { mensaje: 'Contraseña del capitán actualizada' };
  }
}

// ---------- Controladores ----------
@ApiTags('Empresas transportadoras (RF36)')
@Controller('empresas')
export class EmpresasController {
  constructor(private readonly flota: FlotaService) {}

  @Public()
  @Post('registro')
  registrar(@Body() dto: RegistroEmpresaDto) {
    return this.flota.registrarEmpresa(dto);
  }

  @ApiBearerAuth()
  @Roles(Rol.OPERADOR)
  @Get('mia')
  mia(@UsuarioActual() u: UsuarioToken) {
    return this.flota.miEmpresa(u);
  }

  @ApiBearerAuth()
  @Roles(Rol.OPERADOR)
  @Patch('mia')
  actualizar(@UsuarioActual() u: UsuarioToken, @Body() dto: ActualizarEmpresaDto) {
    return this.flota.actualizarEmpresa(u, dto);
  }
}

class ClaveDto {
  @ApiProperty() @Matches(/^(?=.*[A-Za-z])(?=.*\d).{8,64}$/, { message: 'Mínimo 8 caracteres con letras y números' }) password: string;
}

@ApiTags('Flota: embarcaciones y capitanes (RF37, RF38)')
@ApiBearerAuth()
@Controller('flota')
export class FlotaController {
  constructor(private readonly flota: FlotaService) {}

  @Roles(Rol.OPERADOR, Rol.ADMIN, Rol.AUTORIDAD)
  @Get('embarcaciones')
  embarcaciones(@UsuarioActual() u: UsuarioToken) {
    return this.flota.listarEmbarcaciones(u);
  }

  @Roles(Rol.OPERADOR)
  @Post('embarcaciones')
  crearEmbarcacion(@UsuarioActual() u: UsuarioToken, @Body() dto: EmbarcacionDto) {
    return this.flota.crearEmbarcacion(u, dto);
  }

  @Roles(Rol.OPERADOR, Rol.ADMIN)
  @Patch('embarcaciones/:matricula')
  actualizarEmbarcacion(@UsuarioActual() u: UsuarioToken, @Param('matricula') m: string, @Body() dto: ActualizarEmbarcacionDto) {
    return this.flota.actualizarEmbarcacion(u, m, dto);
  }

  @Roles(Rol.OPERADOR, Rol.ADMIN, Rol.AUTORIDAD)
  @Get('capitanes')
  capitanes(@UsuarioActual() u: UsuarioToken) {
    return this.flota.listarCapitanes(u);
  }

  @Roles(Rol.OPERADOR)
  @Post('capitanes')
  crearCapitan(@UsuarioActual() u: UsuarioToken, @Body() dto: CapitanDto) {
    return this.flota.crearCapitan(u, dto);
  }

  @Roles(Rol.OPERADOR, Rol.ADMIN)
  @Patch('capitanes/:id')
  actualizarCapitan(@UsuarioActual() u: UsuarioToken, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ActualizarCapitanDto) {
    return this.flota.actualizarCapitan(u, id, dto);
  }

  @Roles(Rol.OPERADOR, Rol.ADMIN)
  @Post('capitanes/:id/password')
  claveCapitan(@UsuarioActual() u: UsuarioToken, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ClaveDto) {
    return this.flota.restablecerClaveCapitan(u, id, dto.password);
  }
}
