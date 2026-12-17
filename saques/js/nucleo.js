// nucleo.js - nucleo do modulo SAQUES (Sistema de Aquisicao de Energia de Soldagem), sem DOM:
// calibracao (SAPV4.CNF), decodificacao do fluxo USB, alinhamento de quadro, arquivos .aqi/.aqm
// do SAP V4, medias/eficazes, cordoes e histogramas da transferencia metalica.
// Porte do pacote Python "saques" (repositorio resendepengmec-ai/SAQUES), conferido contra ele
// em testes/referencias.json. Roda no navegador, no Web Worker e no Node.

export const FS = 5000;                     // quadros/s do hardware (ripple de 360 Hz nos ensaios)
export const PALAVRAS = 8;                  // palavras int16 por quadro
export const CANAIS = ["U1", "I1", "Va1", "Vz1", "U2", "I2", "Va2", "Vz2"];
export const ORDEM_AQI = ["U1", "I1", "Vz1", "Va1", "U2", "I2", "Vz2", "Va2"];   // ordem no .aqi
export const UNIDADE = { U: "V", I: "A", Va: "m/min", Vz: "l/min" };
export const unidade = (c) => UNIDADE[c.replace(/[12]$/, "")];

// ---------------------------------------------------------------- calibracao
// Padroes do executavel original (quando a chave nao existe no .CNF).
export const CAL_PADRAO = Object.freeze({
  AngularU1: 0.0030518509, LinearU1: 0, AngularI1: 0.0183111056, LinearI1: 0,
  AngularVz1: 0.0030518509, LinearVz1: 10, AngularVa1: 4.577706569, LinearVa1: 15,
  AngularVaP1: 0.012, AngularQz1: 3.33333333e-6, AngularTa1: 0.0002, AngularQm1: 0.002,
  AngularU2: 0.0030518509, LinearU2: 0, AngularI2: 0.0183111056, LinearI2: 0,
  AngularVz2: 0.0030518509, LinearVz2: 10, AngularVa2: 4.577706569, LinearVa2: 15,
  AngularVaP2: 0.012, AngularQz2: 3.33333333e-6, AngularTa2: 0.0002, AngularQm2: 0.002,
  AngularUbat: 0.058823529, LinearUbat: 7.5,
  A2Vz1: 0, A3Vz1: 0, A4Vz1: 0, A2Vz2: 0, A3Vz2: 0, A4Vz2: 0, OffSet: 0,
  U1min: 2, I1min: 2, Va1min: 0.2, Vz1min: 0.2, U2min: 2, I2min: 2, Va2min: 0.2, Vz2min: 0.2,
  IarcoMin: 20, UbatMin: 11.8, TipoSensorVazao: 0,
});

// "0,00301", ",0173", "5,59517E-4" -> numero
export function numeroCNF(s) {
  let t = String(s).trim().replace(/\s+/g, "").replace(",", ".");
  if (t.startsWith(".")) t = "0" + t;
  if (t.startsWith("-.")) t = "-0" + t.slice(1);
  return t === "" ? NaN : Number(t);
}

