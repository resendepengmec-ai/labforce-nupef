// distribuicao.js - qual distribuicao descreve os valores de uma faixa e qual metrica usar (comum aos modulos).
// Sem DOM: roda no Web Worker. Devolve so numeros e textos (vai por postMessage).
//
// Candidatas, ajustadas por maxima verossimilhanca:
//   normal; log-normal, exponencial, gama e Weibull (so para valores de um so sinal: todos > 0,
//   ou todos < 0, ajustadas ao modulo); mistura de 2 normais (dois patamares).
// Escolha pelo AIC = 2k - 2 lnL (menor vence). O valor-p dos testes (KS, Shapiro) nao e usado:
// com milhares de pontos seguidos no tempo (autocorrelacionados) quase tudo seria rejeitado.
// A distancia de Kolmogorov-Smirnov D (maior diferenca entre a acumulada dos dados e a do modelo)
// entra so como medida de quanto o melhor ajuste se afasta dos dados.
// A mistura so conta como "dois patamares" se os picos forem separados (D de Ashman > 2), com vale fundo
// entre eles (densidade no vale < 25 % da do pico menor) e o menor tiver ao menos 10 % dos pontos;
// senao, com muitos pontos ela venceria o AIC por qualquer desvio (ou por uma oscilacao em forma de U).

export const NOMES = {
  normal: "normal", lognormal: "log-normal", exponencial: "exponencial", gama: "gama", weibull: "Weibull", mistura: "mistura de 2 normais",
};
const N_MAX = 10000;          // acima disso, amostra regular (o ajuste nao muda; o tempo cai)
const D_FRACO = 0.08;         // KS D acima disso: nenhuma candidata descreve bem os dados

// ---- funcoes especiais ----
const LN2PI = Math.log(2 * Math.PI);
export function lnGama(x) {   // Lanczos (g = 7, 9 termos)
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lnGama(1 - x);
  x -= 1; let a = c[0]; const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  return 0.5 * LN2PI + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
function digama(x) {
  let r = 0;
  while (x < 6) { r -= 1 / x; x += 1; }
  const f = 1 / (x * x);
  return r + Math.log(x) - 0.5 / x - f * (1 / 12 - f * (1 / 120 - f * (1 / 252 - f * (1 / 240 - f / 132))));
}
const trigama = (x) => { let r = 0; while (x < 6) { r += 1 / (x * x); x += 1; } const f = 1 / (x * x); return r + 1 / x + f / 2 + f / x * (1 / 6 - f * (1 / 30 - f / 42)); };
// gama incompleta regularizada P(a, x) (serie / fracao continuada)
export function gamaP(a, x) {
  if (!(x > 0)) return 0;
  const gl = a * Math.log(x) - x - lnGama(a);
  if (x < a + 1) {
    let s = 1 / a, t = s;
    for (let n = 1; n < 500; n++) { t *= x / (a + n); s += t; if (Math.abs(t) < Math.abs(s) * 1e-14) break; }
    return Math.min(1, s * Math.exp(gl));
  }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-14) break;
  }
  return Math.max(0, 1 - Math.exp(gl) * h);
}
function erf(x) {             // Abramowitz-Stegun 7.1.26 refinado (erro < 1,2e-7)
  const t = 1 / (1 + 0.5 * Math.abs(x));
  const y = 1 - t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 +
    t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? y : -y;
}
const Phi = (z) => 0.5 * (1 + erf(z / Math.SQRT2));
const phi = (z) => Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);

