// calibrar.js - calibracao dos sensores pelo valor bruto do hardware.
// Porte exato de saques/calibrar.py (repositorio SAQUES); conferido em testes/referencias.json.
// Tensao (fonte CC), vazao e velocidade: regressao linear referencia x media do bruto.
// Corrente (CA 60 Hz, alicate true RMS): RMS^2 do bruto = a*I^2 + b; Angular = sinal/sqrt(a), com a
// polaridade do CNF atual; Linear = -Angular * media do bruto.

export const FS = 5000, PALAVRAS = 8, MIN_PONTOS = 3, R2_MIN = 0.999, RES_MAX = 0.02, FREQ_CA = [55, 65];
export const GRANDEZAS = {
  U: ["Tensão", "V", "cc", "Ligue uma fonte CC estável na entrada de tensão e meça o valor com um multímetro."],
  I: ["Corrente", "A", "ca", "Passe uma corrente CA de 60 Hz pelo sensor e meça o valor eficaz com um alicate true RMS."],
  Vz: ["Vazão de gás", "l/min", "cc", "Ajuste uma vazão estável e leia o valor num medidor de vazão de referência."],
  Va: ["Velocidade do arame", "m/min", "cc", "Ajuste uma velocidade estável e meça o arame com um tacômetro ou comprimento por tempo."],
};
const COLUNA = { U1: 0, I1: 1, Vz1: 2, Va1: 3, U2: 4, I2: 5, Vz2: 6, Va2: 3 };

export const grandeza = (canal) => canal.replace(/[12]$/, "");
const br = (x, casas = 1) => (Number.isFinite(x) ? x.toFixed(casas).replace(".", ",") : "—");

// Valores brutos de um canal em quadros alinhados (Int16Array com n*8 palavras)
export function bruto(q, canal) {
  const n = Math.floor(q.length / PALAVRAS), c = COLUNA[canal], x = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const v = q[k * PALAVRAS + c];
    x[k] = canal === "Va1" ? v & 0xff : canal === "Va2" ? (v >> 8) & 0xff : v;
  }
  return x;
}

export function medir(q, canal, fs = FS) {
  const x = bruto(q, canal), n = x.length;
  if (!n) return { n: 0, media: NaN, rms_ca: NaN, freq: NaN, minimo: NaN, maximo: NaN };
  let s = 0, mn = Infinity, mx = -Infinity;
  for (const v of x) { s += v; if (v < mn) mn = v; if (v > mx) mx = v; }
  const m = s / n;
  let s2 = 0; for (const v of x) s2 += (v - m) * (v - m);
  const rms = Math.sqrt(s2 / n);
  let freq = NaN;
  if (rms >= 2) {
    const h = 0.5 * rms;
    let est = 0, prim = -1, ult = -1, subidas = 0;
    for (let k = 0; k < n; k++) {
      const v = x[k] - m;
      if (v > h) { if (est < 0) { subidas++; ult = k; if (prim < 0) prim = k; } est = 1; }
      else if (v < -h) est = -1;
    }
    if (subidas >= 3) freq = (subidas - 1) * fs / (ult - prim);
  }
  return { n, media: m, rms_ca: rms, freq, minimo: mn, maximo: mx };
}

function verificar(pontos) {
  if (pontos.length < MIN_PONTOS) throw new Error(`São precisos pelo menos ${MIN_PONTOS} pontos (${pontos.length} confirmados).`);
  for (const p of pontos) if (![p.ref, p.media, p.rms_ca].every(Number.isFinite)) throw new Error("Há ponto com valor inválido.");
}
const media = (a) => a.reduce((s, v) => s + v, 0) / a.length;
function regressao(x, y) {
  const xm = media(x), ym = media(y);
  let sxx = 0, sxy = 0; for (let k = 0; k < x.length; k++) { sxx += (x[k] - xm) ** 2; sxy += (x[k] - xm) * (y[k] - ym); }
  const a = sxy / sxx; return { a, b: ym - a * xm, ym };
}
const residuoMax = (aj) => aj.residuos.reduce((m, r) => Math.max(m, Math.abs(r)), 0);
function avisos(aj, ref) {
  if (!(aj.r2 >= R2_MIN)) aj.avisos.push(`R² = ${aj.r2.toFixed(5)} (abaixo de ${R2_MIN}): confira os pontos.`.replace(/\./g, ","));
  const top = Math.max(...ref.map(Math.abs)), rm = residuoMax(aj);
  if (top > 0 && rm > RES_MAX * top) aj.avisos.push(`Resíduo máximo de ${br(rm, 3)} (${br(100 * rm / top)} % do maior valor).`);
}

