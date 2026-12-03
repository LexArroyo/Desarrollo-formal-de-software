import { EstadoViaje } from './enums';
import { puedeTransicionar, validarTransicion } from './estado-viaje';
import { distanciaMillas, proyectarSobreRuta, dentroDePoligono, GEOCERCA_BAHIA_INTERNA, puntoDestino } from './geo';
import { QrSigner } from '../infrastructure/security/qr-signer';

describe('Máquina de estados del viaje (Figura 8.3)', () => {
  it('permite el flujo nominal PROGRAMADO → ABORDANDO → EN_NAVEGACION → ARRIBADO → FINALIZADO', () => {
    expect(puedeTransicionar(EstadoViaje.PROGRAMADO, EstadoViaje.ABORDANDO)).toBe(true);
    expect(puedeTransicionar(EstadoViaje.ABORDANDO, EstadoViaje.EN_NAVEGACION)).toBe(true);
    expect(puedeTransicionar(EstadoViaje.EN_NAVEGACION, EstadoViaje.ARRIBADO)).toBe(true);
    expect(puedeTransicionar(EstadoViaje.ARRIBADO, EstadoViaje.FINALIZADO)).toBe(true);
  });

  it('permite emergencia sólo en navegación y no permite cancelar un viaje zarpado', () => {
    expect(puedeTransicionar(EstadoViaje.EN_NAVEGACION, EstadoViaje.EN_EMERGENCIA)).toBe(true);
    expect(puedeTransicionar(EstadoViaje.PROGRAMADO, EstadoViaje.EN_EMERGENCIA)).toBe(false);
    expect(() => validarTransicion(EstadoViaje.EN_NAVEGACION, EstadoViaje.CANCELADO)).toThrow();
    expect(() => validarTransicion(EstadoViaje.PROGRAMADO, EstadoViaje.EN_NAVEGACION)).toThrow();
  });
});

describe('Geometría náutica', () => {
  it('calcula distancias en millas náuticas', () => {
    const a = { lat: 3.88, lng: -77.08 };
    expect(distanciaMillas(a, puntoDestino(a, 45, 10))).toBeCloseTo(10, 2);
  });

  it('proyecta la posición sobre la ruta y mide el desvío', () => {
    const ruta = [{ lat: 3.88, lng: -77.08 }, { lat: 3.88, lng: -77.28 }];
    const p = proyectarSobreRuta({ lat: 3.89, lng: -77.18 }, ruta);
    expect(p.desvioMillas).toBeCloseTo(0.6, 1);
    expect(p.recorridoMillas).toBeGreaterThan(5.5);
  });

  it('reconoce la geocerca de la bahía interna', () => {
    expect(dentroDePoligono({ lat: 3.885, lng: -77.05 }, GEOCERCA_BAHIA_INTERNA)).toBe(true);
    expect(dentroDePoligono({ lat: 3.93, lng: -77.36 }, GEOCERCA_BAHIA_INTERNA)).toBe(false);
  });
});

describe('Firma QR HMAC-SHA256 (CP-07)', () => {
  const signer = QrSigner.desdeConfig('clave-de-prueba', 'k1');
  const datos = { tid: 't-1', vid: 'v-1', mat: 'CP-01-0001', asi: 'A1' };

  it('valida un tiquete legítimo', () => {
    const token = signer.firmar(datos);
    const r = signer.verificar(token);
    expect(r.valido).toBe(true);
    expect(r.payload!.tid).toBe('t-1');
  });

  it('rechaza un QR con datos alterados o firma no coincidente', () => {
    const token = signer.firmar(datos);
    const [p, cuerpo, firma] = token.split('.');
    const alterado = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(cuerpo, 'base64url').toString()), asi: 'B4' })).toString('base64url');
    expect(signer.verificar(`${p}.${alterado}.${firma}`).motivo).toBe('FIRMA');
    expect(signer.verificar(`${p}.${cuerpo}.${firma.slice(0, -2)}xx`).valido).toBe(false);
    expect(signer.verificar('texto-cualquiera').motivo).toBe('FORMATO');
  });

  it('un QR de otro servidor (otra clave) no es válido y los dinámicos caducan', () => {
    const otro = QrSigner.desdeConfig('otra-clave', 'k1');
    expect(signer.verificar(otro.firmar(datos)).valido).toBe(false);
    const dinamico = signer.firmar({ ...datos, exp: Math.floor(Date.now() / 1000) - 1 });
    expect(signer.verificar(dinamico).motivo).toBe('EXPIRADO');
  });

  it('acepta tokens firmados con una clave anterior durante la rotación', () => {
    const viejo = QrSigner.desdeConfig('clave-vieja', 'k0');
    const rotado = QrSigner.desdeConfig('clave-nueva', 'k1', 'k0:clave-vieja');
    expect(rotado.verificar(viejo.firmar(datos)).valido).toBe(true);
  });
});