// Texto do SAPV4.CNF (secoes [Calibracao], [Minimos], [Config]); chaves sem diferenca de maiusculas.
export function lerCNF(texto) {
  const v = { ...CAL_PADRAO }, chaves = new Map(Object.keys(CAL_PADRAO).map((k) => [k.toLowerCase(), k]));
  let lidas = 0;
  for (const linha of String(texto).split(/\r?\n/)) {
    const m = /^\s*([^=;#[\]]+?)\s*=\s*(.*?)\s*$/.exec(linha);
    if (!m) continue;
    const k = chaves.get(m[1].toLowerCase()), x = numeroCNF(m[2]);
    if (k && Number.isFinite(x)) { v[k] = x; lidas++; }
  }
  return { v, lidas };
}

// ---------------------------------------------------------------- fluxo USB
// Quadro: w0 U1, w1 I1, w2 Vz1, w3 (byte baixo Va1, alto Va2), w4 U2, w5 I2, w6 Vz2,
// w7 estado (bits 6..13 bateria; bits 14 e 15 trens de pulsos). Valor = bruto*Angular + Linear;
// abaixo do minimo do .CNF vira zero. desloc: palavra onde comeca o primeiro quadro.
const f32 = Math.fround;
function vazao(x, c, n) {
  const a = c[`AngularVz${n}`], b = c[`LinearVz${n}`];
  if (!c.TipoSensorVazao) return x * a + b;
  return ((((c[`A4Vz${n}`] * x + c[`A3Vz${n}`]) * x + c[`A2Vz${n}`]) * x + a) * x) + b;
}
export function decodificar(w, c, desloc = 0, inicio = 0, fim = null) {
  const n = Math.floor(((fim ?? w.length) - inicio - desloc) / PALAVRAS);
  const s = {}; for (const k of CANAIS) s[k] = new Float32Array(Math.max(n, 0));
  const bat = new Uint8Array(Math.max(n, 0));
  const mn = (v, k) => (Math.abs(v) < c[k + "min"] ? 0 : v), mp = (v, k) => (v < c[k + "min"] ? 0 : v);
  for (let q = 0, p = inicio + desloc; q < n; q++, p += PALAVRAS) {
    const va = w[p + 3] & 0xffff, st = w[p + 7] & 0xffff;
    s.U1[q] = mn(f32(w[p] * c.AngularU1 + c.LinearU1), "U1");
    s.I1[q] = mn(f32(w[p + 1] * c.AngularI1 + c.LinearI1), "I1");
    s.Vz1[q] = mp(f32(vazao(w[p + 2], c, 1)), "Vz1");
    s.Va1[q] = mp(f32((va & 0xff) * c.AngularVa1 + c.LinearVa1), "Va1");
    s.U2[q] = mn(f32(w[p + 4] * c.AngularU2 + c.LinearU2), "U2");
    s.I2[q] = mn(f32(w[p + 5] * c.AngularI2 + c.LinearI2), "I2");
    s.Vz2[q] = mp(f32(vazao(w[p + 6], c, 2)), "Vz2");
    s.Va2[q] = mp(f32((va >> 8) * c.AngularVa2 + c.LinearVa2), "Va2");
    bat[q] = (st & 0x3fff) >> 6;
  }
  return { sig: s, bat, n: Math.max(n, 0) };
}

export function mediana(a) {
  if (!a.length) return NaN;
  const b = Float64Array.from(a).sort(), m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}
export const tensaoBateria = (bat, c) => mediana(bat) * c.AngularUbat + c.LinearUbat;

// Inverso de decodificar (simulador e testes). ubat: tensao da bateria [V].
export function codificar(s, c, ubat = 12.6) {
  const n = s.U1.length, w = new Int16Array(n * PALAVRAS);
  const lin = (x, k) => Math.round((x - c["Linear" + k]) / c["Angular" + k]);
  const sat = (v) => Math.max(-32768, Math.min(32767, v)), byte = (v) => Math.max(0, Math.min(255, v));
  const braw = byte(Math.round((ubat - c.LinearUbat) / c.AngularUbat));
  for (let q = 0; q < n; q++) {
    const p = q * PALAVRAS;
    w[p] = sat(lin(s.U1[q], "U1")); w[p + 1] = sat(lin(s.I1[q], "I1")); w[p + 2] = sat(lin(s.Vz1[q], "Vz1"));
    w[p + 3] = byte(lin(s.Va1[q], "Va1")) | (byte(lin(s.Va2[q], "Va2")) << 8);
    w[p + 4] = sat(lin(s.U2[q], "U2")); w[p + 5] = sat(lin(s.I2[q], "I2")); w[p + 6] = sat(lin(s.Vz2[q], "Vz2"));
    w[p + 7] = braw << 6;
  }
  return w;
}

// Deslocamento do inicio de quadro (0..7) num bloco de palavras e confianca (0..1).
// Coluna de estado (w7): 6 bits baixos sem uso, bateria quase constante e plausivel (9 a 15 V).
// Heuristica conferida com o simulador; ainda nao validada com o hardware no navegador.
export function alinhamento(w, c, inicio = 0, fim = null) {
  const total = (fim ?? w.length) - inicio, n = Math.floor((total - PALAVRAS) / PALAVRAS);
  if (n < 16) return { desloc: 0, conf: 0 };
  const notas = [];
  const bat = new Float64Array(n);
  for (let d = 0; d < PALAVRAS; d++) {
    let baixos = 0;
    for (let q = 0; q < n; q++) {
      const st = w[inicio + d + 7 + q * PALAVRAS] & 0xffff;
      if (st & 0x3f) baixos++;
      bat[q] = (st & 0x3fff) >> 6;
    }
    const med = Math.floor(mediana(bat));
    let disp = 0; for (let q = 0; q < n; q++) if (Math.abs(bat[q] - med) > 2) disp++;
    const volts = med * c.AngularUbat + c.LinearUbat;
    notas.push(baixos / n + disp / n + (volts >= 9 && volts <= 15 ? 0 : 1));
  }
  let melhor = 0; for (let d = 1; d < PALAVRAS; d++) if (notas[d] < notas[melhor]) melhor = d;
  const outros = Math.min(...notas.filter((_, d) => d !== melhor));
  return { desloc: melhor, conf: Math.max(0, Math.min(1, outros - notas[melhor])) };
}

// ---------------------------------------------------------------- arquivos do SAP V4
// .aqi: +0 int32 indicador (1 = tabela de 10 linhas; 0 = legado de 8), +4 int32 N, +8 bloco
// "Informacoes" (2428 bytes), +2436 float32 planar: 8 blocos de N valores na ORDEM_AQI; fs = 5000 Hz.
export const CAB_AQI = 2436, TAM_INFO = 2428;
export const LINHAS_INFO = ["cabecalho", "Processo", "Vel. arame de ref. (m/min)", "Material do arame",
  "Diâmetro do arame (mm)", "Densidade do arame (g/m)", "Preço do arame (R$/kg)",
  "Tipo de gás", "Vazão de ref. (l/min)", "Preço do gás (R$/m³)"];
const LINHAS_LEGADO = [...LINHAS_INFO.slice(0, 6), ...LINHAS_INFO.slice(7, 9)];

// Windows-1252 <-> texto (so a faixa usada nos campos do SAP V4)
const CP1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";
const deCP = (b) => { let s = ""; for (const x of b) s += x >= 0x80 && x < 0xa0 ? CP1252[x - 0x80] : String.fromCharCode(x); return s; };
function paraCP(s, max) {
  const out = [];
  for (const ch of String(s)) {
    if (out.length >= max) break;
    const k = ch.charCodeAt(0), j = CP1252.indexOf(ch);
    out.push(j >= 0 ? 0x80 + j : k < 256 ? k : 0x3f);
  }
  return Uint8Array.from(out);
}
const cstr = (b) => { const z = b.indexOf(0); return deCP(z < 0 ? b : b.subarray(0, z)); };

export function lerInfo(blk, indicador) {
  const dv = new DataView(blk.buffer, blk.byteOffset, blk.byteLength);
  const memo = (off, n) => { n = Math.max(0, Math.min(n, 400)); return n > 1 ? deCP(blk.subarray(off + 1, off + n)) : ""; };
  const linhas = indicador === 1 ? LINHAS_INFO : LINHAS_LEGADO;
  const out = { obs: [memo(8, dv.getInt32(0, true)), memo(418, dv.getInt32(4, true))] };
  for (const [k, base] of [[1, 828], [2, 1628]]) {
    out["fonte" + k] = {};
    linhas.forEach((nome, r) => { out["fonte" + k][nome] = cstr(blk.subarray(base + 40 * r, base + 40 * r + 40)); });
  }
  return out;
}
export function montarInfo(info = {}) {
  const blk = new Uint8Array(TAM_INFO), dv = new DataView(blk.buffer);
  [[0, 8], [4, 418]].forEach(([offN, offT], k) => {
    const t = paraCP((info.obs || [])[k] || "", 399);
    dv.setInt32(offN, t.length ? t.length + 1 : 0, true); blk.set(t, offT + 1);
  });
  for (const [k, base] of [[1, 828], [2, 1628]]) {
    const col = info["fonte" + k] || {};
    LINHAS_INFO.forEach((nome, r) => blk.set(paraCP(col[nome] ?? "", 39), base + 40 * r));
  }
  return blk;
}

export function lerAQI(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < CAB_AQI) throw new Error("arquivo .aqi muito curto.");
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const indicador = dv.getInt32(0, true), N = dv.getUint32(4, true);
  if (!N || b.length < CAB_AQI + N * 32) throw new Error(`o cabeçalho indica ${N} amostras, mas o arquivo tem ${b.length} bytes.`);
  const sig = {};
  ORDEM_AQI.forEach((c, k) => {
    const a = new Float32Array(N), o = CAB_AQI + 4 * N * k;
    for (let i = 0; i < N; i++) a[i] = dv.getFloat32(o + 4 * i, true);
    sig[c] = a;
  });
  return { sig, N, indicador, info: lerInfo(b.subarray(8, 8 + TAM_INFO), indicador), cab: b.slice(0, CAB_AQI) };
}

export function gravarAQI(sig, info) {
  const N = sig.U1.length, b = new Uint8Array(CAB_AQI + N * 32), dv = new DataView(b.buffer);
  dv.setInt32(0, 1, true); dv.setUint32(4, N, true); b.set(montarInfo(info), 8);
  ORDEM_AQI.forEach((c, k) => { const o = CAB_AQI + 4 * N * k, a = sig[c]; for (let i = 0; i < N; i++) dv.setFloat32(o + 4 * i, a[i], true); });
  return b;
}

// .aqm (medias): +8 N, +12 amostras/s, +22 bloco "Informacoes", +2450 vetores float32.
// 21 vetores (atual): [0] reservado, [1..8] fonte 1 (U, I, P, Qm, tsa, Vz, Va, QmA), [9..16] fonte 2,
// [17..20] Ue1, Ie1, Ue2, Ie2. 19 vetores (legado, hipotese): sem os eficazes.
export const CAB_AQM = 22 + TAM_INFO;
const VET_AQM = ["Um", "Im", "P", "Qm", "tsa", "Vz", "Va", "QmA"];
export function lerAQM(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < CAB_AQM + 4) throw new Error("arquivo .aqm muito curto.");
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const indicador = dv.getInt32(0, true), N = dv.getInt32(8, true), porS = dv.getInt32(12, true);
  const corpo = b.length - CAB_AQM;
  if (N <= 0 || corpo % (4 * N)) throw new Error(`arquivo .aqm inconsistente (N = ${N}, corpo = ${corpo} bytes).`);
  const k = corpo / (4 * N);
  if (k !== 21 && k !== 19) throw new Error(`.aqm com ${k} vetores não suportado.`);
  const vet = (j) => { const a = new Float64Array(N); for (let i = 0; i < N; i++) a[i] = dv.getFloat32(CAB_AQM + 4 * (j * N + i), true); return a; };
  const medias = {};
  for (const f of [1, 2]) {
    const ini = f === 1 ? 1 : k === 21 ? 9 : 11, m = {};
    VET_AQM.forEach((nome, j) => { m[nome] = vet(ini + j); });
    if (k === 21) { m.Ue = vet(17 + 2 * (f - 1)); m.Ie = vet(18 + 2 * (f - 1)); }
    else { m.Ue = m.Um.map(Math.abs); m.Ie = m.Im.map(Math.abs); }
    medias[f] = m;
  }
  const dt = 1 / (porS || 1);
  return { medias, N, dt, vetores: k, info: lerInfo(b.subarray(22, CAB_AQM), indicador) };
}