export function ajustarCC(pontos) {
  verificar(pontos);
  const x = pontos.map((p) => p.media), y = pontos.map((p) => p.ref);
  if (Math.max(...x) - Math.min(...x) < 10) throw new Error("Os pontos estão muito próximos (menos de 10 bits entre eles): use valores mais afastados.");
  const { a, b, ym } = regressao(x, y);
  const res = x.map((v, k) => a * v + b - y[k]);
  const sst = y.reduce((s, v) => s + (v - ym) ** 2, 0), sse = res.reduce((s, r) => s + r * r, 0);
  const aj = { angular: a, linear: b, r2: sst > 0 ? 1 - sse / sst : NaN, residuos: res, avisos: [] };
  avisos(aj, y);
  return aj;
}

export function ajustarCA(pontos, sinal = 1) {
  verificar(pontos);
  const y = pontos.map((p) => p.rms_ca ** 2), x = pontos.map((p) => p.ref ** 2), ref = pontos.map((p) => p.ref);
  if (Math.max(...ref) - Math.min(...ref) <= 0) throw new Error("Os pontos têm a mesma corrente: use valores diferentes.");
  const { a, b, ym } = regressao(x, y);
  if (!(a > 0)) throw new Error("O RMS do bruto não cresce com a corrente: confira a ligação do sensor e os valores.");
  const ang = (sinal >= 0 ? 1 : -1) / Math.sqrt(a), lin = -ang * media(pontos.map((p) => p.media));
  const res = y.map((v, k) => Math.sqrt(Math.max(v - b, 0) / a) - Math.sqrt(x[k]));
  const sst = y.reduce((s, v) => s + (v - ym) ** 2, 0), sse = y.reduce((s, v, k) => s + (a * x[k] + b - v) ** 2, 0);
  const aj = { angular: ang, linear: lin, r2: sst > 0 ? 1 - sse / sst : NaN, residuos: res, avisos: [] };
  avisos(aj, ref.map((r) => Math.sqrt(r * r)));
  for (const p of pontos) if (!(p.freq >= FREQ_CA[0] && p.freq <= FREQ_CA[1])) aj.avisos.push(`O ponto de ${br(p.ref)} A tem frequência ${br(p.freq)} Hz (esperado 60 Hz).`);
  return aj;
}

export const ajustar = (canal, pontos, angularAtual = 1) =>
  (GRANDEZAS[grandeza(canal)][2] === "ca" ? ajustarCA(pontos, angularAtual) : ajustarCC(pontos));
export { residuoMax };

// Chaves do CNF a gravar e avisos (a vazao calibrada e linear: desliga o polinomio)
export function coeficientes(canal, aj, calAtual) {
  const novos = { [`Angular${canal}`]: aj.angular, [`Linear${canal}`]: aj.linear }, av = [];
  if (grandeza(canal) === "Vz" && calAtual && Number(calAtual.TipoSensorVazao || 0) !== 0) {
    const n = canal.slice(-1);
    Object.assign(novos, { [`A2Vz${n}`]: 0, [`A3Vz${n}`]: 0, [`A4Vz${n}`]: 0, TipoSensorVazao: 0 });
    av.push("A calibração da vazão é linear: TipoSensorVazao passa a 0 e o polinômio deixa de valer também na outra fonte (calibre-a de novo).");
  }
  return { novos, avisos: av };
}

// ----------------------------------------------------------- arquivo .CNF
const SECAO = { TipoSensorVazao: "Config" };
// %.8g do Python, com virgula decimal
function g8(v) {
  if (v === 0) return "0";
  const e = Math.floor(Math.log10(Math.abs(Number(v.toPrecision(8)))));
  let t = e < -4 || e >= 8 ? v.toExponential(7) : v.toFixed(Math.max(0, 7 - e));
  if (t.includes("e")) {
    let [m, x] = t.split("e"); if (m.includes(".")) m = m.replace(/0+$/, "").replace(/\.$/, "");
    const xe = Number(x); t = `${m}e${xe < 0 ? "-" : "+"}${String(Math.abs(xe)).padStart(2, "0")}`;
  } else if (t.includes(".")) t = t.replace(/0+$/, "").replace(/\.$/, "");
  return t;
}
export function numCNF(v) {
  if (Number.isInteger(v) && Math.abs(v) < 1e9) return String(v);
  return g8(v).replace(".", ",");
}

