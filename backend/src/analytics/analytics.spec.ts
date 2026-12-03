import { calcularIndiceSeguridad, factorClima, factorHistorial } from './safety-index';
import { calcularEta, velocidadSobreFondo } from './eta-predictor';
import { alturaMarea, estadoMarea } from './tide-model';
import { puntoDestino } from '../domain/geo';

describe('SafetyIndex Engine (Algoritmo 10.1)', () => {
  it('aplica la fórmula ponderada con los pesos regulados', () => {
    const r = calcularIndiceSeguridad({ vientoNudos: 8, alturaOlaMts: 1.1, faseMarea: 'PLEAMAR', numIncidentes: 0, lanchaAlDia: true });
    // F_clima = 100 - 20 - 16.5 = 63.5 -> 0.35*63.5 = 22.2 ; marea 25 ; hist 20 ; lancha 20
    expect(r.score).toBe(87);
    expect(r.clasificacion).toBe('RECOMENDADO');
    expect(r.semaforo).toBe('VERDE');
  });

  it('limita F_clima entre 0 y 100 y penaliza historial de incidentes', () => {
    expect(factorClima(38, 3.2)).toBe(0);
    expect(factorClima(0, 0)).toBe(100);
    expect(factorHistorial(2)).toBe(60);
    expect(factorHistorial(9)).toBe(0);
  });

  it('CP-05: alerta meteorológica súbita (38 nudos, ola 3.2 m) lleva el índice a rojo / no recomendado', () => {
    const antes = calcularIndiceSeguridad({ vientoNudos: 8, alturaOlaMts: 1.1, faseMarea: 'MEDIA_MAREA', numIncidentes: 1, lanchaAlDia: true, marAbierto: true });
    const despues = calcularIndiceSeguridad({ vientoNudos: 38, alturaOlaMts: 3.2, faseMarea: 'BAJAMAR', numIncidentes: 1, lanchaAlDia: true, marAbierto: true });
    expect(antes.semaforo).toBe('VERDE');
    expect(despues.score).toBeLessThan(55);
    expect(despues.semaforo).toBe('ROJO');
    expect(despues.restringido).toBe(true); // FA-2: > 25 nudos en bocana abierta
    expect(despues.esRecomendado).toBe(false);
    expect(despues.cambioFechaSinPenalidad).toBe(true);
  });

  it('una lancha con inspección vencida no puede ser "recomendada" con mal clima', () => {
    const r = calcularIndiceSeguridad({ vientoNudos: 15, alturaOlaMts: 1.5, faseMarea: 'BAJAMAR', numIncidentes: 0, lanchaAlDia: false });
    expect(r.factores.find((f) => f.clave === 'lancha')!.valor).toBe(0);
    expect(r.clasificacion).toBe('NO_RECOMENDADO');
  });

  it('puerto cerrado siempre restringe', () => {
    const r = calcularIndiceSeguridad({ vientoNudos: 2, alturaOlaMts: 0.2, faseMarea: 'PLEAMAR', numIncidentes: 0, lanchaAlDia: true, puertoCerrado: true });
    expect(r.clasificacion).toBe('RESTRINGIDO');
  });
});

describe('Maritime ETA Predictor (Algoritmo 10.2)', () => {
  it('V_SOG suma corriente a favor y resta corriente en contra', () => {
    expect(velocidadSobreFondo(18, { velocidadNudos: 3, direccionGrados: 90 }, 90)).toBeCloseTo(21);
    expect(velocidadSobreFondo(18, { velocidadNudos: 3, direccionGrados: 270 }, 90)).toBeCloseTo(15);
    expect(velocidadSobreFondo(18, { velocidadNudos: 3, direccionGrados: 0 }, 90)).toBeCloseTo(18);
  });

  it('CP-08: 18 nudos con corriente contraria de 3 nudos suma 12 minutos en 18 millas', () => {
    const origen = { lat: 3.88, lng: -77.08 };
    const destino = puntoDestino(origen, 90, 18); // 18 mn rumbo este
    const plano = calcularEta({ puntos: [origen, destino], velocidadMotorNudos: 18, corriente: { velocidadNudos: 0, direccionGrados: 0 }, maniobraMin: 0 });
    const contra = calcularEta({ puntos: [origen, destino], velocidadMotorNudos: 18, corriente: { velocidadNudos: 3, direccionGrados: 270 }, maniobraMin: 0 });
    expect(plano.minutosNavegacion).toBeCloseTo(60, 0);
    expect(contra.minutosNavegacion).toBeCloseTo(72, 0);
    expect(Math.round(contra.minutosNavegacion - plano.minutosNavegacion)).toBe(12);
    expect(contra.tramos).toBe(36); // tramos de 0.5 mn
  });

  it('agrega el tiempo de maniobra de atraque', () => {
    const o = { lat: 3.88, lng: -77.08 };
    const r = calcularEta({ puntos: [o, puntoDestino(o, 0, 9)], velocidadMotorNudos: 18, corriente: { velocidadNudos: 0, direccionGrados: 0 }, ahora: new Date(0) });
    expect(r.minutosTotales).toBeCloseTo(35, 0);
    expect(r.eta.getTime()).toBeCloseTo(35 * 60_000, -4);
  });
});

describe('Modelo de mareas semidiurnas', () => {
  it('mantiene la altura dentro del rango de 4.5 m de Buenaventura', () => {
    let min = Infinity;
    let max = -Infinity;
    const inicio = Date.parse('2026-12-01T00:00:00Z');
    for (let h = 0; h < 24 * 30; h += 0.25) {
      const a = alturaMarea(new Date(inicio + h * 3_600_000));
      min = Math.min(min, a);
      max = Math.max(max, a);
    }
    expect(min).toBeGreaterThanOrEqual(0);
    expect(max - min).toBeLessThanOrEqual(4.5);
    expect(max - min).toBeGreaterThan(3.5);
  });

  it('identifica la fase y las próximas pleamar / bajamar', () => {
    const e = estadoMarea(new Date('2026-12-02T12:00:00-05:00'));
    expect(['PLEAMAR', 'MEDIA_MAREA', 'BAJAMAR']).toContain(e.fase);
    expect(e.proximaPleamar.getTime()).toBeGreaterThanOrEqual(Date.parse('2026-12-02T12:00:00-05:00'));
    expect(e.corrienteNudos).toBeGreaterThanOrEqual(0);
  });
});