// ---------------------------------------------------------------- medias e eficazes
// Amostras de duracao dt (1 s ou 0,1 s) da fonte f entre os quadros c1 e c2 (inclusive).
// arame: {densidade [g/m], precoArame [R$/kg], precoGas [R$/m3]}.
export function mediasJanela(sig, f, dt = 1, iArco = 20, arame = {}, c1 = 0, c2 = null) {
  const u = sig["U" + f], i = sig["I" + f], va = sig["Va" + f], vz = sig["Vz" + f];
  const k = Math.max(1, Math.round(dt * FS)), fim = (c2 ?? u.length - 1) + 1, n = Math.floor((fim - c1) / k);
  const r = { t: new Float64Array(n) };
  for (const nome of ["Um", "Im", "Ue", "Ie", "Va", "Vz", "tsa", "P", "Qm", "TC", "QmA", "QzA", "TA", "TG"]) r[nome] = new Float64Array(n);
  const dens = arame.densidade ?? 8.88;
  let qmA = 0, qzA = 0;
  for (let j = 0; j < n; j++) {
    let su = 0, si = 0, su2 = 0, si2 = 0, sva = 0, svz = 0, arco = 0, sp = 0, sqm = 0;
    for (let q = c1 + j * k, e = q + k; q < e; q++) {
      const U = u[q], I = i[q], A = va[q];
      su += U; si += I; su2 += U * U; si2 += I * I; sva += A; svz += vz[q]; sp += U * I;
      if (Math.abs(I) >= iArco) { arco++; sqm += A; }
    }
    r.t[j] = j * dt; r.Um[j] = su / k; r.Im[j] = si / k; r.Ue[j] = Math.sqrt(su2 / k); r.Ie[j] = Math.sqrt(si2 / k);
    r.Va[j] = sva / k; r.Vz[j] = svz / k; r.tsa[j] = arco / FS; r.P[j] = sp / k / 1000;
    r.Qm[j] = sqm / FS / 60; r.TC[j] = r.Va[j] * 60 * dens / 1000;
    qmA += r.Qm[j]; qzA += svz / FS / 60; r.QmA[j] = qmA; r.QzA[j] = qzA;
    r.TA[j] = qmA * dens / 1000 * (arame.precoArame || 0); r.TG[j] = qzA / 1000 * (arame.precoGas || 0);
  }
  return r;
}

