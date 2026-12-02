import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Reserva tu tiquete — Marea" },
      {
        name: "description",
        content:
          "Busca salidas en lancha desde Buenaventura, elige tu asiento y confirma tu reserva hacia Juanchaco, Ladrilleros, La Bocana, Pianguita, Puerto Merizalde y Bazán Bocana.",
      },
      { property: "og:title", content: "Reserva tu tiquete — Marea" },
      {
        property: "og:description",
        content:
          "Salidas en lancha desde Buenaventura hacia las playas y ríos del Pacífico colombiano.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

type Destino = {
  nombre: string;
  tipo: "Bahía" | "Río";
  duracion: string;
  precio: number;
};

const DESTINOS: Destino[] = [
  { nombre: "Juanchaco", tipo: "Bahía", duracion: "45 min", precio: 35000 },
  { nombre: "Ladrilleros", tipo: "Bahía", duracion: "1 h", precio: 40000 },
  { nombre: "La Bocana", tipo: "Bahía", duracion: "1 h 10 min", precio: 40000 },
  { nombre: "Pianguita", tipo: "Bahía", duracion: "50 min", precio: 35000 },
  { nombre: "Puerto Merizalde", tipo: "Bahía", duracion: "1 h 30 min", precio: 55000 },
  { nombre: "Bazán Bocana", tipo: "Bahía", duracion: "1 h 30 min", precio: 55000 },
  { nombre: "Río Dagua", tipo: "Río", duracion: "2 h", precio: 45000 },
  { nombre: "Río Anchicayá", tipo: "Río", duracion: "2 h 30 min", precio: 50000 },
  { nombre: "Río Raposo", tipo: "Río", duracion: "3 h", precio: 60000 },
  { nombre: "Río Yurumanguí", tipo: "Río", duracion: "4 h", precio: 80000 },
  { nombre: "Río Cajambre", tipo: "Río", duracion: "5 h", precio: 95000 },
  { nombre: "Río Naya", tipo: "Río", duracion: "5 h 30 min", precio: 100000 },
  { nombre: "Río San Juan", tipo: "Río", duracion: "6 h", precio: 110000 },
];

const OPERADORES = ["Lancha El Delfín", "Transportes Bahía", "Marea Exprés", "La Perla del Pacífico"];
const SALIDAS = ["06:30", "09:00", "12:00", "15:30"];
const TARIFA_SERVICIO = 5000;

const cop = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  maximumFractionDigits: 0,
});

type Salida = {
  id: string;
  destino: Destino;
  hora: string;
  operador: string;
  disponibles: number;
};