// Troca so as chaves de `novos` (sem diferenciar maiusculas), preserva o resto e acrescenta as que faltam.
export function gravarCNF(texto, novos, comentario = "") {
  let linhas = texto.replace(/\r\n/g, "\n").split("\n");
  if (linhas.length && linhas[linhas.length - 1] === "") linhas.pop();
  const feitos = new Set(), chaves = Object.keys(novos);
  linhas = linhas.map((ln) => {
    const m = ln.match(/^(\s*)([^=;#[\]]+?)(\s*=\s*)(.*?)\s*$/);
    if (!m) return ln;
    const k = chaves.find((c) => c.toLowerCase() === m[2].trim().toLowerCase());
    if (!k || feitos.has(k)) return ln;
    feitos.add(k); return `${m[1]}${m[2]}${m[3]}${numCNF(novos[k])}`;
  });
  for (const k of chaves) {
    if (feitos.has(k)) continue;
    const sec = SECAO[k] || "Calibracao";
    const pos = linhas.findIndex((ln) => ln.trim().toLowerCase() === `[${sec.toLowerCase()}]`);
    if (pos < 0) { linhas.push(`[${sec}]`, `${k}=${numCNF(novos[k])}`); continue; }
    let fim = linhas.findIndex((ln, j) => j > pos && ln.trim().startsWith("["));
    if (fim < 0) fim = linhas.length;
    while (fim > pos + 1 && !linhas[fim - 1].trim()) fim--;
    linhas.splice(fim, 0, `${k}=${numCNF(novos[k])}`);
  }
  if (comentario) linhas = [...comentario.split("\n").map((c) => `; ${c}`), ...linhas];
  return linhas.join("\r\n") + "\r\n";
}

const z = (n) => String(n).padStart(2, "0");
export function comentario(canal, pontos, aj, quando = new Date()) {
  const q = `${z(quando.getDate())}/${z(quando.getMonth() + 1)}/${quando.getFullYear()} ${z(quando.getHours())}:${z(quando.getMinutes())}`;
  const [nome, un] = GRANDEZAS[grandeza(canal)];
  return `${canal} (${nome}) calibrado pelo SAQUES em ${q}: ${pontos.length} pontos, R2 ${aj.r2.toFixed(6)}, residuo max ${g4(residuoMax(aj))} ${un}`
    .replace(/ç/g, "c").replace(/ã/g, "a").replace(/õ/g, "o");
}
function g4(v) { // %.4g
  if (!Number.isFinite(v)) return String(v);
  if (v === 0) return "0";
  const e = Math.floor(Math.log10(Math.abs(Number(v.toPrecision(4)))));
  if (e < -4 || e >= 4) { let [m, x] = v.toExponential(3).split("e"); m = m.replace(/0+$/, "").replace(/\.$/, ""); const xe = Number(x); return `${m}e${xe < 0 ? "-" : "+"}${String(Math.abs(xe)).padStart(2, "0")}`; }
  return v.toFixed(Math.max(0, 3 - e)).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

// Registro da calibracao (rastreabilidade): ';' e virgula decimal
export function registroCSV(canal, pontos, aj, anterior, quando = new Date()) {
  const [nome, un, tipo] = GRANDEZAS[grandeza(canal)];
  const f = (v) => (Number.isFinite(v) ? g8(v).replace(".", ",") : "");
  const q = `${quando.getFullYear()}-${z(quando.getMonth() + 1)}-${z(quando.getDate())} ${z(quando.getHours())}:${z(quando.getMinutes())}:${z(quando.getSeconds())}`;
  const out = [`Calibracao;${canal};${nome};${un};${tipo === "ca" ? "CA 60 Hz (RMS)" : "valor estavel (media)"};${q}`,
    `Ponto;Referencia (${un});Media do bruto;RMS do bruto;Frequencia (Hz);Amostras;Calculado (${un});Residuo (${un})`];
  pontos.forEach((p, k) => { const r = aj.residuos[k]; out.push([k + 1, f(p.ref), f(p.media), f(p.rms_ca), f(p.freq), p.n, f(p.ref + r), f(r)].join(";")); });
  out.push(`Angular anterior;${f(anterior[0])}`, `Linear anterior;${f(anterior[1])}`, `Angular novo;${f(aj.angular)}`, `Linear novo;${f(aj.linear)}`, `R2;${f(aj.r2)}`);
  for (const a of aj.avisos) out.push(`Aviso;${a}`);
  return out.join("\r\n") + "\r\n";
}