// Cordoes: comecam quando surge corrente media >= iMin e terminam na primeira amostra sem corrente.
// Medias ponderadas pelo tempo sob arco (tsa) de cada amostra.
export function cordoes(m, iMin = 20) {
  const n = m.t.length, res = [], dtm = n > 1 ? m.t[1] - m.t[0] : 1;
  let ini = -1;
  for (let k = 0; k <= n; k++) {
    const on = k < n && Math.abs(m.Im[k]) >= iMin;
    if (on && ini < 0) ini = k;
    else if (!on && ini >= 0) {
      let sw = 0, im = 0, um = 0, ie = 0, ue = 0, p = 0, tsa = 0, qm = 0, e = 0;
      for (let j = ini; j < k; j++) {
        const w = Math.max(m.tsa[j], 1e-9);
        sw += w; im += w * m.Im[j]; um += w * m.Um[j]; ie += w * m.Ie[j] ** 2; ue += w * m.Ue[j] ** 2; p += w * m.P[j];
        tsa += m.tsa[j]; qm += m.Qm[j]; e += m.P[j] * dtm;
      }
      res.push({ n: res.length + 1, t0: m.t[ini], amostras: k - ini, Im: im / sw, Um: um / sw, Ie: Math.sqrt(ie / sw), Ue: Math.sqrt(ue / sw), P: p / sw, tsa, Qm: qm, E_kJ: e });
      ini = -1;
    }
  }
  return res;
}

