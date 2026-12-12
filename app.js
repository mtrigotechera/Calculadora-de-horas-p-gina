
const AJUSTES = {
  horas_semana: 15,
  salario_mensual: 470.00,
  prorrata_pagas: 25.0,        // % del salario
  precio_compl: 10.45,         // € por hora complementaria
  transporte_dia: 3.02,        // € por día trabajado
  manutencion_dia: 1.44,       // € por día trabajado (por confirmar)
  seguro_dia: 0.133,           // € por día trabajado (por confirmar)
  seguridad_social: 6.5,       // % sobre el total devengado
  irpf: 2.0,                   // % sobre el total devengado
  fecha_alta: "2026-10-19",    // solo afecta a ese mes; "" si no aplica
};
const LIMITE_PACTADAS = 0.30;


const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const r2 = x => Math.round((x + 1e-9) * 100) / 100;
const pad = n => String(n).padStart(2, "0");

// CÁLCULOS
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const inicioAnio = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - inicioAnio) / 86400000 + 1) / 7);
}

function minutos(hora) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hora || "");
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return +m[1] * 60 + +m[2];
}

function parsearTurnos(texto, anio, mes) {
  const turnos = [], avisos = [];
  texto.split(/\r?\n/).forEach((cruda, i) => {
    const linea = cruda.trim();
    if (!linea || linea.startsWith("#")) return;
    const p = linea.split(/\s+/);
    const f = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p[0]);
    const ini = minutos(p[1]), fin = minutos(p[2]);
    const desc = p.length > 3 ? (/^\d+$/.test(p[3]) ? +p[3] : NaN) : 0;
    const fecha = f ? new Date(+f[1], +f[2] - 1, +f[3]) : null;
    if (!fecha || fecha.getMonth() !== +f[2] - 1 || ini === null || fin === null || isNaN(desc)) {
      avisos.push(`Línea ${i + 1} ignorada (formato incorrecto): ${linea}`);
      return;
    }
    let dif = fin - ini;
    if (dif < 0) dif += 1440;                 // turno que cruza medianoche
    const horas = (dif - desc) / 60;
    if (fecha.getFullYear() === anio && fecha.getMonth() + 1 === mes) {
      turnos.push({ fecha, ini: p[1], fin: p[2], desc, horas });
    }
  });
  turnos.sort((a, b) => a.fecha - b.fecha || a.ini.localeCompare(b.ini));
  return { turnos, avisos };
}

function calcular(texto, mesTxt, ajustes) {
  const a = { ...AJUSTES, ...(ajustes || {}) };
  const num = k => { const v = parseFloat(a[k]); return isNaN(v) ? 0 : v; };

  const m = /^(\d{4})-(\d{2})$/.exec(mesTxt || "");
  if (!m || +m[2] < 1 || +m[2] > 12) {
    return { ok: false, error: "Mes no válido: elige un mes", avisos: [] };
  }
  const anio = +m[1], mes = +m[2];
  const { turnos, avisos } = parsearTurnos(texto, anio, mes);
  if (!turnos.length) return { ok: false, error: `No hay turnos en ${mesTxt}`, avisos };

  // Periodo de cobro (mes completo o desde la fecha de alta)
  const diasMes = new Date(anio, mes, 0).getDate();
  let primerDia = 1;
  const alta = /^(\d{4})-(\d{2})-(\d{2})$/.exec(a.fecha_alta || "");
  if (alta && +alta[1] === anio && +alta[2] === mes) primerDia = +alta[3];
  const diasPeriodo = diasMes - primerDia + 1;

  // Horas
  const total = turnos.reduce((s, t) => s + t.horas, 0);
  const diasTrab = new Set(turnos.map(t => t.fecha.getTime())).size;
  const porSemana = {};
  turnos.forEach(t => { const w = isoWeek(t.fecha); porSemana[w] = (porSemana[w] || 0) + t.horas; });
  const contrato = num("horas_semana") * diasPeriodo / 7;
  const compl = Math.max(0, total - contrato);
  const tope = contrato * LIMITE_PACTADAS;

  // Nómina (cada concepto redondeado a 2 decimales)
  const salario = r2(num("salario_mensual") * diasPeriodo / diasMes);
  const prorrata = r2(salario * num("prorrata_pagas") / 100);
  const impCompl = r2(compl * num("precio_compl"));
  const transporte = r2(diasTrab * num("transporte_dia"));
  const manut = r2(diasTrab * num("manutencion_dia"));
  const seguro = r2(diasTrab * num("seguro_dia"));
  const devengado = r2(salario + impCompl + prorrata + manut + seguro + transporte);
  const dEsp = r2(manut + seguro);
  const dSS = r2(devengado * num("seguridad_social") / 100);
  const dIRPF = r2(devengado * num("irpf") / 100);
  const deducir = r2(dEsp + dSS + dIRPF);

  return {
    ok: true,
    avisos,
    periodo: { primer_dia: primerDia, dias_periodo: diasPeriodo, dias_mes: diasMes },
    turnos: turnos.map(t => ({
      fecha: `${pad(t.fecha.getDate())}/${pad(t.fecha.getMonth() + 1)}/${t.fecha.getFullYear()}`,
      dia: DIAS[t.fecha.getDay()], ini: t.ini, fin: t.fin, desc: t.desc, horas: t.horas,
      semana: isoWeek(t.fecha),
    })),
    semanas: Object.keys(porSemana).map(Number).sort((x, y) => x - y)
      .map(s => ({ semana: s, horas: porSemana[s], contrato: num("horas_semana") })),
    horas: { trabajadas: total, contrato, complementarias: compl, dias_trabajados: diasTrab, tope },
    aviso_limite: compl > tope + 1e-9,
    devengos: [
      ["SALARIO", "", "", salario],
      ["HORAS COMPLEMENTARIAS", compl, num("precio_compl"), impCompl],
      ["PRORRATA PAGAS EXTRAS", "", "", prorrata],
      ["ESPECIE MANUTENCION", "", "", manut],
      ["ESPECIE SEG.CONV.COL", "", "", seguro],
      ["TRANSPORTE", String(diasTrab), num("transporte_dia"), transporte],
    ],
    total_devengado: devengado,
    retenciones: [
      ["Prod. especie", dEsp],
      [`Aportación S.S. (${num("seguridad_social").toFixed(2)}%)`, dSS],
      [`I.R.P.F. (${num("irpf").toFixed(2)}%)`, dIRPF],
    ],
    total_deducir: deducir,
    liquido: r2(devengado - deducir),
  };
}
// INTERFAZ
const $ = id => document.getElementById(id);
const fmt = x => Number(x).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const celda = v => (typeof v === "number" ? fmt(v) : esc(v));

