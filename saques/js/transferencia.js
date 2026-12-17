// transferencia.js - caracterizacao automatica do modo de transferencia metalica (MIG/MAG).
// Porte exato de saques/transferencia.py (aplicativo Windows): mesmos modos por janela e medidas
// com diferenca relativa de ate 1e-9 (testes/referencias.json). Percentil com interpolacao linear
// como o np.percentile; DP da corrente com ddof = 0; CV de Tc e Ta com ddof = 1.
// Classificador deterministico e explicavel; um rotulo errado e pior que "indeterminado".

export const MODOS = ["sem_arco", "ca", "pulsado", "curto_circuito", "misto", "sem_curto", "globular", "goticular", "indeterminado"];
export const NOMES = {
  sem_arco: "Sem arco", ca: "Corrente alternada", pulsado: "Pulsado", curto_circuito: "Curto-circuito", misto: "Misto",
  sem_curto: "Sem curto-circuito", globular: "Globular", goticular: "Goticular", indeterminado: "Indeterminado",
};
export const SEM_PREDOMINANCIA = "sem_predominancia";

// Limiares. Origem: fccMin (3 %) e a logica do limiar X: Resende (2007), UFMG. xDp depende de arame,
// gas e fonte e NAO tem valor padrao (null = nao calibrado). Os demais: escolha de prototipo,
// ajustada nos 11 ensaios de exemplo (sem prova de generalizacao). Iguais a Parametros no Python.
export const PARAMETROS = Object.freeze({
  fs: 5000, janela_s: 1.0, n_min: 1000, u_curto: 10.0, curto_min_amostras: 2, u_arco_min: 5.0, i_arco_min: 20.0,
  i_polaridade: 20.0, frac_ca: 0.05, razao_pulso: 2.0, f_pulso_min: 20.0, hist_baixa: 0.35, hist_alta: 0.65,
  reg_pulso_max: 10.0, reg_min_periodos: 6, assoc_antes_s: 0.003, assoc_depois_s: 0.001, assoc_curto: 0.5,
  fcc_min: 3.0, f_curto_misto: 1.0, ivcc_min_curtos: 10, predominancia: 70.0, x_dp: null,
});

export const LIMITES = [
  "Em pulsado e corrente alternada o rótulo descreve a forma de onda imposta pela fonte, não \"uma gota por pulso\".",
  "O sinal elétrico não mede diâmetro de gota nem distingue submodos: a confirmação exige filmagem de alta velocidade.",
  "Só vale para MIG/MAG. Marque \"outro processo\" para plasma, TIG e outros processos sem transferência de metal.",
  "Globular, goticular e misto não têm ensaio real entre os exemplos: só foram testados com sinais sintéticos.",
];

// formatacao igual ao f"{x:.Nf}" do Python (empate exato vai para o par), com virgula decimal
function fixo(x, d) {
  const m = x * 10 ** d, fl = Math.floor(m);
  if (m - fl === 0.5) return ((fl % 2 === 0 ? fl : fl + 1) / 10 ** d).toFixed(d);
  return x.toFixed(d);
}
export const br = (x, casas = 1) => (x === null || x === undefined || !Number.isFinite(x) ? "—" : fixo(x, casas).replace(".", ","));

function percentil(ordenado, q) {                 // np.percentile, metodo "linear"
  const n = ordenado.length, idx = (q / 100) * (n - 1), lo = Math.floor(idx), hi = Math.min(lo + 1, n - 1), t = idx - lo;
  const a = ordenado[lo], b = ordenado[hi];
  return t >= 0.5 ? b - (b - a) * (1 - t) : a + (b - a) * t;
}
function mediana(x) {
  const s = Float64Array.from(x).sort(), n = s.length, h = n >> 1;
  return n % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}
