// analise.js - leitura do ensaio e analise da faixa util do modulo SAQUES. Roda no Web Worker
// (comum/js/trabalho.js?m=saques) ou na propria pagina. Sem DOM.
import { FS, CANAIS, lerAQI, lerAQM, decodificar, alinhamento, lerCNF, CAL_PADRAO, mediasJanela, cordoes, histogramas, estatistica, linhasTXT, PALAVRAS } from "./nucleo.js";
import { PARAMETROS, classificarEnsaio, csvJanelas, nomeModo } from "./transferencia.js";
import { sprintf } from "../../comum/js/formato.js";

// Mesma versão do aplicativo Windows (repositório SAQUES, saques/__init__.py): ver saques/CLAUDE.md.
export const VERSAO = "1.0.0-rc3";
export const RELEASE = `https://github.com/resendepengmec-ai/SAQUES/releases/download/v${VERSAO}/`;
export const NOTAS = `https://github.com/resendepengmec-ai/SAQUES/releases/tag/v${VERSAO}`;
export const LE_BYTES = true;             // o Worker entrega os bytes do arquivo
// proc1/proc2: "mig" (classificar a transferência) ou "outro" (plasma, TIG...: não classificar); xDp: limiar X sem padrão
export const PADRAO = { iArco: 20, dt: 1, dArame: 1.2, densidade: 8.88, vSold: null, uLim: null, iLim: null, proc1: "mig", proc2: "mig", xDp: null };

const TROCA = { "≥": ">=", "≤": "<=", "×": "x", "·": ".", "µ": "u", "³": "3", "²": "2", "−": "-", "–": "-", "—": "-" };
export const ascii = (s) => String(s).replace(/[≥≤×·µ³²−–—]/g, (c) => TROCA[c]).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]/g, "?");
const fx = (v, d) => (Number.isFinite(v) ? v.toFixed(d) : "");

// Fonte em uso: tensao e corrente medias (em modulo) acima de 2 V e 5 A no registro inteiro.
function fontesAtivas(sig) {
  return [1, 2].map((f) => {
    const u = sig["U" + f], i = sig["I" + f]; let su = 0, si = 0;
    for (let q = 0; q < u.length; q++) { su += Math.abs(u[q]); si += Math.abs(i[q]); }
    const um = su / u.length, im = si / u.length;
    return { f, um, im, ativa: um >= 2 && im >= 5 };
  });
}

// Faixa sugerida: do primeiro ao ultimo quadro com arco (|I| >= iArco) nas fontes em uso,
// sem 0,5 s em cada ponta (abertura e extincao do arco) quando o arco dura mais de 2 s.
function sugerir(sig, fontes, iArco, N) {
  let a = N, b = -1;
  for (const F of fontes.filter((x) => x.ativa)) {
    const i = sig["I" + F.f];
    for (let q = 0; q < N; q++) if (Math.abs(i[q]) >= iArco) { if (q < a) a = q; break; }
    for (let q = N - 1; q >= 0; q--) if (Math.abs(i[q]) >= iArco) { if (q > b) b = q; break; }
  }
  if (b < 0) return [0, N - 1];
  const m = Math.round(0.5 * FS);
  return b - a > 4 * FS ? [a + m, b - m] : [a, b];
}

