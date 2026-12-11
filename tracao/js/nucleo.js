// nucleo.js - ensaio de tracao: leitura do arquivo e calculos da curva tensao-deformacao.
// Sem DOM: roda no Web Worker e no Node (testes).
//
// Normas de referencia (definicoes das grandezas):
//   metais     ABNT NBR ISO 6892-1 (E por regressao, Rp pela paralela, ReH/ReL, Rm, Ag, Agt, A, At, Z)
//   polimeros  ISO 527-1 (Et pela corda entre 0,05 % e 0,25 %, sigma_y, sigma_m, sigma_b, deformacoes)
//   compositos ISO 527-4/-5 e ASTM D3039 (E pela corda entre 0,1 % e 0,3 %, resistencia, deformacao na falha)

// ---------------------------------------------------------------- leitura -----
// bytes (Uint8Array) ou texto. Arquivos do Tesc (Emic) vem em Windows-1252 e com caractere nulo.
export function decodificar(c) {
  if (typeof c === "string") return c;
  let t;
  try { t = new TextDecoder("utf-8", { fatal: true }).decode(c); }
  catch { t = new TextDecoder("windows-1252").decode(c); }
  return t;
}

const SEPS = [["\t", /\t/], [";", /;/], [",", /,/], [" ", /\s+/]];
function numeroDe(s, decVirg) {
  let x = s.trim();
  if (x === "") return NaN;
  if (decVirg) x = x.replace(/\./g, "").replace(",", ".");
  return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(x) ? Number(x) : NaN;
}
// separa e converte uma linha; devolve null se nao tiver ao menos 2 numeros
function linhaNum(l, sep, decVirg) {
  const p = l.trim().split(sep[1]).filter((x, i, a) => !(sep[0] !== " " && x.trim() === "" && i === a.length - 1));
  const v = p.map((x) => numeroDe(x, decVirg));
  return v.filter(Number.isFinite).length >= 2 && v.every(Number.isFinite) ? v : null;
}

// Le o texto: detecta separador e decimal, cabecalho (nomes e unidades) e colunas numericas.
export function lerTabela(conteudo) {
  const texto = decodificar(conteudo).replace(/\u0000/g, "");
  const linhas = texto.split(/\r\n|\n|\r/);
  const amostra = linhas.filter((l) => /\d/.test(l)).slice(0, 60);
  let melhor = null;
  for (const sep of SEPS) for (const decVirg of sep[0] === "," ? [false] : [false, true]) {
    let n = 0, nc = 0; const cont = {};
    for (const l of amostra) { const v = linhaNum(l, sep, decVirg); if (v) { n++; cont[v.length] = (cont[v.length] || 0) + 1; } }
    if (!n) continue;
    nc = Number(Object.keys(cont).sort((a, b) => cont[b] - cont[a])[0]);
    const nota = n * 10 + nc;
    if (!melhor || nota > melhor.nota) melhor = { sep, decVirg, nc, nota };
  }
  if (!melhor || melhor.nc < 2) throw new Error("nenhuma linha com 2 ou mais colunas numéricas.");
  const { sep, decVirg, nc } = melhor;
  const cols = Array.from({ length: nc }, () => []);
  let cab = null, ignoradas = 0, primeira = -1;
  linhas.forEach((l, i) => {
    if (!l.trim()) return;
    const v = linhaNum(l, sep, decVirg);
    if (v && v.length === nc) { if (primeira < 0) primeira = i; for (let k = 0; k < nc; k++) cols[k].push(v[k]); }
    else if (primeira < 0) cab = l; else ignoradas++;
  });
  let nomes = Array.from({ length: nc }, (_, k) => `coluna ${k + 1}`);
  if (cab) {
    const p = cab.trim().split(sep[0] === " " ? /\t|\s{2,}|;/ : sep[1]).map((x) => x.trim()).filter(Boolean);
    if (p.length === nc) nomes = p;
  }
  return { cols: cols.map((c) => Float64Array.from(c)), nomes, unidades: nomes.map(unidadeDe), sep: sep[0], decVirg, ignoradas, N: cols[0].length };
}
export function unidadeDe(nome) {
  const m = /[([]\s*([^)\]]+?)\s*[)\]]/.exec(nome || "");
  return m ? m[1].toLowerCase().replace(/\s/g, "") : "";
}
const semAcento = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// Papel de cada coluna pelo nome; sem nome reconhecido: ordem do Tesc (tempo, alongamento, forca)
export function adivinharColunas(nomes) {
  const n = nomes.map(semAcento), acha = (re, usados) => n.findIndex((x, i) => re.test(x) && !usados.includes(i));
  const u = [];
  const f = acha(/forc|force|carga|load/, u); if (f >= 0) u.push(f);
  const t = acha(/tempo|time|^t\b/, u); if (t >= 0) u.push(t);
  const a = acha(/deform|along|desloc|extens|strain|elong|displ|posic|travessa|curso/, u); if (a >= 0) u.push(a);
  const pad = nomes.length >= 3 ? { tempo: 0, along: 1, forca: 2 } : { tempo: -1, along: 0, forca: 1 };
  return { tempo: t >= 0 ? t : (f < 0 && a < 0 ? pad.tempo : -1), along: a >= 0 ? a : pad.along, forca: f >= 0 ? f : pad.forca };
}
// fator para N e para mm (ou para mm/mm, se a coluna ja for deformacao)
export const UN_FORCA = { n: 1, kn: 1000, kgf: 9.80665, lbf: 4.4482216152605, dan: 10 };
export const UN_ALONG = { mm: { k: 1, def: false }, m: { k: 1000, def: false }, um: { k: 1e-3, def: false }, "µm": { k: 1e-3, def: false }, in: { k: 25.4, def: false },
  "%": { k: 0.01, def: true }, "mm/mm": { k: 1, def: true }, "-": { k: 1, def: true } };
