// taylor.js - nucleo do modulo de vida da ferramenta (sem DOM, testavel no Node).
//
// 1. Vida de cada ensaio: a base de vida (tempo, comprimento ou volume) em que a curva de
//    desgaste atinge o criterio VB informado pelo usuario. Metodos:
//      interp  - interpolacao linear entre as paradas (Barbosa et al., 2025, eq. 1);
//      poli2/3 - polinomio de grau 2 ou 3 ajustado aos pontos (com a origem);
//      potencia- VB = a · L^b (minimos quadrados em log-log).
//    Criterio nao atingido: extrapolacao, marcada (decisao do NUPEF: permitir com aviso).
// 2. Equacao de Taylor (Taylor, 1907):
//      simples   : vc · T^n = C            ->  ln T = ln C / n - (1/n) ln vc
//      estendida : T = K · vc^a · f^b · ap^c (· ae^d)
//    Regressao linear de ln T nas variaveis em log (T e a grandeza medida, com o erro).
//    Intervalos de 95 % pela t de Student; previsao com intervalo da media e de previsao.

import { inversa } from "../../estatistica/js/algebra.js";
import { qt } from "../../estatistica/js/distribuicoes.js";

// ---- minimos quadrados ------------------------------------------------------------------
// X: linhas [1, x1, ...]; y. Devolve {beta, cov, s2, gl, sse, sst, r2, r2aj, XtXi} ou null.
export function mmq(X, y) {
  const n = X.length, p = X[0].length;
  if (n < p) return null;
  const XtX = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => X.reduce((s, l) => s + l[i] * l[j], 0)));
  let XtXi; try { XtXi = inversa(XtX); } catch { return null; }
  const Xty = Array.from({ length: p }, (_, i) => X.reduce((s, l, k) => s + l[i] * y[k], 0));
  const beta = XtXi.map((l) => l.reduce((s, v, j) => s + v * Xty[j], 0));
  const yh = X.map((l) => l.reduce((s, v, j) => s + v * beta[j], 0));
  const sse = y.reduce((s, v, k) => s + (v - yh[k]) ** 2, 0), ym = y.reduce((s, v) => s + v, 0) / n;
  const sst = y.reduce((s, v) => s + (v - ym) ** 2, 0), gl = n - p, s2 = gl > 0 ? sse / gl : NaN;
  return { beta, cov: XtXi.map((l) => l.map((v) => v * s2)), s2, gl, sse, sst, r2: sst > 0 ? 1 - sse / sst : NaN, r2aj: gl > 0 && sst > 0 ? 1 - (sse / gl) / (sst / (n - 1)) : NaN, XtXi, yh };
}

// ---- vida de um ensaio -------------------------------------------------------------------
export const METODOS = {
  interp: { rot: "interpolação linear entre paradas", min: 1 },
  poli2: { rot: "polinômio de grau 2", min: 3 },
  poli3: { rot: "polinômio de grau 3", min: 4 },
  potencia: { rot: "potência VB = a·L^b", min: 2 },
};
const avalPoli = (b, x) => b.reduce((s, c, k) => s + c * x ** k, 0);

// Ajuste da curva de desgaste. pts: [{base, v}] (com a origem, se houver). Devolve
// {f(x), r2, params} ou null se faltam pontos.
export function ajustarCurva(pts, metodo) {
  const P = pts.filter((p) => Number.isFinite(p.base) && Number.isFinite(p.v));
  if (metodo === "poli2" || metodo === "poli3") {
    const g = metodo === "poli2" ? 2 : 3;
    if (P.length < g + 1) return null;
    const esc = Math.max(...P.map((p) => p.base)) || 1;           // escala para o condicionamento
    const A = mmq(P.map((p) => Array.from({ length: g + 1 }, (_, k) => (p.base / esc) ** k)), P.map((p) => p.v));
    if (!A) return null;
    return { f: (x) => avalPoli(A.beta, x / esc), r2: A.r2, params: A.beta.map((c, k) => c / esc ** k) };
  }
  if (metodo === "potencia") {
    const Q = P.filter((p) => p.base > 0 && p.v > 0);
    if (Q.length < 2) return null;
    const A = mmq(Q.map((p) => [1, Math.log(p.base)]), Q.map((p) => Math.log(p.v)));
    if (!A) return null;
    const a = Math.exp(A.beta[0]), b = A.beta[1];
    return { f: (x) => (x > 0 ? a * x ** b : 0), r2: A.r2, params: [a, b] };
  }
  return null;
}