function tabla(cab, filas) {
  const cuerpo = filas.map(f => `<tr${f.tot ? ' class="tot"' : ""}>${f.c.map(c => `<td>${celda(c)}</td>`).join("")}</tr>`).join("");
  return `<div class="scroll"><table><thead><tr>${cab.map(c => `<th>${c}</th>`).join("")}</tr></thead><tbody>${cuerpo}</tbody></table></div>`;
}

function pintar(r) {
  const avisos = (r.avisos || []).map(a => `<p class="warn">⚠ ${esc(a)}</p>`).join("");
  if (!r.ok) {
    $("out").innerHTML = `<div class="card">${avisos}<p>${esc(r.error)}</p></div>`;
    return;
  }
  const h = r.horas, p = r.periodo;
  let html = avisos ? `<div class="card">${avisos}</div>` : "";

  html += `<div class="card"><h2>Líquido a percibir (estimado)</h2><div class="big">${fmt(r.liquido)} €</div>
    <p class="note">${fmt(h.trabajadas)} h trabajadas · ${fmt(h.complementarias)} h complementarias${p.dias_periodo !== p.dias_mes ? ` · periodo del ${p.primer_dia} al ${p.dias_mes}` : ""}</p>
    ${r.aviso_limite ? `<p class="warn">⚠ Superas el 30% de las horas contratadas (${fmt(h.tope)} h): revisa si son pactadas o voluntarias.</p>` : ""}</div>`;

  html += `<div class="card"><h2>Turnos</h2>` + tabla(
    ["Fecha", "Día", "Inicio", "Fin", "Descanso", "Horas", "Sem."],
    r.turnos.map(t => ({ c: [t.fecha, t.dia, t.ini, t.fin, t.desc ? t.desc + " min" : "-", t.horas, String(t.semana)] }))
      .concat([{ tot: 1, c: ["TOTAL", "", "", "", "", h.trabajadas, ""] }])) + `</div>`;

  html += `<div class="card"><h2>Resumen por semana</h2>` + tabla(
    ["Semana", "Trabajadas", "Contrato", "Diferencia"],
    r.semanas.map(s => ({ c: [String(s.semana), s.horas, s.contrato, (s.horas - s.contrato >= 0 ? "+" : "") + fmt(s.horas - s.contrato)] }))) +
    `<p class="note">Las semanas partidas entre dos meses solo cuentan los días de este mes.</p></div>`;

  html += `<div class="card"><h2>Nómina estimada</h2>` + tabla(
    ["Concepto", "Unidades", "Precio", "Devengos"],
    r.devengos.map(d => ({ c: d }))
      .concat([{ tot: 1, c: ["TOTAL DEVENGADO", "", "", r.total_devengado] }])) +
    `<div style="height:12px"></div>` + tabla(
    ["Retenciones", "Importe"],
    r.retenciones.map(x => ({ c: x }))
      .concat([{ c: ["TOTAL A DEDUCIR", r.total_deducir] }, { tot: 1, c: ["LÍQUIDO A PERCIBIR", r.liquido] }])) +
    `<p class="note">Cálculo orientativo: puede diferir unos céntimos de tu nómina real.</p></div>`;

  $("out").innerHTML = html;
}

function guardar() {
  try { localStorage.setItem("calc-turnos", $("turnos").value); } catch (e) {}
}

function iniciar() {
  const hoy = new Date();
  $("mes").value = hoy.getFullYear() + "-" + pad(hoy.getMonth() + 1);
  for (const [k, v] of Object.entries(AJUSTES)) {
    if ($("ajustes").elements[k]) $("ajustes").elements[k].value = v;
  }
  try { $("turnos").value = localStorage.getItem("calc-turnos") || ""; } catch (e) {}

  $("calc").addEventListener("click", () => {
    guardar();
    const ajustes = Object.fromEntries(new FormData($("ajustes")));
    pintar(calcular($("turnos").value, $("mes").value, ajustes));
  });
  $("turnos").addEventListener("input", guardar);
  $("cargar").addEventListener("click", () => $("archivo").click());
  $("archivo").addEventListener("change", async e => {
    const f = e.target.files[0];
    if (f) { $("turnos").value = await f.text(); guardar(); }
    e.target.value = "";
  });
}

if (typeof document !== "undefined") iniciar();
if (typeof module !== "undefined") module.exports = { calcular };