// ---- densidade e acumulada de cada candidata (x ja no dominio ajustado) ----
export function densidade(c, x) {
  const p = c.p;
  switch (c.chave) {
    case "normal": return phi((x - p.mu) / p.s) / p.s;
    case "lognormal": return x > 0 ? phi((Math.log(x) - p.mu) / p.s) / (p.s * x) : 0;
    case "exponencial": return x >= 0 ? p.lam * Math.exp(-p.lam * x) : 0;
    case "gama": return x > 0 ? Math.exp((p.k - 1) * Math.log(x) - x / p.th - lnGama(p.k) - p.k * Math.log(p.th)) : 0;
    case "weibull": return x > 0 ? (p.k / p.l) * (x / p.l) ** (p.k - 1) * Math.exp(-((x / p.l) ** p.k)) : 0;
    case "mistura": return p.w * phi((x - p.m1) / p.s1) / p.s1 + (1 - p.w) * phi((x - p.m2) / p.s2) / p.s2;
    default: return 0;
  }
}
function acumulada(c, x) {
  const p = c.p;
  switch (c.chave) {
    case "normal": return Phi((x - p.mu) / p.s);
    case "lognormal": return x > 0 ? Phi((Math.log(x) - p.mu) / p.s) : 0;
    case "exponencial": return x > 0 ? 1 - Math.exp(-p.lam * x) : 0;
    case "gama": return gamaP(p.k, x / p.th);
    case "weibull": return x > 0 ? 1 - Math.exp(-((x / p.l) ** p.k)) : 0;
    case "mistura": return p.w * Phi((x - p.m1) / p.s1) + (1 - p.w) * Phi((x - p.m2) / p.s2);
    default: return 0;
  }
}
// densidade no eixo original (desfaz o espelhamento de valores negativos)
export const densidadeOriginal = (c, x) => (c.espelho ? densidade(c, -x) : densidade(c, x));

// ---- ajustes (maxima verossimilhanca) ----
function ajNormal(x, n, S) {
  const mu = S.media, s = S.dp || 1e-12;
  return { chave: "normal", p: { mu, s }, k: 2, lnL: -n * (0.5 * LN2PI + Math.log(s) + 0.5) };
}
function ajLog(x, n, S) {
  const mu = S.mLn, s = Math.sqrt(Math.max(S.vLn, 1e-24));
  return { chave: "lognormal", p: { mu, s }, k: 2, lnL: -n * (0.5 * LN2PI + Math.log(s) + 0.5) - n * mu };
}
function ajExp(x, n, S) {
  const lam = 1 / S.media;
  return { chave: "exponencial", p: { lam }, k: 1, lnL: n * Math.log(lam) - n };
}
function ajGama(x, n, S) {
  const s = Math.log(S.media) - S.mLn;
  if (!(s > 1e-12)) return null;
  let k = (3 - s + Math.sqrt((s - 3) ** 2 + 24 * s)) / (12 * s);         // Minka, depois Newton
  for (let i = 0; i < 50; i++) { const d = (Math.log(k) - digama(k) - s) / (1 / k - trigama(k)); k -= d; if (!(k > 0)) return null; if (Math.abs(d) < 1e-10 * k) break; }
  const th = S.media / k;
  return { chave: "gama", p: { k, th }, k: 2, lnL: (k - 1) * n * S.mLn - n * k - n * lnGama(k) - n * k * Math.log(th) };
}
function ajWeibull(x, n, S) {
  // forma k: soma(x^k ln x)/soma(x^k) - 1/k - media(ln x) = 0 (x normalizado pelo maximo, sem estouro)
  const z = Float64Array.from(x, (v) => v / S.max), lz = Float64Array.from(z, Math.log), mlz = S.mLn - Math.log(S.max);
  let k = 1.2 / Math.sqrt(Math.max(S.vLn, 1e-12));
  for (let it = 0; it < 100; it++) {
    let a = 0, b = 0, c = 0;
    for (let i = 0; i < n; i++) { const p = z[i] ** k, l = lz[i]; a += p; b += p * l; c += p * l * l; }
    const f = b / a - 1 / k - mlz, df = (c / a - (b / a) ** 2) + 1 / (k * k);
    const kn = Math.max(k / 2, Math.min(2 * k, k - f / df));
    if (!(kn > 0) || !Number.isFinite(kn)) return null;
    const fim = Math.abs(kn - k) < 1e-10 * k; k = kn; if (fim) break;
  }
  let a = 0; for (let i = 0; i < n; i++) a += z[i] ** k;
  const l = S.max * (a / n) ** (1 / k);
  // lnL = n ln k - n k ln l + (k-1) soma ln x - soma (x/l)^k ; soma (x/l)^k = n
  return { chave: "weibull", p: { k, l }, k: 2, lnL: n * Math.log(k) - n * k * Math.log(l) + (k - 1) * n * S.mLn - n };
}
function ajMistura(x, n, S) {
  // EM a partir da divisao na mediana
  const q = S.ord;
  let w = 0.5, m1 = q[Math.floor(n / 4)], m2 = q[Math.floor(3 * n / 4)], s1 = S.dp / 2 || 1, s2 = s1, lnL = -Infinity;
  if (!(m2 > m1)) return null;
  for (let it = 0; it < 200; it++) {
    let sw = 0, a1 = 0, a2 = 0, b1 = 0, b2 = 0, L = 0;
    for (let i = 0; i < n; i++) {
      const v = x[i], p1 = w * phi((v - m1) / s1) / s1, p2 = (1 - w) * phi((v - m2) / s2) / s2, t = p1 + p2 || 1e-300, r = p1 / t;
      L += Math.log(t); sw += r; a1 += r * v; a2 += (1 - r) * v; b1 += r * v * v; b2 += (1 - r) * v * v;
    }
    if (sw < 1 || n - sw < 1) return null;
    w = sw / n; m1 = a1 / sw; m2 = a2 / (n - sw);
    const piso = 1e-6 * (S.dp || 1);
    s1 = Math.sqrt(Math.max(b1 / sw - m1 * m1, piso * piso)); s2 = Math.sqrt(Math.max(b2 / (n - sw) - m2 * m2, piso * piso));
    const fim = Math.abs(L - lnL) < 1e-7 * Math.abs(L); lnL = L; if (fim) break;
  }
  if (m1 > m2) [m1, m2, s1, s2, w] = [m2, m1, s2, s1, 1 - w];
  const ashman = Math.SQRT2 * Math.abs(m2 - m1) / Math.sqrt(s1 * s1 + s2 * s2), c = { chave: "mistura", p: { w, m1, s1, m2, s2 } };
  // vale: menor densidade entre os picos / densidade do pico menor. Patamares de verdade: ~0 a 0,1;
  // oscilacao (senoide com ruido, batimento): 0,3 ou mais, embora a mistura tambem se ajuste bem
  let v = Infinity; for (let i = 0; i <= 200; i++) v = Math.min(v, densidade(c, m1 + (m2 - m1) * i / 200));
  const vale = v / Math.min(densidade(c, m1), densidade(c, m2));
  return { ...c, k: 5, lnL, ashman, vale, separada: ashman > 2 && vale < 0.25 && Math.min(w, 1 - w) >= 0.1 };
}