export function unidadeForca(u) { const k = (u || "").toLowerCase(); return k in UN_FORCA ? k : null; }
export function unidadeAlong(u) { const k = (u || "").toLowerCase(); return k in UN_ALONG ? k : null; }

// ------------------------------------------------------------- geometria -----
export function areaInicial(g) {
  if (g.forma === "circular") return Math.PI * g.d0 * g.d0 / 4;
  if (g.forma === "retangular") return g.a0 * g.b0;
  if (g.forma === "tubo") return Math.PI * (g.D0 * g.D0 - (g.D0 - 2 * g.a0) ** 2) / 4;
  return g.S0;
}
export function areaFinal(g) {
  if (g.forma === "circular") return g.du > 0 ? Math.PI * g.du * g.du / 4 : NaN;
  if (g.forma === "retangular") return g.au > 0 && g.bu > 0 ? g.au * g.bu : NaN;
  return g.Su > 0 ? g.Su : NaN;
}

// --------------------------------------------------------------- ajustes -----
export function regressao(x, y, a, b) {     // y = E x + c nos indices a..b (inclusivos)
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
  for (let i = a; i <= b; i++) { const u = x[i], v = y[i]; n++; sx += u; sy += v; sxx += u * u; sxy += u * v; syy += v * v; }
  const dx = sxx - sx * sx / n, dy = syy - sy * sy / n, dxy = sxy - sx * sy / n;
  const E = dxy / dx, c = (sy - E * sx) / n, r2 = dx > 0 && dy > 0 ? dxy * dxy / (dx * dy) : 0;
  return { E, c, r2, n };
}
// indices a..b do primeiro trecho com sigma entre lo e hi (subida ate o maximo)
function trechoEntre(s, i0, im, lo, hi) {
  let a = -1, b = -1;
  for (let i = i0; i <= im; i++) { if (a < 0 && s[i] >= lo) a = i; if (a >= 0 && s[i] <= hi) b = i; if (a >= 0 && s[i] > hi) break; }
  return a >= 0 && b > a ? [a, b] : null;
}
// Trecho elastico automatico: faixas de 25 % de sigma_m deslizando de 5 % a 75 %; vence a de maior
// inclinacao com R2 >= 0,995 (sem nenhuma, a de maior R2). Com travessa, o comeco da curva tem folga
// (garras assentando): a inclinacao cresce ate o trecho elastico; por isso o criterio e a maior inclinacao.
export function trechoElastico(e, s, i0, im) {
  const sm = s[im];
  let melhor = null, melhorR2 = null;
  for (let a = 0.05; a <= 0.75 + 1e-9; a += 0.025) {
    const t = trechoEntre(s, i0, im, a * sm, Math.min(a + 0.25, 0.95) * sm);
    if (!t || t[1] - t[0] + 1 < 5) continue;
    const r = { ...regressao(e, s, t[0], t[1]), a: t[0], b: t[1], lo: a, hi: Math.min(a + 0.25, 0.95) };
    if (!(r.E > 0)) continue;
    if (r.r2 >= 0.995 && (!melhor || r.E > melhor.E)) melhor = r;
    if (!melhorR2 || r.r2 > melhorR2.r2) melhorR2 = r;
  }
  return melhor || melhorR2;
}
// E pela corda entre as deformacoes e1 e e2 (interpolacao linear na curva)
export function valorEm(x, y, i0, i1, xv) {
  for (let i = i0; i < i1; i++) if ((x[i] - xv) * (x[i + 1] - xv) <= 0 && x[i + 1] !== x[i]) return y[i] + (y[i + 1] - y[i]) * (xv - x[i]) / (x[i + 1] - x[i]);
  return NaN;
}

