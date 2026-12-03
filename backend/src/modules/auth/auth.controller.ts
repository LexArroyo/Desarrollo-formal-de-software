import { BadRequestException, Body, Controller, Get, Patch, Post, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { ipDe, Public, UsuarioActual, UsuarioToken } from '../../common/auth';
import { AuthService } from './auth.service';
import { CambiarPasswordDto, DocumentoDto, LoginDto, PerfilDto, RecuperarDto, RegistroDto, RestablecerDto } from './auth.dto';

export const DIRECTORIO_DOCUMENTOS = join(process.cwd(), 'uploads', 'documentos');

@ApiTags('Autenticación y cuenta (RF01–RF06)')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('registro')
  registrar(@Body() dto: RegistroDto) {
    return this.auth.registrar(dto);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.auth.login(dto, ipDe(req));
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('recuperar')
  recuperar(@Body() dto: RecuperarDto) {
    return this.auth.solicitarRecuperacion(dto.identificador);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('restablecer')
  restablecer(@Body() dto: RestablecerDto) {
    return this.auth.restablecer(dto);
  }

  @ApiBearerAuth()
  @Post('cambiar-password')
  cambiarPassword(@UsuarioActual() u: UsuarioToken, @Body() dto: CambiarPasswordDto) {
    return this.auth.cambiarPassword(u.sub, dto);
  }

  @ApiBearerAuth()
  @Get('perfil')
  perfil(@UsuarioActual() u: UsuarioToken) {
    return this.auth.perfil(u.sub);
  }

  @ApiBearerAuth()
  @Patch('perfil')
  actualizarPerfil(@UsuarioActual() u: UsuarioToken, @Body() dto: PerfilDto) {
    return this.auth.actualizarPerfil(u.sub, dto);
  }

  @ApiBearerAuth()
  @ApiConsumes('multipart/form-data')
  @Post('perfil/documento')
  @UseInterceptors(
    FileInterceptor('archivo', {
      storage: diskStorage({
        destination: DIRECTORIO_DOCUMENTOS,
        filename: (req, file, cb) => cb(null, `${(req as Request & { usuario?: UsuarioToken }).usuario?.sub}-${Date.now()}${extname(file.originalname).toLowerCase()}`),
      }),
      limits: { fileSize: 5 * 1024 * 1024 },
      fileFilter: (_req, file, cb) => cb(null, /^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.mimetype)),
    }),
  )
  cargarDocumento(@UsuarioActual() u: UsuarioToken, @Body() dto: DocumentoDto, @UploadedFile() archivo?: Express.Multer.File) {
    if (!archivo) throw new BadRequestException('Adjunte una imagen (JPG/PNG/WEBP) o PDF del documento, máximo 5 MB');
    return this.auth.cargarDocumento(u.sub, dto, archivo.filename);
  }
}