// Primeira base em que f(x) = crit, em (0, xmax]; varredura e bissecao. null se nao cruza.
function raiz(f, crit, xmax) {
  const N = 2000; let x0 = 0, f0 = f(0) - crit;
  if (f0 >= 0) return 0;
  for (let i = 1; i <= N; i++) {
    const x1 = xmax * i / N, f1 = f(x1) - crit;
    if (f1 >= 0) {
      let a = x0, b = x1;
      for (let k = 0; k < 80; k++) { const m = (a + b) / 2; if (f(m) - crit >= 0) b = m; else a = m; }
      return (a + b) / 2;
    }
    x0 = x1; f0 = f1;
  }
  return null;
}

// Vida do ensaio pelo criterio. pts: curva [{base, v}] em ordem crescente de base (com a origem).
// Devolve {T, extrapolado, metodo, r2?, erro?}. Extrapolacao ate 3x a ultima base.
export const LIMITE_EXTRAP = 3;
export function vidaEnsaio(pts, crit, metodo = "interp") {
  if (!(crit > 0)) return { T: NaN, erro: "critério não informado" };
  const P = pts.filter((p) => Number.isFinite(p.base) && Number.isFinite(p.v));
  if (P.length < (METODOS[metodo]?.min ?? 1) + (metodo === "interp" ? 1 : 0)) return { T: NaN, erro: `pontos insuficientes para ${METODOS[metodo]?.rot ?? metodo}` };
  const ult = P[P.length - 1].base;
  if (metodo === "interp") {
    for (let i = 1; i < P.length; i++) if (P[i].v >= crit) {
      const a = P[i - 1], b = P[i];
      if (a.v >= crit) return { T: a.base, extrapolado: false, metodo };
      return { T: a.base + (b.base - a.base) * (crit - a.v) / (b.v - a.v), extrapolado: false, metodo };
    }
    // nao atingido: reta pelas 2 ultimas paradas
    const a = P[P.length - 2], b = P[P.length - 1], inc = (b.v - a.v) / (b.base - a.base);
    if (!(inc > 0)) return { T: NaN, erro: "critério não atingido e desgaste sem crescimento nas últimas paradas" };
    const T = b.base + (crit - b.v) / inc;
    return T <= LIMITE_EXTRAP * ult ? { T, extrapolado: true, metodo } : { T: NaN, erro: `critério não atingido: a extrapolação passa de ${LIMITE_EXTRAP}× a última parada` };
  }
  const A = ajustarCurva(P, metodo);
  if (!A) return { T: NaN, erro: `ajuste ${METODOS[metodo].rot} impossível com estes pontos` };
  const T = raiz(A.f, crit, LIMITE_EXTRAP * ult);
  if (T === null) return { T: NaN, erro: `a curva ajustada não atinge o critério até ${LIMITE_EXTRAP}× a última parada`, r2: A.r2 };
  return { T, extrapolado: T > ult, metodo, r2: A.r2, ajuste: A };
}

// ---- processos e variaveis ----------------------------------------------------------------
export const VARIAVEIS = {
  vc: { rot: "vc", un: "m/min", nome: "velocidade de corte" },
  f: { rot: "f", un: "mm/rot", nome: "avanço" },
  fz: { rot: "fz", un: "mm/dente", nome: "avanço por dente" },
  ap: { rot: "ap", un: "mm", nome: "profundidade de corte" },
  ae: { rot: "ae", un: "mm", nome: "largura de corte" },
};
export const PROCESSOS = {
  torneamento: { rot: "Torneamento", vars: ["vc", "f", "ap"] },
  fresamento: { rot: "Fresamento", vars: ["vc", "fz", "ap", "ae"] },
  furacao: { rot: "Furação", vars: ["vc", "f"] },
};

