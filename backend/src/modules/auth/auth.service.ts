import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { randomInt } from 'crypto';
import { Repository } from 'typeorm';
import { CONFIG } from '../../config';
import { UsuarioToken } from '../../common/auth';
import { Rol } from '../../domain/enums';
import { AuditoriaService } from '../../infrastructure/audit/auditoria.service';
import { Usuario } from '../../infrastructure/database/entities';
import { NotificacionesService } from '../../infrastructure/notifications/notificaciones.service';
import { CambiarPasswordDto, DocumentoDto, LoginDto, PerfilDto, RegistroDto, RestablecerDto } from './auth.dto';

const MAX_INTENTOS_CODIGO = 5;

/** Usuario.autenticar(): TokenJWT — contraseñas con bcrypt (RNF04). */
@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(Usuario) private readonly usuarios: Repository<Usuario>,
    private readonly jwt: JwtService,
    private readonly notificaciones: NotificacionesService,
    private readonly auditoria: AuditoriaService,
  ) {}

  static normalizarCorreo(c: string) {
    return c.trim().toLowerCase();
  }

  static normalizarTelefono(t: string) {
    const d = t.replace(/[^\d+]/g, '');
    return d.startsWith('+57') ? d.slice(3) : d;
  }

  private buscarPorIdentificador(identificador: string, conSecretos = false) {
    const id = identificador.trim();
    const qb = this.usuarios.createQueryBuilder('u').leftJoinAndSelect('u.empresa', 'empresa');
    if (conSecretos) qb.addSelect(['u.passwordHash', 'u.codigoRecuperacionHash', 'u.codigoRecuperacionExpira', 'u.intentosRecuperacion']);
    if (id.includes('@')) qb.where('u.correo = :c', { c: AuthService.normalizarCorreo(id) });
    else qb.where('u.telefono = :t', { t: AuthService.normalizarTelefono(id) });
    return qb.getOne();
  }

  firmarToken(u: Usuario): string {
    const payload: UsuarioToken = { sub: u.idUsuario, rol: u.rol as Rol, nombre: u.nombreCompleto, empresaId: u.empresaId };
    return this.jwt.sign(payload);
  }

  publico(u: Usuario) {
    // passwordHash y códigos están excluidos por select:false
    return u;
  }

  async registrar(dto: RegistroDto, rol: Rol = Rol.PASAJERO, extra: Partial<Usuario> = {}) {
    const correo = AuthService.normalizarCorreo(dto.correo);
    const telefono = AuthService.normalizarTelefono(dto.telefono);
    const existe = await this.usuarios.findOne({ where: [{ correo }, { telefono }] });
    if (existe) throw new ConflictException(existe.correo === correo ? 'El correo ya está registrado' : 'El teléfono ya está registrado');
    const u = await this.usuarios.save(
      this.usuarios.create({
        nombreCompleto: dto.nombreCompleto.trim(),
        correo,
        telefono,
        passwordHash: await bcrypt.hash(dto.password, 10),
        rol,
        activo: true,
        tipoUsuario: dto.tipoUsuario ?? 'TURISTA',
        comunidadResidencia: dto.comunidadResidencia ?? null,
        estadoVerificacion: 'SIN_DOCUMENTO',
        intentosRecuperacion: 0,
        ...extra,
      }),
    );
    const usuario = (await this.usuarios.findOne({ where: { idUsuario: u.idUsuario }, relations: { empresa: true } }))!;
    await this.notificaciones.notificarUsuario(usuario.idUsuario, { titulo: 'Bienvenido a Ruta Segura', mensaje: `Hola ${usuario.nombreCompleto}, tu cuenta fue creada correctamente.`, tipo: 'CUENTA' }, ['APP', 'EMAIL']);
    return { token: this.firmarToken(usuario), usuario: this.publico(usuario) };
  }

  async login(dto: LoginDto, ip: string) {
    const u = await this.buscarPorIdentificador(dto.identificador, true);
    if (!u || !(await bcrypt.compare(dto.password, u.passwordHash))) {
      await this.auditoria.registrar({ accion: 'LOGIN_FALLIDO', recurso: dto.identificador, resultado: 'DENEGADO', ip });
      throw new UnauthorizedException('Credenciales incorrectas');
    }
    if (!u.activo) throw new ForbiddenException('La cuenta está bloqueada. Contacte al administrador.');
    if (u.rol === Rol.OPERADOR && u.empresa && u.empresa.estado === 'SUSPENDIDA') throw new ForbiddenException('La empresa transportadora está suspendida.');
    await this.usuarios.update(u.idUsuario, { ultimoAcceso: new Date() });
    await this.auditoria.registrar({ usuarioId: u.idUsuario, rol: u.rol, accion: 'LOGIN', ip });
    const usuario = (await this.usuarios.findOne({ where: { idUsuario: u.idUsuario }, relations: { empresa: true } }))!;
    return { token: this.firmarToken(usuario), usuario: this.publico(usuario) };
  }

  /** RF04: código de verificación de 6 dígitos válido 15 minutos, enviado por correo y SMS. */
  async solicitarRecuperacion(identificador: string) {
    const u = await this.buscarPorIdentificador(identificador);
    const respuesta: { mensaje: string; devCodigo?: string } = { mensaje: 'Si la cuenta existe, enviamos un código de verificación al correo y teléfono registrados.' };
    if (!u) return respuesta;
    const codigo = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.usuarios.update(u.idUsuario, {
      codigoRecuperacionHash: await bcrypt.hash(codigo, 8),
      codigoRecuperacionExpira: new Date(Date.now() + 15 * 60_000),
      intentosRecuperacion: 0,
    });
    await this.notificaciones.notificarUsuario(u.idUsuario, { titulo: 'Código de recuperación', mensaje: `Tu código para restablecer la contraseña es ${codigo}. Vence en 15 minutos.`, tipo: 'SEGURIDAD' }, ['EMAIL', 'SMS']);
    if (CONFIG.devExponerCodigos) respuesta.devCodigo = codigo;
    return respuesta;
  }

  async restablecer(dto: RestablecerDto) {
    const u = await this.buscarPorIdentificador(dto.identificador, true);
    if (!u || !u.codigoRecuperacionHash || !u.codigoRecuperacionExpira) throw new BadRequestException('Código inválido o expirado');
    if (u.intentosRecuperacion >= MAX_INTENTOS_CODIGO) throw new ForbiddenException('Demasiados intentos. Solicite un nuevo código.');
    if (u.codigoRecuperacionExpira < new Date() || !(await bcrypt.compare(dto.codigo, u.codigoRecuperacionHash))) {
      await this.usuarios.update(u.idUsuario, { intentosRecuperacion: u.intentosRecuperacion + 1 });
      throw new BadRequestException('Código inválido o expirado');
    }
    await this.usuarios.update(u.idUsuario, { passwordHash: await bcrypt.hash(dto.nuevaPassword, 10), codigoRecuperacionHash: null, codigoRecuperacionExpira: null, intentosRecuperacion: 0 });
    await this.auditoria.registrar({ usuarioId: u.idUsuario, rol: u.rol, accion: 'PASSWORD_RESTABLECIDA' });
    return { mensaje: 'Contraseña actualizada. Ya puede iniciar sesión.' };
  }

  async cambiarPassword(idUsuario: string, dto: CambiarPasswordDto) {
    const u = await this.usuarios.createQueryBuilder('u').addSelect('u.passwordHash').where('u.idUsuario = :id', { id: idUsuario }).getOne();
    if (!u || !(await bcrypt.compare(dto.actual, u.passwordHash))) throw new BadRequestException('La contraseña actual no es correcta');
    await this.usuarios.update(idUsuario, { passwordHash: await bcrypt.hash(dto.nueva, 10) });
    await this.auditoria.registrar({ usuarioId: idUsuario, rol: u.rol, accion: 'PASSWORD_CAMBIADA' });
    return { mensaje: 'Contraseña actualizada' };
  }

  async perfil(idUsuario: string) {
    const u = await this.usuarios.findOne({ where: { idUsuario }, relations: { empresa: true } });
    if (!u) throw new NotFoundException('Usuario no encontrado');
    return u;
  }

  async actualizarPerfil(idUsuario: string, dto: PerfilDto) {
    const cambios: Partial<Usuario> = { ...dto };
    if (dto.correo) {
      cambios.correo = AuthService.normalizarCorreo(dto.correo);
      const otro = await this.usuarios.findOne({ where: { correo: cambios.correo } });
      if (otro && otro.idUsuario !== idUsuario) throw new ConflictException('El correo ya está registrado');
    }
    if (dto.telefono) {
      cambios.telefono = AuthService.normalizarTelefono(dto.telefono);
      const otro = await this.usuarios.findOne({ where: { telefono: cambios.telefono } });
      if (otro && otro.idUsuario !== idUsuario) throw new ConflictException('El teléfono ya está registrado');
    }
    const actual = await this.perfil(idUsuario);
    // cambiar el número de documento o pasar a comunitario exige nueva verificación
    if ((dto.numDocumento && dto.numDocumento !== actual.numDocumento) || (dto.tipoUsuario === 'COMUNITARIO' && actual.tipoUsuario !== 'COMUNITARIO')) {
      cambios.estadoVerificacion = actual.documentoArchivo ? 'PENDIENTE' : 'SIN_DOCUMENTO';
    }
    await this.usuarios.update(idUsuario, cambios);
    return this.perfil(idUsuario);
  }

  /** RF06: carga del documento de identidad para verificación por el administrador. */
  async cargarDocumento(idUsuario: string, dto: DocumentoDto, archivo: string) {
    await this.usuarios.update(idUsuario, { tipoDocumento: dto.tipoDocumento, numDocumento: dto.numDocumento, documentoArchivo: archivo, estadoVerificacion: 'PENDIENTE' });
    return this.perfil(idUsuario);
  }
}