// ------------------------------------------------------------- ruptura -----
// Ruptura detectada: o ponto antes da maior queda de forca entre duas amostras seguidas depois do
// maximo, se a queda (somada em ate 3 amostras) passa de 10 % de Fm; sem queda brusca, o fim do trecho.
// Serve para sugerir a barra final e para avisar; as contas usam a faixa que o operador marcou.
export function indiceRuptura(F, i0, i1) {
  let im = i0; for (let i = i0; i <= i1; i++) if (F[i] > F[im]) im = i;
  let k = -1, dmax = 0;
  for (let i = im; i < i1; i++) { const d = F[i] - F[i + 1]; if (d > dmax) { dmax = d; k = i; } }
  if (k < 0) return { i: i1, brusca: false, im };
  const total = F[k] - Math.min(F[k + 1], F[Math.min(k + 2, i1)], F[Math.min(k + 3, i1)]);
  return total > 0.1 * F[im] ? { i: k, brusca: true, im } : { i: i1, brusca: false, im };
}

// --------------------------------------------------------------- analise -----
// Entrada: F [N], x (alongamento [mm] ou deformacao [mm/mm]) nos indices i0..i1 (a faixa marcada pelo
// operador: todas as contas usam exatamente esses pontos; o ultimo ponto e a ruptura); g: geometria;
// q: {material, def (true: x ja e deformacao), base [mm], offset [-], folga (compensar), eMetodo, sInf, sSup, e1, e2, Eref [MPa]}
export function analisarCurva(F, x, i0, i1, g, q) {
  const S0 = areaInicial(g), av = [];
  if (!(S0 > 0)) throw new Error("área inicial S0 inválida.");
  const rup = indiceRuptura(F, i0, i1), n = i1 - i0 + 1;
  if (n < 10) throw new Error("menos de 10 pontos na faixa marcada: afaste as barras.");
  const s = new Float64Array(n), e = new Float64Array(n);
  for (let j = 0; j < n; j++) { s[j] = F[i0 + j] / S0; e[j] = q.def ? x[i0 + j] : x[i0 + j] / q.base; }
  const e00 = e[0]; for (let j = 0; j < n; j++) e[j] -= e00;          // deformacao a partir do inicio da faixa
  const im = rup.im - i0, sm = s[im];
  if (!(sm > 0)) throw new Error("força máxima não positiva: confira a coluna e o sinal da força.");
  // trecho elastico (regressao) - usado para E (metais), para a folga e para a referencia do offset
  let fit;
  if (q.eMetodo === "manual" && q.sSup > q.sInf) {
    const t = trechoEntre(s, 0, im, q.sInf, q.sSup);
    if (!t || t[1] - t[0] + 1 < 3) throw new Error(`menos de 3 pontos entre ${q.sInf} e ${q.sSup} MPa para calcular E.`);
    fit = { ...regressao(e, s, t[0], t[1]), a: t[0], b: t[1], lo: q.sInf / sm, hi: q.sSup / sm, manual: true };
  } else fit = trechoElastico(e, s, 0, im);
  if (!fit || !(fit.E > 0)) throw new Error("não foi possível achar um trecho linear na subida da curva.");
  // pontos depois da queda brusca dentro da faixa (barra final alem da ruptura): entram nas contas
  if (rup.brusca && rup.i < i1) av.push(`a faixa inclui ${i1 - rup.i} ponto(s) depois da queda brusca de força (a força caiu de ${(F[rup.i] / 1000).toFixed(2).replace(".", ",")} kN para ${(F[i1] / 1000).toFixed(2).replace(".", ",")} kN no fim da faixa). As contas usam a faixa marcada: se esses pontos são posteriores à ruptura, mova a barra final para a ruptura.`);
  if (fit.r2 < 0.99) av.push(`trecho linear pouco definido (R² = ${fit.r2.toFixed(4)}): confira E e Rp.`);
  // folga inicial (pe da curva): a origem passa para onde a reta elastica cruza sigma = 0
  const e0 = q.folga ? -fit.c / fit.E : 0;
  const ec = Float64Array.from(e, (v) => v - e0);
  // escorregamento na garra: queda de forca antes do fim do trecho elastico
  // (queda maior que 3 % da forca do momento e que 0,5 % de Fm, antes do fim do trecho elastico)
  for (let j = 1; j <= fit.b; j++) if (s[j - 1] - s[j] > Math.max(0.03 * s[j - 1], 0.005 * sm)) { av.push(`queda de força de ${(100 * (s[j - 1] - s[j]) / s[j - 1]).toFixed(1).replace(".", ",")} % antes do trecho elástico (σ = ${s[j - 1].toFixed(0)} MPa): possível escorregamento na garra.`); break; }
  // correcao da rigidez da maquina (opcional): troca a inclinacao aparente pelo E de referencia
  const Eap = fit.E, comRef = q.Eref > 0;
  const ef = comRef ? Float64Array.from(ec, (v, j) => v - s[j] / Eap + s[j] / q.Eref) : ec;
  const E = comRef ? q.Eref : Eap;
  // curva final: com folga compensada, o pe e trocado pela reta elastica desde a origem
  const j0 = q.folga ? fit.a : 0;
  const cE = [], cS = [];
  if (q.folga) { cE.push(0); cS.push(0); }
  for (let j = j0; j < n; j++) { if (q.folga && ef[j] < 0) continue; cE.push(ef[j]); cS.push(s[j]); }
  const CE = Float64Array.from(cE), CS = Float64Array.from(cS), m = CE.length;
  let km = 0; for (let k = 1; k < m; k++) if (CS[k] > CS[km]) km = k;
  // offset (Rp): primeira travessia de sigma = E (eps - p) depois do trecho elastico
  const rp = (p) => {
    let kIni = 0; while (kIni < m - 1 && CS[kIni] < s[fit.b]) kIni++;
    for (let k = Math.max(1, kIni); k < m; k++) {
      const g1 = CS[k - 1] - E * (CE[k - 1] - p), g2 = CS[k] - E * (CE[k] - p);
      if (g1 >= 0 && g2 < 0) { const f = g1 / (g1 - g2); return { s: CS[k - 1] + f * (CS[k] - CS[k - 1]), e: CE[k - 1] + f * (CE[k] - CE[k - 1]) }; }
    }
    return null;
  };
  // pico seguido de queda >= 1 % (escoamento descontinuo nos metais, antes de Fm; sigma_y nos polimeros,
  // que pode ser a propria tensao maxima)
  const pico = (desde, ate) => {
    for (let k = desde + 1; k < ate; k++) {
      if (!(CS[k] >= CS[k - 1] && CS[k] >= CS[k + 1])) continue;
      let mn = CS[k], j = k + 1;
      for (; j < m && CS[j] <= CS[k]; j++) mn = Math.min(mn, CS[j]);
      if (mn <= CS[k] * 0.99 && CS[k] >= 0.3 * sm) return { k, fim: Math.min(j, m - 1), min: mn };
    }
    return null;
  };
  let kEl = 0; while (kEl < m - 1 && CS[kEl] < s[fit.b]) kEl++;
  const R = { S0, Fm: F[rup.im], sm, n, fit, Eap, E, e0, comRef, ruptura: { i: i1, im: rup.im, brusca: rup.brusca, detectada: rup.i }, avisos: av,
    curva: { e: CE, s: CS }, km, ef: CE[m - 1], sf: CS[m - 1],
    medida: { e: Float64Array.from(e, (v, j) => v - e0 + (comRef ? s[j] / q.Eref - s[j] / Eap : 0)), s } };   // sem trocar o pe da curva
  // tenacidade: area sob a curva ate a ruptura [MPa = MJ/m3]
  let U = 0; for (let k = 1; k < m; k++) U += 0.5 * (CS[k] + CS[k - 1]) * (CE[k] - CE[k - 1]);
  R.U = U;
  // curva real ate Fm
  R.real = { e: Float64Array.from(CE.subarray(0, km + 1), (v) => Math.log1p(v)), s: Float64Array.from(CS.subarray(0, km + 1), (v, k) => v * (1 + CE[k])) };
  const mat = q.material;
  if (mat === "metal") {
    R.Rp = rp(q.offset);
    const pk = pico(kEl, km);
    if (pk) {
      R.ReH = CS[pk.k];
      // ReL: menor tensao no patamar sem o transiente inicial (ISO 6892-1): ignora o 1o minimo logo apos o pico
      let kk = pk.k + 1; while (kk < pk.fim && CS[kk + 1] <= CS[kk]) kk++;
      let mn = Infinity; for (let j = kk + 1; j < pk.fim; j++) mn = Math.min(mn, CS[j]);
      R.ReL = Number.isFinite(mn) ? mn : pk.min;
    }
    // parcelas plasticas: zero quando a ruptura ocorre no trecho elastico (arredondamento negativo)
    R.Agt = CE[km]; R.Ag = Math.max(0, CE[km] - sm / E);
    R.At = R.ef; R.Acurva = Math.max(0, R.ef - R.sf / E);
    if (!R.Rp) av.push(`Rp${String(100 * q.offset).replace(".", ",")} não atingido: a ruptura ocorreu antes de ${String(100 * q.offset).replace(".", ",")} % de deformação plástica.`);
    if (g.Lu > 0 && g.L0 > 0) R.A = (g.Lu - g.L0) / g.L0;
    const Su = areaFinal(g); if (Su > 0) R.Z = (S0 - Su) / S0;
    // Hollomon (sigma_v = K eps_v^n) entre Rp e Fm, na curva real
    if (R.Rp && km > 0) {
      const xs = [], ys = [];
      for (let k = 0; k <= km; k++) { const ep = R.real.e[k] - R.real.s[k] / E; if (CS[k] >= R.Rp.s && ep > 0.002) { xs.push(Math.log(ep)); ys.push(Math.log(R.real.s[k])); } }
      if (xs.length >= 5) { const r = regressao(xs, ys, 0, xs.length - 1); R.hollomon = { n: r.E, K: Math.exp(r.c), r2: r.r2, pontos: xs.length }; }
    }
  } else {
    // polimeros e compositos: modulo pela corda entre e1 e e2 (na curva com a folga compensada)
    R.Ecorda = (valorEm(CE, CS, 0, m - 1, q.e2) - valorEm(CE, CS, 0, m - 1, q.e1)) / (q.e2 - q.e1);
    if (!Number.isFinite(R.Ecorda)) av.push(`a curva não chega a ${(100 * q.e2).toFixed(2).replace(".", ",")} % de deformação: sem módulo pela corda.`);
    if (mat === "polimero") {
      const pk = pico(kEl, m - 1);
      if (pk) { R.sy = CS[pk.k]; R.ey = CE[pk.k]; }
    }
    R.em = CE[km]; R.eb = R.ef; R.sb = R.sf;
  }
  return R;
}