function hashStr(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

function salidasPara(destino: Destino): Salida[] {
  return SALIDAS.map((hora) => {
    const h = hashStr(destino.nombre + hora);
    return {
      id: `${destino.nombre}-${hora}`,
      destino,
      hora,
      operador: OPERADORES[h % OPERADORES.length] ?? "Lancha El Delfín",
      disponibles: 4 + (h % 26),
    };
  });
}

const FILAS = ["A", "B", "C", "D", "E", "F"];
const COLUMNAS = [1, 2, 3, 4];

function asientosOcupados(salidaId: string): Set<string> {
  const set = new Set<string>();
  for (const f of FILAS) {
    for (const c of COLUMNAS) {
      if (hashStr(salidaId + f + c) % 3 === 0) set.add(`${f}${c}`);
    }
  }
  return set;
}

function llegada(hora: string, duracion: string): string {
  const [h = 0, m = 0] = hora.split(":").map(Number);
  const match = duracion.match(/(?:(\d+)\s*h)?\s*(?:(\d+)\s*min)?/);
  const dh = Number(match?.[1] ?? "0");
  const dm = Number(match?.[2] ?? "0");
  const total = h * 60 + m + dh * 60 + dm;
  const hh = Math.floor((total / 60) % 24);
  const mm = total % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function Index() {
  const primerDestino = DESTINOS[0]!;
  const [destinoNombre, setDestinoNombre] = useState(primerDestino.nombre);
  const [fecha, setFecha] = useState("2026-09-26");
  const [pasajeros, setPasajeros] = useState(2);
  const [buscado, setBuscado] = useState(true);
  const [salidaSel, setSalidaSel] = useState<Salida | null>(null);
  const [asientosSel, setAsientosSel] = useState<string[]>([]);
  const [confirmada, setConfirmada] = useState(false);
  const [pasoPago, setPasoPago] = useState(false);
  const [metodoPago, setMetodoPago] = useState<"efecty" | "taquilla" | null>(null);

  const destino = DESTINOS.find((d) => d.nombre === destinoNombre) ?? primerDestino;
  const salidas = useMemo(() => (buscado ? salidasPara(destino) : []), [buscado, destino]);
  const ocupados = useMemo(
    () => (salidaSel ? asientosOcupados(salidaSel.id) : new Set<string>()),
    [salidaSel],
  );

  const fechaLegible = new Date(fecha + "T12:00:00").toLocaleDateString("es-CO", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });

  function buscar() {
    setBuscado(true);
    setSalidaSel(null);
    setAsientosSel([]);
    setConfirmada(false);
    setPasoPago(false);
    setMetodoPago(null);
  }

  function elegirSalida(s: Salida) {
    setSalidaSel(s);
    setAsientosSel([]);
    setConfirmada(false);
    setPasoPago(false);
    setMetodoPago(null);
  }

  function toggleAsiento(id: string) {
    if (ocupados.has(id)) return;
    setAsientosSel((prev) => {
      if (prev.includes(id)) return prev.filter((a) => a !== id);
      if (prev.length >= pasajeros) return [...prev.slice(1), id];
      return [...prev, id];
    });
  }

  const subtotal = salidaSel ? salidaSel.destino.precio * pasajeros : 0;
  const total = subtotal + (salidaSel ? TARIFA_SERVICIO : 0);
  const listo = salidaSel && asientosSel.length === pasajeros;
  const referencia = salidaSel
    ? `M${String(hashStr(salidaSel.id + fecha + asientosSel.join("") + pasajeros) % 1000000).padStart(6, "0")}`
    : "";

  return (
    <div className="min-h-screen text-foreground antialiased">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <header className="flex items-center justify-between pt-7 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="grid size-9 place-items-center rounded-xl bg-primary/10 text-lg font-extrabold text-primary ring-1 ring-foreground/5 [font-family:var(--font-display)]">
              M
            </div>
            <div className="leading-none">
              <div className="text-[15px] font-bold tracking-tight">Marea</div>
              <div className="text-[10px] uppercase tracking-[0.2em] text-primary/70">
                tiquetes del Pacífico
              </div>
            </div>
          </div>
          <nav className="hidden items-center gap-7 text-[13px] font-medium text-foreground/60 sm:flex">
            <a className="transition-colors hover:text-foreground" href="#destinos">
              Destinos
            </a>
            <a className="transition-colors hover:text-foreground" href="#resultados">
              Salidas
            </a>
          </nav>
          <span className="rounded-full bg-cream/70 px-4 py-2 text-[13px] font-semibold ring-1 ring-foreground/5">
            Muelle de Buenaventura
          </span>
        </header>

        <main className="pb-16">
          <p className="text-[12px] font-semibold uppercase tracking-[0.22em] text-primary/80">
            Buenaventura · Valle del Cauca
          </p>
          <h1 className="mt-2 max-w-[20ch] text-3xl font-semibold text-balance [font-family:var(--font-display)] sm:text-4xl">
            Tu lancha hacia la bahía y los ríos
          </h1>
          <p className="mt-2 max-w-[52ch] text-base text-pretty text-foreground/60">
            Busca salidas, elige tu asiento y reserva tu tiquete hacia Juanchaco, Ladrilleros,
            La Bocana, Pianguita, Puerto Merizalde, Bazán Bocana y los ríos del Pacífico.
          </p>

          {/* Buscador */}
          <section className="glass mt-6 rounded-[22px] p-3 sm:p-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1.5fr_1.5fr_1fr_0.9fr_auto] sm:gap-1.5">
              <label className="flex items-center gap-2.5 rounded-[14px] bg-card/70 px-3.5 py-3 ring-1 ring-foreground/5">
                <span className="shrink-0 text-lg text-primary">◉</span>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] uppercase tracking-wide text-foreground/45">Origen</div>
                  <div className="truncate text-[14px] font-semibold">Buenaventura</div>
                </div>
              </label>
              <label className="flex items-center gap-2.5 rounded-[14px] bg-card/70 px-3.5 py-3 ring-1 ring-foreground/5">
                <span className="shrink-0 text-lg text-accent">◎</span>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] uppercase tracking-wide text-foreground/45">Destino</div>
                  <select
                    value={destinoNombre}
                    onChange={(e) => setDestinoNombre(e.target.value)}
                    className="w-full bg-transparent text-[14px] font-semibold outline-none"
                  >
                    <optgroup label="Bahía">
                      {DESTINOS.filter((d) => d.tipo === "Bahía").map((d) => (
                        <option key={d.nombre} value={d.nombre}>
                          {d.nombre}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Ríos">
                      {DESTINOS.filter((d) => d.tipo === "Río").map((d) => (
                        <option key={d.nombre} value={d.nombre}>
                          {d.nombre}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>
              </label>
              <label className="flex items-center gap-2.5 rounded-[14px] bg-card/70 px-3.5 py-3 ring-1 ring-foreground/5">
                <span className="shrink-0 text-base text-foreground/40">▦</span>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] uppercase tracking-wide text-foreground/45">Fecha</div>
                  <input
                    type="date"
                    value={fecha}
                    onChange={(e) => setFecha(e.target.value)}
                    className="w-full bg-transparent text-[14px] font-semibold outline-none"
                  />
                </div>
              </label>
              <label className="flex items-center gap-2.5 rounded-[14px] bg-card/70 px-3.5 py-3 ring-1 ring-foreground/5">
                <span className="shrink-0 text-base text-foreground/40">☺</span>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] uppercase tracking-wide text-foreground/45">
                    Pasajeros
                  </div>
                  <select
                    value={pasajeros}
                    onChange={(e) => setPasajeros(Number(e.target.value))}
                    className="w-full bg-transparent text-[14px] font-semibold outline-none"
                  >
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
              </label>
              <button
                onClick={buscar}
                className="rounded-[14px] bg-primary px-6 py-3 text-[14px] font-bold text-primary-foreground ring-1 ring-primary transition-colors hover:bg-primary/90"
              >
                Buscar
              </button>
            </div>
          </section>

          {/* Resultados + detalle */}
          <div id="resultados" className="mt-8 grid grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_370px]">
            <div>
              <div className="mb-3 flex items-center justify-between">
                <div className="text-[15px] font-semibold">
                  {salidas.length} salidas · Buenaventura → {destino.nombre}
                </div>
                <div className="text-[12px] text-foreground/55">
                  {fechaLegible} · <span className="font-semibold text-primary">{destino.tipo}</span>
                </div>
              </div>

              <div className="space-y-3">
                {salidas.map((s) => {
                  const activa = salidaSel?.id === s.id;
                  return (
                    <button
                      key={s.id}
                      onClick={() => elegirSalida(s)}
                      className={`w-full rounded-[18px] p-4 text-left transition-all sm:p-5 ${
                        activa
                          ? "glass ring-2 ring-primary"
                          : "glass-soft hover:-translate-y-0.5 hover:ring-primary/30"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex min-w-0 items-center gap-5">
                          <div className="shrink-0 text-center">
                            <div className="text-[20px] leading-none font-semibold">{s.hora}</div>
                            <div className="mt-1 text-[11px] text-foreground/50">Buenaventura</div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <span className="h-px w-6 bg-foreground/25" />
                            <span className="text-xs text-primary">▸</span>
                            <span className="h-px w-6 bg-foreground/25" />
                          </div>
                          <div className="shrink-0 text-center">
                            <div className="text-[20px] leading-none font-semibold">
                              {llegada(s.hora, s.destino.duracion)}
                            </div>
                            <div className="mt-1 text-[11px] text-foreground/50">
                              {s.destino.nombre}
                            </div>
                          </div>
                          <div className="hidden border-l border-foreground/5 pl-4 text-[12px] text-foreground/55 sm:block">
                            <div className="font-semibold text-foreground">{s.operador}</div>
                            <div className="mt-0.5">
                              {s.destino.duracion} · {s.disponibles} puestos
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="text-[26px] leading-none font-bold text-primary">
                            {cop.format(s.destino.precio)}
                          </div>
                          <div className="mt-1 text-[11px] text-foreground/45">por pasajero</div>
                        </div>
                      </div>
                      <div className="mt-4 flex items-center justify-between">
                        <div
                          className={`text-[11px] font-semibold uppercase tracking-wide ${
                            s.disponibles < 10 ? "text-accent" : "text-foreground/45"
                          }`}
                        >
                          {s.disponibles < 10 ? "Pocos puestos" : "Disponibilidad alta"}
                        </div>
                        <span
                          className={`rounded-full py-2 pr-4 pl-3 text-[13px] font-semibold ring-1 transition-colors ${
                            activa
                              ? "bg-primary text-primary-foreground ring-primary"
                              : "bg-card text-foreground ring-foreground/10"
                          }`}
                        >
                          {activa ? "Seleccionada" : "Ver asientos"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Detalle / reserva */}
            <aside className="glass rounded-[22px] p-5 lg:sticky lg:top-6">
              {confirmada && salidaSel ? (
                <div className="text-center">
                  <div className="mx-auto grid size-14 place-items-center rounded-full bg-primary/10 text-2xl text-primary">
                    ✓
                  </div>
                  <h2 className="mt-4 text-xl font-semibold [font-family:var(--font-display)]">
                    ¡Reserva confirmada!
                  </h2>
                  <p className="mt-2 text-[13px] text-foreground/60">
                    Buenaventura → {salidaSel.destino.nombre}
                    <br />
                    {fechaLegible} · {salidaSel.hora} · {salidaSel.operador}
                  </p>
                  <div className="mt-4 rounded-[14px] bg-cream/60 p-4 text-[13px] ring-1 ring-foreground/5">
                    <div className="flex justify-between py-1">
                      <span className="text-foreground/60">Pasajeros</span>
                      <span className="font-semibold">{pasajeros}</span>
                    </div>
                    <div className="flex justify-between py-1">
                      <span className="text-foreground/60">Asientos</span>
                      <span className="font-semibold">{asientosSel.join(", ")}</span>
                    </div>
                    <div className="flex justify-between py-1">
                      <span className="text-foreground/60">Método de pago</span>
                      <span className="font-semibold">
                        {metodoPago === "efecty" ? "Efecty" : "Caja física (taquilla)"}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-foreground/10 py-1">
                      <span className="text-foreground/60">Total a pagar</span>
                      <span className="font-bold text-primary">{cop.format(total)}</span>
                    </div>
                  </div>
                  {metodoPago === "efecty" ? (
                    <div className="mt-3 rounded-[14px] bg-primary/10 p-4 ring-1 ring-primary/20">
                      <div className="text-[10px] uppercase tracking-wide text-primary/70">
                        Referencia de pago Efecty
                      </div>
                      <div className="mt-1 text-[22px] font-bold tracking-[0.15em] text-primary">
                        {referencia}
                      </div>
                      <p className="mt-2 text-[11px] text-foreground/55">
                        Acércate a cualquier punto Efecty, da esta referencia y paga en efectivo.
                        Tienes hasta 24 horas antes de la salida para completar el pago.
                      </p>
                    </div>
                  ) : (
                    <div className="mt-3 rounded-[14px] bg-primary/10 p-4 ring-1 ring-primary/20">
                      <div className="text-[10px] uppercase tracking-wide text-primary/70">
                        Pago en taquilla
                      </div>
                      <p className="mt-2 text-[12px] text-foreground/60">
                        Paga en la caja del muelle de Buenaventura el día del viaje, al menos 45
                        minutos antes de la salida. Tu reserva queda bloqueada hasta esa hora.
                      </p>
                    </div>
                  )}
                  <p className="mt-3 text-[11px] text-foreground/50">
                    Presenta este comprobante en el muelle 30 minutos antes de la salida.
                  </p>
                  <button
                    onClick={() => {
                      setConfirmada(false);
                      setSalidaSel(null);
                      setAsientosSel([]);
                      setPasoPago(false);
                      setMetodoPago(null);
                    }}
                    className="mt-4 w-full rounded-[14px] bg-primary py-3 text-[14px] font-bold text-primary-foreground ring-1 ring-primary transition-colors hover:bg-primary/90"
                  >
                    Hacer otra reserva
                  </button>
                </div>
              ) : pasoPago && salidaSel ? (
                <div>
                  <div className="text-[10px] uppercase tracking-[0.18em] text-foreground/45">
                    Paso final · Pago
                  </div>
                  <h2 className="mt-1 text-xl font-semibold [font-family:var(--font-display)]">
                    ¿Cómo quieres pagar?
                  </h2>
                  <div className="mt-2 flex items-baseline gap-2 text-[13px] text-foreground/60">
                    <span>
                      Buenaventura → {salidaSel.destino.nombre} · {fechaLegible} ·{" "}
                      {salidaSel.hora} · Asientos {asientosSel.join(", ")}
                    </span>
                  </div>

                  <div className="mt-4 space-y-2.5">
                    <button
                      onClick={() => setMetodoPago("efecty")}
                      className={`w-full rounded-[16px] p-4 text-left transition-all ${
                        metodoPago === "efecty"
                          ? "glass ring-2 ring-primary"
                          : "glass-soft hover:ring-primary/30"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="text-[15px] font-bold">Efecty</div>
                        <span
                          className={`grid size-5 place-items-center rounded-full text-[11px] ${
                            metodoPago === "efecty"
                              ? "bg-primary text-primary-foreground"
                              : "bg-foreground/10 text-transparent"
                          }`}
                        >
                          ✓
                        </span>
                      </div>
                      <p className="mt-1 text-[12px] text-foreground/55">
                        Te damos una referencia y pagas en efectivo en cualquier punto Efecty del
                        país, hasta 24 h antes de la salida.
                      </p>
                    </button>

                    <button
                      onClick={() => setMetodoPago("taquilla")}
                      className={`w-full rounded-[16px] p-4 text-left transition-all ${
                        metodoPago === "taquilla"
                          ? "glass ring-2 ring-primary"
                          : "glass-soft hover:ring-primary/30"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="text-[15px] font-bold">Caja física (taquilla)</div>
                        <span
                          className={`grid size-5 place-items-center rounded-full text-[11px] ${
                            metodoPago === "taquilla"
                              ? "bg-primary text-primary-foreground"
                              : "bg-foreground/10 text-transparent"
                          }`}
                        >
                          ✓
                        </span>
                      </div>
                      <p className="mt-1 text-[12px] text-foreground/55">
                        Reserva ahora y paga en efectivo en la caja del muelle de Buenaventura el
                        día del viaje.
                      </p>
                    </button>
                  </div>

                  <div className="mt-4 flex items-end justify-between border-t border-foreground/5 pt-4">
                    <div>
                      <div className="text-[10px] uppercase tracking-wide text-foreground/45">
                        Total a pagar
                      </div>
                      <div className="text-[28px] leading-none font-bold text-primary">
                        {cop.format(total)}
                      </div>
                    </div>
                    <div className="text-right text-[11px] text-foreground/45">
                      {pasajeros} pasajero{pasajeros > 1 ? "s" : ""}
                      <br />
                      incluye tarifa de servicio
                    </div>
                  </div>

                  <button
                    onClick={() => metodoPago && setConfirmada(true)}
                    disabled={!metodoPago}
                    className={`mt-4 w-full rounded-[14px] py-3 text-[14px] font-bold ring-1 transition-colors ${
                      metodoPago
                        ? "bg-accent text-accent-foreground ring-accent hover:bg-accent/90"
                        : "cursor-not-allowed bg-foreground/10 text-foreground/40 ring-foreground/10"
                    }`}
                  >
                    {metodoPago ? "Finalizar reserva" : "Elige un método de pago"}
                  </button>
                  <button
                    onClick={() => setPasoPago(false)}
                    className="mt-2 w-full rounded-[14px] bg-card py-3 text-[13px] font-semibold text-foreground/70 ring-1 ring-foreground/10 transition-colors hover:ring-primary/30"
                  >
                    Volver a los asientos
                  </button>
                </div>
              ) : !salidaSel ? (
                <div className="py-8 text-center">
                  <div className="text-3xl">🛥️</div>
                  <h2 className="mt-3 text-lg font-semibold [font-family:var(--font-display)]">
                    Elige una salida
                  </h2>
                  <p className="mt-1 text-[13px] text-foreground/55">
                    Selecciona un horario de la lista para ver los asientos disponibles y el total
                    de tu reserva.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <div className="text-[10px] uppercase tracking-[0.18em] text-foreground/45">
                      Detalle del viaje
                    </div>
                    <div className="text-[12px] font-semibold text-primary">
                      {salidaSel.operador}
                    </div>
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <div className="text-[20px] leading-none font-semibold">Buenaventura</div>
                    <div className="text-foreground/35">→</div>
                    <div className="text-[20px] leading-none font-semibold">
                      {salidaSel.destino.nombre}
                    </div>
                  </div>
                  <div className="mt-1 text-[12px] text-foreground/55">
                    {fechaLegible} · {salidaSel.hora} –{" "}
                    {llegada(salidaSel.hora, salidaSel.destino.duracion)} ·{" "}
                    {salidaSel.destino.duracion}
                  </div>

                  <div className="mt-5">
                    <div className="mb-2.5 text-[12px] font-semibold">
                      Elige {pasajeros} asiento{pasajeros > 1 ? "s" : ""}
                    </div>
                    <div className="flex gap-4 text-[10px] text-foreground/55">
                      <span className="flex items-center gap-1.5">
                        <span className="size-3 rounded bg-primary/80" />
                        Disponible
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="size-3 rounded bg-accent" />
                        Tu selección
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="size-3 rounded bg-foreground/15" />
                        Ocupado
                      </span>
                    </div>
                    <div className="mt-3 grid grid-cols-4 gap-2 rounded-[14px] bg-cream/60 p-3 text-center text-[12px] font-semibold ring-1 ring-foreground/5">
                      {FILAS.flatMap((f) =>
                        COLUMNAS.map((c) => {
                          const id = `${f}${c}`;
                          const ocupado = ocupados.has(id);
                          const mio = asientosSel.includes(id);
                          return (
                            <button
                              key={id}
                              onClick={() => toggleAsiento(id)}
                              disabled={ocupado}
                              className={`rounded-lg py-2 transition-colors ${
                                ocupado
                                  ? "cursor-not-allowed bg-foreground/15 text-foreground/40"
                                  : mio
                                    ? "bg-accent text-accent-foreground"
                                    : "bg-card text-foreground/70 ring-1 ring-foreground/5 hover:ring-primary/40"
                              }`}
                            >
                              {id}
                            </button>
                          );
                        }),
                      )}
                    </div>
                    <div className="mt-2 text-[11px] text-foreground/50">
                      {asientosSel.length > 0
                        ? `Seleccionados: ${asientosSel.join(", ")}`
                        : "Toca los asientos que quieras reservar"}
                    </div>
                  </div>

                  <div className="mt-5 border-t border-foreground/5 pt-4 text-[13px]">
                    <div className="flex justify-between py-1 text-foreground/60">
                      <span>
                        {pasajeros} pasajero{pasajeros > 1 ? "s" : ""}
                      </span>
                      <span className="font-semibold text-foreground">{cop.format(subtotal)}</span>
                    </div>
                    <div className="flex justify-between py-1 text-foreground/60">
                      <span>Tarifa de servicio</span>
                      <span className="font-semibold text-foreground">
                        {cop.format(TARIFA_SERVICIO)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 flex items-end justify-between">
                    <div>
                      <div className="text-[10px] uppercase tracking-wide text-foreground/45">
                        Total a pagar
                      </div>
                      <div className="text-[28px] leading-none font-bold text-primary">
                        {cop.format(total)}
                      </div>
                    </div>
                    <div className="text-right text-[11px] text-foreground/45">
                      {asientosSel.length} de {pasajeros}
                      <br />
                      asientos
                    </div>
                  </div>
                  <button
                    onClick={() => listo && setPasoPago(true)}
                    disabled={!listo}
                    className={`mt-4 w-full rounded-[14px] py-3 text-[14px] font-bold ring-1 transition-colors ${
                      listo
                        ? "bg-accent text-accent-foreground ring-accent hover:bg-accent/90"
                        : "cursor-not-allowed bg-foreground/10 text-foreground/40 ring-foreground/10"
                    }`}
                  >
                    {listo ? "Continuar al pago" : "Selecciona tus asientos"}
                  </button>
                  <div className="mt-3 text-center text-[11px] text-foreground/50">
                    Cancelación gratuita hasta 24 h antes
                  </div>
                </>
              )}
            </aside>
          </div>

          {/* Destinos */}
          <section id="destinos" className="mt-12">
            <p className="text-[12px] font-semibold uppercase tracking-[0.22em] text-primary/80">
              Rutas desde el muelle
            </p>
            <h2 className="mt-2 text-2xl font-semibold [font-family:var(--font-display)] sm:text-3xl">
              Destinos de bahía y río
            </h2>
            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {DESTINOS.map((d) => (
                <button
                  key={d.nombre}
                  onClick={() => {
                    setDestinoNombre(d.nombre);
                    buscar();
                    document.getElementById("resultados")?.scrollIntoView({ behavior: "smooth" });
                  }}
                  className="glass-soft rounded-[18px] p-4 text-left transition-all hover:-translate-y-0.5 hover:ring-primary/30"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[15px] font-semibold">{d.nombre}</span>
                    <span
                      className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide ${
                        d.tipo === "Bahía"
                          ? "bg-primary/10 text-primary"
                          : "bg-accent/20 text-foreground/70"
                      }`}
                    >
                      {d.tipo}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[12px] text-foreground/55">
                    <span>{d.duracion} en lancha</span>
                    <span>
                      desde{" "}
                      <span className="font-bold text-foreground">{cop.format(d.precio)}</span>
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        </main>

        <footer className="flex flex-col items-center justify-between gap-3 border-t border-foreground/5 py-8 text-[12px] text-foreground/50 sm:flex-row">
          <div>© 2026 Marea · Tiquetes de lancha en el Pacífico colombiano</div>
          <div className="flex gap-6">
            <span>Términos</span>
            <span>Privacidad</span>
            <span>Contacto</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