// ---- metricas descritivas (todas, sempre) ----
const quantil = (s, p) => { const i = p * (s.length - 1), a = Math.floor(i); return s[a] + (s[Math.min(a + 1, s.length - 1)] - s[a]) * (i - a); };
function moda(s) {            // pico do histograma (Freedman-Diaconis), refinado por parabola
  const n = s.length, mn = s[0], mx = s[n - 1];
  if (!(mx > mn)) return mn;
  const h = 2 * (quantil(s, 0.75) - quantil(s, 0.25)) * Math.cbrt(1 / n), nb = Math.min(200, Math.max(10, Math.min(Math.ceil(Math.sqrt(n)), 100), h > 0 ? Math.ceil((mx - mn) / h) : 30)), w = (mx - mn) / nb;
  const c = new Float64Array(nb);
  for (const v of s) c[Math.min(nb - 1, Math.floor((v - mn) / w))]++;
  let j = 0; for (let i = 1; i < nb; i++) if (c[i] > c[j]) j = i;
  let d = 0;
  if (j > 0 && j < nb - 1) { const den = c[j - 1] - 2 * c[j] + c[j + 1]; if (den < 0) d = 0.5 * (c[j - 1] - c[j + 1]) / den; }
  return mn + (j + 0.5 + d) * w;
}
export function metricas(y) {
  const n = y.length, s = Float64Array.from(y).sort();
  let a = 0; for (const v of s) a += v; const media = a / n;
  let v2 = 0, v3 = 0, v4 = 0; for (const v of s) { const d = v - media; v2 += d * d; v3 += d ** 3; v4 += d ** 4; }
  v2 /= n; v3 /= n; v4 /= n; const dp = Math.sqrt(v2);
  const lo = Math.floor(0.1 * n), hi = n - lo; let at = 0; for (let i = lo; i < hi; i++) at += s[i];
  const pos = s[0] > 0, neg = s[n - 1] < 0;
  let geo = NaN;
  if (pos || neg) { let l = 0; for (const v of s) l += Math.log(Math.abs(v)); geo = (neg ? -1 : 1) * Math.exp(l / n); }
  const med = quantil(s, 0.5), mad = (() => { const d = Float64Array.from(s, (v) => Math.abs(v - med)).sort(); return quantil(d, 0.5); })();
  return {
    n, media, dp, mediana: med, moda: moda(s), aparada10: at / (hi - lo), geometrica: geo,
    q1: quantil(s, 0.25), q3: quantil(s, 0.75), iqr: quantil(s, 0.75) - quantil(s, 0.25), p5: quantil(s, 0.05), p95: quantil(s, 0.95),
    mad, min: s[0], max: s[n - 1], assimetria: dp ? v3 / dp ** 3 : 0, curtose: dp ? v4 / dp ** 4 : 0,
  };
}