// bytes: conteudo do arquivo; nome com a extensao (.aqi, .aqm ou .saqraw). p.cnf: texto do .CNF (so .saqraw)
export function prepararEnsaio(bytes, nome, p, log) {
  const ext = (/\.([a-z]+)$/i.exec(nome) || [])[1]?.toLowerCase();
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (ext === "aqm") {
    const M = lerAQM(b), t = Float64Array.from({ length: M.N }, (_, k) => k * M.dt);
    const fontes = [1, 2].map((f) => { const m = M.medias[f]; let su = 0, si = 0; for (let k = 0; k < M.N; k++) { su += Math.abs(m.Um[k]); si += Math.abs(m.Im[k]); } return { f, um: su / M.N, im: si / M.N, ativa: su / M.N >= 2 && si / M.N >= 5 }; });
    log.push(`${ascii(nome)}: medias (.aqm), ${M.N} amostras de ${fx(M.dt, 1)} s, ${M.vetores} vetores${M.vetores === 19 ? " (formato antigo: eficazes = |media|)" : ""}.`);
    return { tipo: "aqm", nome, N: M.N, t, dt: M.dt, medias: M.medias, info: M.info, fontes, sugestao: [0, M.N - 1] };
  }
  let sig, info, extra = "";
  if (ext === "saqraw") {                      // fluxo bruto do USB (int16 LE), gravado pelo diagnostico
    const w = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.byteLength & ~1)));
    const cal = p.cnf ? lerCNF(p.cnf).v : { ...CAL_PADRAO }, a = alinhamento(w, cal, 0, Math.min(w.length, 80000));
    ({ sig } = decodificar(w, cal, a.desloc)); info = {};
    extra = `, fluxo bruto: deslocamento ${a.desloc}, confianca ${fx(a.conf, 2)}`;
  } else if (ext === "aqi" || !ext) {
    ({ sig, info } = lerAQI(b));
  } else throw new Error(`extensão .${ext} não reconhecida (use .aqi, .aqm ou .saqraw).`);
  const N = sig.U1.length;
  if (N < 2 * PALAVRAS) throw new Error("registro curto demais.");
  const fontes = fontesAtivas(sig);
  log.push(`${ascii(nome)}: ${N} quadros (${fx(N / FS, 2)} s a ${FS} Hz)${extra}; fontes em uso: ${fontes.filter((x) => x.ativa).map((x) => x.f).join(" e ") || "nenhuma"}.`);
  return { tipo: "aqi", nome, N, t: Float64Array.from({ length: N }, (_, k) => k / FS), sig, info, fontes, sugestao: sugerir(sig, fontes, p.iArco ?? 20, N) };
}

// Resultados de uma fonte numa faixa de quadros [c1, c2]
function analisarFonte(E, f, c1, c2, p) {
  const s = E.sig, n = c2 - c1 + 1, u = s["U" + f], i = s["I" + f], va = s["Va" + f], vz = s["Vz" + f];
  const h = histogramas(u, i, { uLim: p.uLim, iLim: p.iLim, dArame: p.dArame }, c1, c2);
  let arco = 0, sva = 0, svz = 0, qm = 0;
  for (let q = c1; q <= c2; q++) { sva += va[q]; svz += vz[q]; if (Math.abs(i[q]) >= p.iArco) { arco++; qm += va[q]; } }
  const g = h.geral, Va = sva / n, Vz = svz / n, tsa = arco / FS, Qm = qm / FS / 60;
  if (h.T.n && Va > 0) { const area = Math.PI * p.dArame ** 2 / 4, vm = area * (Va * 1000 / 60) * h.T.media / 1000; g.Vm = vm; g.Dm = Math.cbrt(6 * vm / Math.PI); }
  const P = g.P / 1000, dur = n / FS;
  const res = {
    f, dur, Um: g.Um, Ue: g.Ue, Im: g.Im, Ie: g.Ie, P, Pui: g.Um * g.Im / 1000, E: g.P * dur / 1000, tsa, Va, Vz,
    Qm, massa: Qm * p.densidade, TC: Va * 60 * p.densidade / 1000, Hl: p.vSold > 0 ? P * 60 / (p.vSold * 10) : NaN,
    Vm: g.Vm, Dm: g.Dm, uLim: g.uLim, uAlto: g.uAlto, iLim: g.iLim,
  };
  const hist = {};
  for (const k of ["T", "Ta", "Tc", "Ip", "Up", "Ds", "Dd"]) hist[k] = h[k];
  const m = mediasJanela(s, f, p.dt, p.iArco, { densidade: p.densidade }, c1, c2);
  for (let j = 0; j < m.t.length; j++) m.t[j] += E.t[c1];          // tempo do registro
  // caracterização da transferência (janelas de 1 s); Vm e Dm só valem em curto-circuito
  let transf = null;
  if ((p["proc" + f] ?? "mig") !== "outro") {
    transf = classificarEnsaio(u.subarray(c1, c2 + 1), i.subarray(c1, c2 + 1), { ...PARAMETROS, x_dp: p.xDp ?? null }, E.t[c1]);
    if (transf.predominante !== "curto_circuito") { res.Vm = NaN; res.Dm = NaN; }
  }
  return { f, res, hist, medias: m, cord: cordoes(m, p.iArco), transf };
}