function media(x) { let s = 0; for (let k = 0; k < x.length; k++) s += x[k]; return s / x.length; }
function cv(x) {
  if (x.length < 2) return NaN;
  const m = media(x); let s = 0;
  for (let k = 0; k < x.length; k++) s += (x[k] - m) ** 2;
  return m > 0 ? Math.sqrt(s / (x.length - 1)) / m : NaN;
}

// trechos com |u| < limite e pelo menos `minimo` amostras seguidas (sem retencao)
function trechos(au, limite, minimo) {
  const b = [], e = [];
  let ini = -1;
  for (let k = 0; k <= au.length; k++) {
    const c = k < au.length && au[k] < limite;
    if (c && ini < 0) ini = k;
    else if (!c && ini >= 0) { if (k - ini >= minimo) { b.push(ini); e.push(k); } ini = -1; }
  }
  return [b, e];
}

// subidas de |i| acima de `alto` vindo de abaixo de `baixo`; antes do primeiro evento o estado e "baixo"
function subidas(a, baixo, alto) {
  const out = [];
  let est = -1, ant = -1;
  for (let k = 0; k < a.length; k++) {
    const ev = a[k] >= alto ? 1 : a[k] <= baixo ? -1 : 0;
    if (ev !== 0) est = ev;
    if (k === 0) ant = est;
    if (est === 1 && ant === -1) out.push(k);
    ant = est;
  }
  return out;
}

export function medidas(u, i, p = PARAMETROS) {
  const n = u.length, dur = n / p.fs, au = new Float64Array(n), ai = new Float64Array(n);
  for (let k = 0; k < n; k++) { au[k] = Math.abs(u[k]); ai[k] = Math.abs(i[k]); }
  const mU = media(au), mI = media(ai);
  let sq = 0; for (let k = 0; k < n; k++) sq += (ai[k] - mI) ** 2;
  const [b, e] = trechos(au, p.u_curto, p.curto_min_amostras);
  let emCurto = 0; for (let j = 0; j < b.length; j++) emCurto += e[j] - b[j];
  const ord = Float64Array.from(ai).sort(), p10 = percentil(ord, 10), p95 = percentil(ord, 95);
  const sub = subidas(ai, p10 + p.hist_baixa * (p95 - p10), p10 + p.hist_alta * (p95 - p10));
  const per = sub.slice(1).map((x, j) => x - sub[j]);
  let reg = NaN;
  if (per.length >= p.reg_min_periodos) reg = 100 * mediana(per.slice(1).map((x, j) => Math.abs(x - per[j]) / per[j]));
  let assoc = NaN;
  if (sub.length) {
    const acc = new Int32Array(n + 1);                 // acc[k] = amostras em curto antes de k
    const mask = new Uint8Array(n);
    for (let j = 0; j < b.length; j++) mask.fill(1, b[j], e[j]);
    for (let k = 0; k < n; k++) acc[k + 1] = acc[k] + mask[k];
    const antes = Math.round(p.assoc_antes_s * p.fs), depois = Math.round(p.assoc_depois_s * p.fs);
    let lig = 0;
    for (const s of sub) {
      const lo = Math.min(Math.max(s - antes, 0), n), hi = Math.min(Math.max(s + depois + 1, 0), n);
      if (acc[hi] - acc[lo] > 0) lig++;
    }
    assoc = lig / sub.length;
  }
  const tc = b.map((x, j) => (e[j] - x) / p.fs * 1000), ta = b.slice(1).map((x, j) => (x - e[j]) / p.fs * 1000);
  let neg = 0, pos = 0;
  for (let k = 0; k < n; k++) { if (i[k] < -p.i_polaridade) neg++; if (i[k] > p.i_polaridade) pos++; }
  return {
    n, u_med: mU, i_med: mI, fcc: 100 * emCurto / n, f_curto: b.length / dur,
    dp_i: mI > 0 ? 100 * Math.sqrt(sq / n) / mI : NaN, frac_neg: neg / n, frac_pos: pos / n,
    razao_i: p95 / Math.max(p10, 1), f_pulso: sub.length / dur, reg_pulso: reg, assoc,
    n_curtos: b.length, cv_tc: cv(tc), cv_ta: cv(ta), ivcc: NaN,
  };
}