// ---------------------------------------------------------------- transferencia metalica
// Um trecho so termina apos mais de 5 amostras (1 ms) do outro lado do limiar (SAP V4, 0x433B48).
export const RETENCAO = 5;
export function trechos(cond, n, ret = RETENCAO) {
  const ini = [], fim = [];
  let dentro = false;
  for (let q = 0; q < n; q++) {
    const v = cond(q);
    if (v && !dentro) {
      if (ini.length && q - fim[fim.length - 1] <= ret) fim.pop(); else ini.push(q);
      dentro = true;
    } else if (!v && dentro) { fim.push(q); dentro = false; }
  }
  if (dentro) fim.push(n);
  return { ini, fim };
}

export function estatistica(v) {
  const n = v.length;
  if (!n) return { n: 0, media: NaN, dp: NaN, cv: NaN };
  let s = 0; for (const x of v) s += x;
  const media = s / n;
  let q = 0; for (const x of v) q += (x - media) ** 2;
  const dp = n > 1 ? Math.sqrt(q / (n - 1)) : NaN;
  return { n, media, dp, cv: n > 1 && media ? 100 * dp / media : NaN };
}

// Classes de largura fixa (como o SAP V4): bordas multiplas da largura, do minimo ao maximo.
export function classes(v, larg) {
  if (!v.length) return { bordas: [0, larg], cont: [0] };
  let mn = Infinity, mx = -Infinity; for (const x of v) { if (x < mn) mn = x; if (x > mx) mx = x; }
  const lo = Math.floor(mn / larg) * larg, hi = Math.ceil(mx / larg + 1e-9) * larg + larg;
  const nb = Math.max(1, Math.round((hi - lo) / larg)), cont = new Array(nb).fill(0);
  for (const x of v) cont[Math.min(nb - 1, Math.floor((x - lo) / larg + 1e-9))]++;
  return { bordas: Array.from({ length: nb + 1 }, (_, j) => lo + j * larg), cont };
}

export const HIST = {
  T: ["Período de transferência", "ms", 1], Ta: ["Período de arco", "ms", 1], Tc: ["Período de curto-circuito", "ms", 0.2],
  Ip: ["Picos de corrente", "A", 5], Up: ["Picos de tensão", "V", 1],
  Ds: ["Derivada de subida da corrente", "A/ms", 5], Dd: ["Derivada de descida da corrente", "A/ms", 5],
};