// Quadro de resultados: [chave, rotulo, unidade, casas]
export const GRANDEZAS = [
  ["Um", "Tensão média", "V", 2], ["Ue", "Tensão eficaz", "V", 2], ["Im", "Corrente média", "A", 1], ["Ie", "Corrente eficaz", "A", 1],
  ["P", "Potência média (média de u·i)", "kW", 3], ["Pui", "Um × Im", "kW", 3], ["E", "Energia do arco na faixa", "kJ", 2],
  ["Hl", "Energia por comprimento (sem rendimento térmico)", "kJ/mm", 3], ["tsa", "Tempo sob arco", "s", 2],
  ["Va", "Velocidade média do arame", "m/min", 2], ["Vz", "Vazão média de gás", "l/min", 1], ["Qm", "Arame consumido", "m", 3],
  ["massa", "Massa de arame", "g", 2], ["TC", "Taxa de consumo de arame", "kg/h", 3], ["Vm", "Volume médio da gota", "mm³", 3], ["Dm", "Diâmetro médio da gota", "mm", 3],
];
const CSV_RES = GRANDEZAS.map(([k, , un]) => `${ascii(k)}[${ascii(un)}]`);

export const cabResultados = () => ["arquivo", "fonte", "t0[s]", "t1[s]", ...CSV_RES, "T_n", "T[ms]", "T_DP[ms]", "Tc[ms]", "Ta[ms]", "Ip[A]", "Up[V]", "limiar_U[V]", "limiar_I[A]", "transferencia"].join(";");