// ---- metrica recomendada a partir da forma ----
// Devolve {chave, texto (curto), porque}. chave: media | mediana | mediana_p95 | patamares | robusta
function recomendar(melhor, m, fraco) {
  const simetrica = Math.abs(m.assimetria) < 0.5 && Math.abs(m.curtose - 3) < 1;
  if (melhor.chave === "mistura") return { chave: "patamares", texto: "média de cada patamar",
    porque: "os valores se agrupam em dois patamares (ex.: dente cortando e fora do corte, máquina em vazio e cortando): uma média só não representa nenhum dos dois" };
  if (m.curtose < 1.8 && Math.abs(m.assimetria) < 0.5) return { chave: "media", texto: "média ± DP",
    porque: "forma em U (curtose < 1,8): o sinal é dominado por uma oscilação periódica; a média é o centro da oscilação e o DP mede a amplitude (numa senoide, amplitude = DP·√2)" };
  if (fraco) return { chave: "robusta", texto: "mediana e IIQ",
    porque: "nenhuma das distribuições candidatas descreve bem os dados; mediana e intervalo interquartil não dependem da forma" };
  if (melhor.chave === "normal" || simetrica) return { chave: "media", texto: "média ± DP",
    porque: melhor.chave === "normal" ? "distribuição próxima da normal: média e desvio-padrão resumem bem os dados" : `forma próxima da simétrica (melhor ajuste: ${NOMES[melhor.chave]}): média e desvio-padrão resumem bem os dados` };
  if (melhor.chave === "exponencial") return { chave: "mediana_p95", texto: "mediana e P95",
    porque: "distribuição exponencial (muitos valores baixos e cauda longa): a média é puxada pela cauda; mediana e percentil 95 descrevem o típico e o alto" };
  return { chave: "mediana", texto: "mediana e IIQ",
    porque: `distribuição assimétrica (${NOMES[melhor.chave]}): a média é puxada pela cauda; a mediana é o valor típico${melhor.chave === "lognormal" ? " (na log-normal, igual à média geométrica)" : ""}` };
}