export function classificar(u, i, p = PARAMETROS) {
  if (u.length !== i.length) throw new Error("u e i com tamanhos diferentes");
  const r = (modo, motivo, medidas) => ({ modo, motivo, medidas, t0: 0, t1: 0 });
  if (u.length < p.n_min) return r("indeterminado", `Indeterminado: janela curta (${u.length} amostras, mínimo ${p.n_min})`, { n: u.length });
  for (let k = 0; k < u.length; k++) {
    if (!Number.isFinite(u[k]) || !Number.isFinite(i[k])) return r("indeterminado", "Indeterminado: a janela tem valores inválidos (NaN ou infinito)", { n: u.length });
  }
  const m = medidas(u, i, p), pct = (x) => br(100 * x, 0);
  if (m.u_med < p.u_arco_min || m.i_med < p.i_arco_min) {
    return r("sem_arco", `Sem arco: média de |U| ${br(m.u_med)} V, média de |I| ${br(m.i_med)} A (mínimos ${br(p.u_arco_min, 0)} V e ${br(p.i_arco_min, 0)} A)`, m);
  }
  if (Math.min(m.frac_neg, m.frac_pos) > p.frac_ca) {
    return r("ca", `Corrente alternada: ${pct(m.frac_neg)}% das amostras abaixo de −${br(p.i_polaridade, 0)} A e ${pct(m.frac_pos)}% acima de +${br(p.i_polaridade, 0)} A (> ${pct(p.frac_ca)}%)`, m);
  }
  if (m.razao_i >= p.razao_pulso && m.f_pulso >= p.f_pulso_min && m.assoc < p.assoc_curto && m.reg_pulso < p.reg_pulso_max) {
    return r("pulsado", `Pulsado: P95/P10 da corrente ${br(m.razao_i, 2)} (≥ ${br(p.razao_pulso, 0)}), ${br(m.f_pulso)} pulsos/s, variação local do período ${br(m.reg_pulso)}% (< ${br(p.reg_pulso_max, 0)}%), ${pct(m.assoc)}% dos pulsos ligados a curto`, m);
  }
  if (m.fcc > p.fcc_min && m.assoc >= p.assoc_curto) {
    if (m.n_curtos >= p.ivcc_min_curtos) m.ivcc = m.cv_tc + m.cv_ta;
    return r("curto_circuito", `Curto-circuito: Fcc ${br(m.fcc)}% (> ${br(p.fcc_min, 0)}%), ${br(m.f_curto, 0)} curtos/s, ${pct(m.assoc)}% dos picos ligados a curto`, m);
  }
  if (m.f_curto >= p.f_curto_misto) {
    return r("misto", `Misto: ${br(m.f_curto)} curtos/s (≥ ${br(p.f_curto_misto, 0)}), mas Fcc ${br(m.fcc)}% ou ${Number.isFinite(m.assoc) ? pct(m.assoc) : "—"}% de picos ligados a curto não confirmam curto-circuito`, m);
  }
  if (m.razao_i >= p.razao_pulso) {
    return r("indeterminado", `Indeterminado: corrente variável (P95/P10 ${br(m.razao_i, 2)}) sem curtos nem pulsos regulares`, m);
  }
  if (p.x_dp === null || p.x_dp === undefined || !Number.isFinite(p.x_dp)) {
    return r("sem_curto", `Sem curto-circuito: Fcc ${br(m.fcc)}%, DP da corrente ${br(m.dp_i)}%. Globular ou goticular: exige calibração do limiar X`, m);
  }
  if (m.dp_i > p.x_dp) return r("globular", `Globular: sem curtos, DP da corrente ${br(m.dp_i)}% (> X = ${br(p.x_dp)}%)`, m);
  if (m.dp_i <= p.x_dp) return r("goticular", `Goticular: sem curtos, DP da corrente ${br(m.dp_i)}% (≤ X = ${br(p.x_dp)}%)`, m);
  return r("indeterminado", "Indeterminado: DP da corrente indefinido", m);
}