// Histogramas da transferencia (manual SAP V4, item 2.2) entre os quadros c1 e c2 (inclusive).
// Limiares padrao: corrente = media de |I|; tensao baixa (arco x curto) = media de |U| - 5 V;
// tensao alta (picos) = media de |U| + 3 V. uLim informado vale para as duas tensoes.
export function histogramas(u, i, { uLim = null, iLim = null, dArame = 1.2, va = 0 } = {}, c1 = 0, c2 = null) {
  const fim = (c2 ?? u.length - 1) + 1, n = fim - c1, ms = 1000 / FS;
  const U = (q) => u[c1 + q], I = (q) => i[c1 + q];
  let su = 0, si = 0, sau = 0, sai = 0, su2 = 0, si2 = 0, sp = 0;
  for (let q = 0; q < n; q++) { const a = U(q), b = I(q); su += a; si += b; sau += Math.abs(a); sai += Math.abs(b); su2 += a * a; si2 += b * b; sp += a * b; }
  const um = sau / n, uBaixo = uLim ?? um - 5, uAlto = uLim ?? um + 3, iL = iLim ?? sai / n;
  const c = trechos((q) => U(q) < uBaixo, n);                // curtos
  const T = [], Tc = [], Ta = [];
  for (let k = 1; k < c.ini.length; k++) T.push((c.ini[k] - c.ini[k - 1]) * ms);
  for (let k = 0; k < c.ini.length; k++) Tc.push((c.fim[k] - c.ini[k]) * ms);
  for (let k = 0; k + 1 < c.ini.length; k++) Ta.push((c.ini[k + 1] - c.fim[k]) * ms);
  if (c.ini.length && c.ini[0] === 0) Tc.shift();             // trechos cortados nas bordas
  if (c.fim.length && c.fim[c.fim.length - 1] === n) Tc.pop();
  const pico = (f, a, b) => { let m = -Infinity; for (let q = a; q < b; q++) if (f(q) > m) m = f(q); return m; };
  const h = trechos((q) => U(q) >= uAlto, n), Up = h.ini.map((a, k) => pico(U, a, h.fim[k]));
  const p = trechos((q) => I(q) >= iL, n), Ip = p.ini.map((a, k) => pico(I, a, p.fim[k]));
  const Ds = [], Dd = [];
  p.ini.forEach((a, k) => {
    const lo = Math.max(a - 1, 0), hi = Math.min(p.fim[k], n - 1);
    if (hi <= lo) return;
    let mx = -Infinity, mn = Infinity;
    for (let q = lo; q < hi; q++) { const d = (I(q + 1) - I(q)) / ms; if (d > mx) mx = d; if (d < mn) mn = d; }
    Ds.push(mx); Dd.push(-mn);
  });
  const val = { T, Ta, Tc, Ip, Up, Ds, Dd }, out = {};
  for (const [k, [nome, un, larg]] of Object.entries(HIST)) out[k] = { nome, un, larg, v: val[k], ...estatistica(val[k]) };
  const geral = { Um: su / n, Ue: Math.sqrt(su2 / n), Im: si / n, Ie: Math.sqrt(si2 / n), P: sp / n, uLim: uBaixo, uAlto, iLim: iL };
  if (out.T.n && va > 0) {
    const area = Math.PI * dArame ** 2 / 4, vm = area * (va * 1000 / 60) * out.T.media / 1000;   // mm3 por gota
    geral.Vm = vm; geral.Dm = Math.cbrt(6 * vm / Math.PI);
  }
  return { ...out, geral };
}

// Exportacao no formato do manual do SAP V4 (item 6.8): tempo e 8 colunas, notacao 0,0000E+00.
const ORDEM_TXT = ["U1", "I1", "Va1", "Vz1", "U2", "I2", "Va2", "Vz2"];
const expo = (v) => { const [m, e] = v.toExponential(4).split("e"); const n = Number(e); return `${m.replace(".", ",")}E${n < 0 ? "-" : "+"}${String(Math.abs(n)).padStart(2, "0")}`; };
export function linhasTXT(sig, c1 = 0, c2 = null) {
  const fim = (c2 ?? sig.U1.length - 1) + 1, out = [];
  for (let q = c1; q < fim; q++) out.push([q / FS, ...ORDEM_TXT.map((c) => sig[c][q])].map(expo).join("\t"));
  return out;
}