// ---- entrada principal ----
// y: valores da faixa. Devolve {metricas, candidatas (ordenadas pelo AIC), melhor, ks, fraco, recomendada, espelho, nota}
export function analisarDistribuicao(y) {
  const m = metricas(y);
  if (m.n < 8 || !(m.dp > 0)) return { metricas: m, candidatas: [], melhor: null, recomendada: { chave: "media", texto: "média", porque: "sinal constante ou com poucos pontos" } };
  // amostra regular para os ajustes (os pontos ja sao seguidos no tempo; nada se perde)
  const passo = Math.max(1, Math.ceil(y.length / N_MAX));
  const xs = passo === 1 ? Float64Array.from(y) : Float64Array.from({ length: Math.floor(y.length / passo) }, (_, i) => y[i * passo]);
  const espelho = m.max < 0, umSinal = m.min > 0 || espelho;
  const z = espelho ? Float64Array.from(xs, (v) => -v) : xs, n = z.length;
  const ord = Float64Array.from(z).sort();
  const S = { media: 0, dp: 0, mLn: NaN, vLn: NaN, max: ord[n - 1], ord };
  for (const v of z) S.media += v; S.media /= n;
  for (const v of z) S.dp += (v - S.media) ** 2; S.dp = Math.sqrt(S.dp / n);
  if (umSinal) { let a = 0, b = 0; for (const v of z) a += Math.log(v); S.mLn = a / n; for (const v of z) b += (Math.log(v) - S.mLn) ** 2; S.vLn = b / n; }
  const cand = [ajNormal(z, n, S)];
  if (umSinal) for (const f of [ajLog, ajExp, ajGama, ajWeibull]) { try { const c = f(z, n, S); if (c && Number.isFinite(c.lnL)) cand.push(c); } catch { /* sem ajuste */ } }
  const mis = ajMistura(z, n, S);
  if (mis && Number.isFinite(mis.lnL)) cand.push(mis);
  for (const c of cand) {
    c.aic = 2 * c.k - 2 * c.lnL; c.nome = NOMES[c.chave]; c.espelho = espelho;
    let D = 0; for (let i = 0; i < n; i++) { const F = acumulada(c, ord[i]); D = Math.max(D, Math.abs(F - i / n), Math.abs((i + 1) / n - F)); }
    c.ks = D;
  }
  cand.sort((a, b) => a.aic - b.aic);
  const validas = cand.filter((c) => c.chave !== "mistura" || c.separada);
  const melhor = validas[0], fraco = melhor.ks > D_FRACO;
  const a0 = melhor.aic; for (const c of cand) c.dAIC = c.aic - a0;
  const rec = recomendar(melhor, m, fraco);
  const nota = [];
  if (espelho) nota.push("todos os valores são negativos: as distribuições de um só sinal foram ajustadas ao módulo");
  else if (!umSinal) nota.push("há valores positivos e negativos: log-normal, exponencial, gama e Weibull não se aplicam");
  if (mis && !mis.separada && cand[0] === mis) nota.push(`a mistura de 2 normais teve o menor AIC, mas não há dois patamares nítidos (D de Ashman = ${mis.ashman.toFixed(2).replace(".", ",")}, vale = ${mis.vale.toFixed(2).replace(".", ",")} do pico menor; patamares pedem Ashman > 2 e vale < 0,25): tratada como um só grupo`);
  if (passo > 1) nota.push(`ajustes feitos com 1 a cada ${passo} pontos (${n} valores)`);
  return { metricas: m, candidatas: cand, melhor, ks: melhor.ks, fraco, recomendada: rec, espelho, nota };
}

// valor da metrica recomendada (para tabelas); patamares: m1 e m2 da mistura no eixo original
export function valorRecomendado(d) {
  const m = d.metricas, r = d.recomendada.chave;
  if (r === "media") return { principal: m.media, disp: m.dp, rot: "média", rotDisp: "DP" };
  if (r === "mediana_p95") return { principal: m.mediana, disp: m.p95, rot: "mediana", rotDisp: "P95" };
  if (r === "patamares") { const p = d.melhor.p, s = d.espelho ? -1 : 1; return { principal: s * p.m1, disp: s * p.m2, rot: "patamar 1", rotDisp: "patamar 2", peso: p.w }; }
  return { principal: m.mediana, disp: m.iqr, rot: "mediana", rotDisp: "IIQ" };
}

// Mesma metrica para todos os ensaios de um sinal: a mais recomendada nas faixas (empate: a mais robusta)
const ORDEM = ["robusta", "mediana", "mediana_p95", "patamares", "media"];
export const TEXTO_REC = { media: "média ± DP", mediana: "mediana e IIQ", mediana_p95: "mediana e P95", patamares: "média de cada patamar", robusta: "mediana e IIQ" };
export function metricaComum(chaves) {
  const cont = {}; for (const c of chaves) cont[c] = (cont[c] || 0) + 1;
  const ord = Object.keys(cont).sort((a, b) => cont[b] - cont[a] || ORDEM.indexOf(a) - ORDEM.indexOf(b));
  const venc = ord[0];
  return { chave: venc, texto: TEXTO_REC[venc], n: cont[venc], total: chaves.length, unanime: ord.length === 1 };
}