// ---- Taylor -------------------------------------------------------------------------------
// pontos: [{T, vc, f?, fz?, ap?, ae?}]; vars: ["vc"] (simples) ou ["vc", "f", "ap", ...].
// Devolve {vars, coef: [{nome, valor, ep, ic:[a,b], t, p?}], n, C (simples), K, r2, r2aj, s, gl,
//          faixa: {var: [min, max]}, residuos, ajuste} ou {erro}.
export function ajustarTaylor(pontos, vars = ["vc"]) {
  const P = pontos.filter((p) => p.T > 0 && vars.every((v) => p[v] > 0));
  const np = vars.length + 1;
  if (P.length < np) return { erro: `são precisos ${np} ensaios válidos ou mais, com vida e ${vars.map((v) => VARIAVEIS[v].rot).join(", ")} preenchidos (há ${P.length}).` };
  for (const v of vars) { const s = new Set(P.map((p) => p[v])); if (s.size < 2) return { erro: `${VARIAVEIS[v].rot} tem o mesmo valor em todos os ensaios: retire ${VARIAVEIS[v].rot} do modelo.` }; }
  const X = P.map((p) => [1, ...vars.map((v) => Math.log(p[v]))]), y = P.map((p) => Math.log(p.T));
  const A = mmq(X, y);
  if (!A) return { erro: "as variáveis variam juntas nos ensaios (matriz singular): não é possível separar o efeito de cada uma." };
  const tq = A.gl > 0 ? qt(0.975, A.gl) : NaN;
  const nomes = ["ln K", ...vars.map((v) => `expoente de ${VARIAVEIS[v].rot}`)];
  const coef = A.beta.map((b, i) => { const ep = Math.sqrt(A.cov[i][i]); return { nome: nomes[i], valor: b, ep, ic: [b - tq * ep, b + tq * ep] }; });
  const r = { vars, coef, K: Math.exp(A.beta[0]), r2: A.r2, r2aj: A.r2aj, s: Math.sqrt(A.s2), gl: A.gl, nEnsaios: P.length, tq, ajuste: A };
  r.faixa = Object.fromEntries(vars.map((v) => [v, [Math.min(...P.map((p) => p[v])), Math.max(...P.map((p) => p[v]))]]));
  r.residuos = P.map((p, k) => ({ ...p, Tprev: Math.exp(A.yh[k]), res: y[k] - A.yh[k] }));
  // forma classica vc · T^n = C: b1 = -1/n ; ln C = -b0/b1. Na estendida, n vem do expoente de vc
  const b1 = A.beta[1];
  if (b1 < 0) {
    r.n = -1 / b1;
    const icB = coef[1].ic; r.icN = icB[1] < 0 ? [-1 / icB[0], -1 / icB[1]] : [NaN, NaN];
    if (vars.length === 1) {
      r.C = Math.exp(-A.beta[0] / b1);
      // incerteza de ln C pelo metodo delta: g = -b0/b1 ; dg/db0 = -1/b1 ; dg/db1 = b0/b1^2
      const g0 = -1 / b1, g1 = A.beta[0] / (b1 * b1);
      const vLnC = g0 * g0 * A.cov[0][0] + 2 * g0 * g1 * A.cov[0][1] + g1 * g1 * A.cov[1][1];
      r.icC = Number.isFinite(vLnC) ? [r.C * Math.exp(-tq * Math.sqrt(vLnC)), r.C * Math.exp(tq * Math.sqrt(vLnC))] : [NaN, NaN];
    }
  } else r.aviso = "o expoente de vc não é negativo: a vida não cai com a velocidade de corte nestes dados. Confira os ensaios.";
  return r;
}

// Previsao da vida nas condicoes cond {vc, f, ...}. Devolve {T, icMedia:[a,b], icPrev:[a,b], fora: [vars fora da faixa]}.
export function preverVida(mod, cond) {
  if (!mod || mod.erro) return null;
  const x = [1, ...mod.vars.map((v) => Math.log(cond[v]))];
  if (x.some((v) => !Number.isFinite(v))) return null;
  const A = mod.ajuste, yh = x.reduce((s, v, j) => s + v * A.beta[j], 0);
  const h = x.reduce((s, xi, i) => s + xi * x.reduce((t, xj, j) => t + A.XtXi[i][j] * xj, 0), 0);
  const eM = Math.sqrt(A.s2 * h), eP = Math.sqrt(A.s2 * (1 + h)), tq = mod.tq;
  const fora = mod.vars.filter((v) => cond[v] < mod.faixa[v][0] * 0.999 || cond[v] > mod.faixa[v][1] * 1.001);
  return { T: Math.exp(yh), icMedia: [Math.exp(yh - tq * eM), Math.exp(yh + tq * eM)], icPrev: [Math.exp(yh - tq * eP), Math.exp(yh + tq * eP)], fora };
}

// Velocidade de corte para uma vida desejada (Taylor simples): vc = C / T^n
export const vcParaVida = (mod, T) => (mod && mod.C > 0 && T > 0 ? mod.C / T ** mod.n : NaN);