// janelas consecutivas de janela_s (a ultima, incompleta, e descartada); percentual entre as janelas com arco
export function classificarEnsaio(u, i, p = PARAMETROS, t0 = 0) {
  const nj = Math.round(p.janela_s * p.fs), janelas = [];
  for (let k = 0; nj > 0 && (k + 1) * nj <= u.length; k++) {
    const r = classificar(u.subarray(k * nj, (k + 1) * nj), i.subarray(k * nj, (k + 1) * nj), p);
    r.t0 = t0 + k * nj / p.fs; r.t1 = r.t0 + nj / p.fs;
    janelas.push(r);
  }
  const arco = janelas.filter((r) => r.modo !== "sem_arco").map((r) => r.modo), percentual = {};
  if (arco.length) for (const md of MODOS) if (md !== "sem_arco") percentual[md] = 100 * arco.filter((x) => x === md).length / arco.length;
  let predominante;
  if (!janelas.length) predominante = "indeterminado";
  else if (!arco.length) predominante = "sem_arco";
  else {
    let top = null; for (const md in percentual) if (top === null || percentual[md] > percentual[top]) top = md;
    predominante = percentual[top] > p.predominancia ? top : SEM_PREDOMINANCIA;
  }
  return { janelas, percentual, com_arco: arco.length, predominante };
}

// trecho com arco: primeira a ultima amostra com |i| >= i_arco_min, sem margem_s em cada ponta; [ini, fim)
export function faixaArco(i, p = PARAMETROS, margem_s = 0.5) {
  let a = -1, z = -1;
  for (let k = 0; k < i.length; k++) if (Math.abs(i[k]) >= p.i_arco_min) { if (a < 0) a = k; z = k; }
  if (a < 0) return [0, 0];
  const m = Math.round(margem_s * p.fs), b0 = a + m, b1 = z + 1 - m;
  return b1 > b0 ? [b0, b1] : [0, 0];
}

export const nomeModo = (m) => (m === SEM_PREDOMINANCIA ? "Sem predominância" : NOMES[m] || m);

// CSV de uma linha por janela: separador ";", virgula decimal (como no aplicativo Windows)
export const COLUNAS_CSV = [["fcc", "Fcc (%)"], ["f_curto", "Curtos por s"], ["dp_i", "DP da corrente (%)"], ["frac_neg", "Fracao I < -20 A"],
  ["frac_pos", "Fracao I > +20 A"], ["razao_i", "P95/P10 de |I|"], ["f_pulso", "Pulsos por s"], ["reg_pulso", "Variacao local do periodo (%)"],
  ["assoc", "Pulsos ligados a curto"], ["ivcc", "IVcc"], ["u_med", "Media de |U| (V)"], ["i_med", "Media de |I| (A)"]];
export function csvJanelas(janelas, fonte = null) {
  const num = (x) => (Number.isFinite(x) ? String(Number(x.toPrecision(6))).replace(".", ",") : "");
  const linhas = [[...(fonte ? ["Fonte"] : []), "Inicio (s)", "Fim (s)", "Modo", ...COLUNAS_CSV.map((c) => c[1]), "Motivo"].join(";")];
  for (const r of janelas) {
    linhas.push([...(fonte ? [String(fonte)] : []), num(r.t0), num(r.t1), r.modo, ...COLUNAS_CSV.map(([k]) => num(r.medidas[k] ?? NaN)),
      '"' + r.motivo.replaceAll('"', "'") + '"'].join(";"));
  }
  return linhas;
}