// relatorio.txt e CSV sem acentos nem simbolos (como o resto do relatorio)
export const ascii = (t) => String(t).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/±/g, "+/-").replace(/·/g, "*")
  .replace(/√/g, "raiz ").replace(/≤/g, "<=").replace(/−/g, "-").replace(/[^ -~]/g, "");

// linhas de texto para o relatorio (log); un: unidade
export function relatorioDistribuicao(nome, d, un, fmt) {
  const L = [];
  relatorioBruto(nome, d, un, fmt, L);
  return L.map(ascii);
}
function relatorioBruto(nome, d, un, fmt, L) {
  const m = d.metricas;
  if (!d.melhor) { L.push(`  ${nome}: distribuicao nao avaliada (${d.recomendada.porque}).`); return; }
  const f = (v) => (Number.isFinite(v) ? fmt(v) : "-");
  L.push(`  ${nome}: melhor ajuste ${d.melhor.nome} (KS D = ${d.ks.toFixed(3)}${d.fraco ? ", ajuste fraco" : ""}) -> usar ${d.recomendada.texto}`);
  L.push(`      ${d.recomendada.porque}.`);
  L.push(`      media ${f(m.media)} | DP ${f(m.dp)} | mediana ${f(m.mediana)} | IIQ ${f(m.iqr)} | moda ${f(m.moda)} | aparada 10% ${f(m.aparada10)} | geometrica ${f(m.geometrica)} | P5 ${f(m.p5)} | P95 ${f(m.p95)} [${un}]`);
  L.push("      AIC relativo: " + d.candidatas.map((c) => `${c.nome} ${c.dAIC > 0 ? "+" : ""}${c.dAIC.toFixed(0)} (D ${c.ks.toFixed(3)})${c.chave === "mistura" && !c.separada ? " [sem dois patamares nitidos]" : ""}`).join("; "));
  if (d.melhor.chave === "mistura") {
    const p = d.melhor.p, s = d.espelho ? -1 : 1;
    L.push(`      patamares: ${f(s * p.m1)} ${un} (${(100 * p.w).toFixed(0)} % do tempo, DP ${f(p.s1)}) e ${f(s * p.m2)} ${un} (${(100 - 100 * p.w).toFixed(0)} %, DP ${f(p.s2)})`);
  }
  for (const n of d.nota || []) L.push(`      nota: ${n}.`);
}

export const CAB_DIST = "Faixa;Sinal;n;Media;DP;Mediana;IIQ;Moda;Aparada10;Geometrica;P5;P95;Assimetria;Curtose;MelhorAjuste;KS_D;AjusteFraco;MetricaRecomendada;AIC_normal;AIC_lognormal;AIC_exponencial;AIC_gama;AIC_weibull;AIC_mistura;Patamar1;Patamar2;PesoPatamar1";
export function linhaDistribuicao(rotulo, sinal, d, nv) {
  const m = d.metricas, g = (v, f = "%.4f") => (Number.isFinite(v) ? nv(v, f) : "");
  const aic = (k) => { const c = d.candidatas.find((x) => x.chave === k); return c ? nv(c.dAIC, "%.1f") : ""; };
  const pm = d.melhor?.chave === "mistura" ? d.melhor.p : null, s = d.espelho ? -1 : 1;
  return [rotulo, sinal, String(m.n), g(m.media), g(m.dp), g(m.mediana), g(m.iqr), g(m.moda), g(m.aparada10), g(m.geometrica), g(m.p5), g(m.p95),
    g(m.assimetria), g(m.curtose), d.melhor ? d.melhor.nome : "", d.melhor ? nv(d.ks, "%.4f") : "", d.fraco ? "sim" : "nao", ascii(d.recomendada.texto),
    aic("normal"), aic("lognormal"), aic("exponencial"), aic("gama"), aic("weibull"), aic("mistura"),
    pm ? g(s * pm.m1) : "", pm ? g(s * pm.m2) : "", pm ? g(pm.w, "%.3f") : ""].join(";");
}