export function analisarFaixa(E, c1, c2, rotulo, p, op, log) {
  if (!(c2 > c1)) throw new Error("faixa vazia.");
  const arquivos = {}, fontes = [];
  const t0 = E.t[c1], t1 = E.t[c2];
  log.push("", sprintf("%s: faixa %.3f s a %.3f s (%d amostras)", ascii(rotulo), t0, t1, c2 - c1 + 1));
  const sel = E.fontes.filter((x) => (p.fontes || [1, 2]).includes(x.f));
  if (!sel.length) throw new Error("escolha pelo menos uma fonte.");
  if (E.tipo === "aqm") {
    for (const F of sel) {
      const m = E.medias[F.f], n = c2 - c1 + 1, med = (k) => { let s = 0; for (let j = c1; j <= c2; j++) s += m[k][j]; return s / n; };
      let ue = 0, ie = 0, tsa = 0, qm = 0; for (let j = c1; j <= c2; j++) { ue += m.Ue[j] ** 2; ie += m.Ie[j] ** 2; tsa += m.tsa[j]; qm += m.Qm[j]; }
      const res = { f: F.f, dur: n * E.dt, Um: med("Um"), Ue: Math.sqrt(ue / n), Im: med("Im"), Ie: Math.sqrt(ie / n), P: med("P"), Va: med("Va"), Vz: med("Vz"), tsa, Qm: qm, massa: qm * p.densidade };
      res.Pui = res.Um * res.Im / 1000; res.E = res.P * res.dur; res.TC = res.Va * 60 * p.densidade / 1000; res.Hl = p.vSold > 0 ? res.P * 60 / (p.vSold * 10) : NaN;
      const ms = { t: E.t.slice(c1, c2 + 1) }; for (const k of Object.keys(m)) ms[k] = m[k].slice(c1, c2 + 1);
      fontes.push({ f: F.f, res, hist: null, medias: ms, cord: cordoes(ms, p.iArco) });
      log.push(sprintf("  Fonte %d (medias): Um %.2f V | Im %.1f A | P %.3f kW | tsa %.1f s | arame %.3f m", F.f, res.Um, res.Im, res.P, res.tsa, res.Qm));
    }
  } else {
    for (const F of sel) {
      const r = analisarFonte(E, F.f, c1, c2, p), x = r.res, h = r.hist;
      // sinais da faixa para as figuras (copias: o ensaio inteiro fica no Worker)
      r.inst = {}; for (const c of ["U", "I", "Va", "Vz"]) r.inst[c] = E.sig[c + F.f].slice(c1, c2 + 1);
      fontes.push(r);
      log.push(sprintf("  Fonte %d: Um %.2f V | Ue %.2f V | Im %.1f A | Ie %.1f A | P %.3f kW | E %.2f kJ | tsa %.2f s", F.f, x.Um, x.Ue, x.Im, x.Ie, x.P, x.E, x.tsa));
      log.push(sprintf("    limiares: U %.2f V (curto) e %.2f V (picos), I %.1f A | T: n %d, media %s ms, DP %s ms | Tc %s ms | Ip %s A",
        x.uLim, x.uAlto, x.iLim, h.T.n, fx(h.T.media, 2), fx(h.T.dp, 2), fx(h.Tc.media, 2), fx(h.Ip.media, 1)));
      arquivos[`fonte${F.f}_histogramas.csv`] = ["grandeza;unidade;n;media;DP;CV[%];largura_classe", ...Object.entries(h).map(([k, v]) => `${k};${ascii(v.un)};${v.n};${fx(v.media, 4)};${fx(v.dp, 4)};${fx(v.cv, 2)};${v.larg}`)];
      arquivos[`fonte${F.f}_eventos.csv`] = linhasEventos(h);
      if (r.transf) {
        const T = r.transf, pct = T.percentual[T.predominante];
        arquivos[`fonte${F.f}_transferencia.csv`] = csvJanelas(T.janelas, F.f).map(ascii);
        log.push(ascii(`    transferencia: ${nomeModo(T.predominante)}${pct !== undefined ? ` (${fx(pct, 0)}% de ${T.com_arco} janelas com arco)` : ""}`));
      } else log.push("    transferencia: nao classificada (outro processo)");
    }
  }
  for (const r of fontes) {
    const m = r.medias, cols = ["t", "Um", "Ue", "Im", "Ie", "P", "Va", "Vz", "tsa", "Qm"].filter((k) => m[k]);
    arquivos[`fonte${r.f}_medias.csv`] = [cols.map((k) => k + ({ t: "[s]", Um: "[V]", Ue: "[V]", Im: "[A]", Ie: "[A]", P: "[kW]", Va: "[m/min]", Vz: "[l/min]", tsa: "[s]", Qm: "[m]" })[k]).join(";"),
      ...Array.from({ length: m.t.length }, (_, j) => cols.map((k) => fx(m[k][j], k === "t" ? 2 : 4)).join(";"))];
    if (r.cord.length) arquivos[`fonte${r.f}_cordoes.csv`] = ["cordao;t0[s];amostras;Um[V];Ue[V];Im[A];Ie[A];P[kW];tsa[s];Qm[m];E[kJ]",
      ...r.cord.map((c) => [c.n, fx(c.t0, 2), c.amostras, fx(c.Um, 2), fx(c.Ue, 2), fx(c.Im, 1), fx(c.Ie, 1), fx(c.P, 3), fx(c.tsa, 2), fx(c.Qm, 3), fx(c.E_kJ, 2)].join(";"))];
  }
  if (op.txt && E.tipo === "aqi") arquivos["instantaneos.txt"] = linhasTXT(E.sig, c1, c2);
  const linhas = fontes.map((r) => {
    const x = r.res, h = r.hist;
    return [ascii(rotulo), r.f, fx(t0, 4), fx(t1, 4), ...GRANDEZAS.map(([k, , , d]) => fx(x[k], d + 1)),
      h ? h.T.n : "", fx(h?.T.media, 3), fx(h?.T.dp, 3), fx(h?.Tc.media, 3), fx(h?.Ta.media, 3), fx(h?.Ip.media, 2), fx(h?.Up.media, 2), fx(x.uLim, 3), fx(x.iLim, 2),
      r.transf ? r.transf.predominante : ""].join(";");
  });
  return { tipo: E.tipo, t0, t1, n: c2 - c1 + 1, fontes, arquivos, linhas };
}

// Um evento por linha: periodo T, tempo de curto Tc e de arco Ta de cada transferencia
function linhasEventos(h) {
  const n = Math.max(h.T.v.length, h.Tc.v.length, h.Ta.v.length, h.Ip.v.length), out = ["k;T[ms];Tc[ms];Ta[ms];Ip[A]"];
  for (let k = 0; k < n; k++) out.push([k + 1, fx(h.T.v[k], 2), fx(h.Tc.v[k], 2), fx(h.Ta.v[k], 2), fx(h.Ip.v[k], 1)].join(";"));
  return out;
}

export { estatistica, CANAIS };
