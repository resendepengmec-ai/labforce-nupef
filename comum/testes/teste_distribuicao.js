// teste_distribuicao.js - compara o ajuste de distribuicoes (comum/js/distribuicao.js) com o SciPy.
// As amostras saem de amostras_distribuicao.json pelo mesmo gerador do gerar_ref_scipy.py; os valores
// de referencia (parametros, ln L e KS D pelo scipy.stats) estao em ref_scipy.json. So precisa de Node.
import { readFileSync } from "node:fs";
import { analisarDistribuicao } from "../js/distribuicao.js";

const ler = (a) => JSON.parse(readFileSync(new URL(a, import.meta.url), "utf8"));
const cfg = ler("./amostras_distribuicao.json"), ref = ler("./ref_scipy.json");

function amostra(a, n) {
  let s = a.semente;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const z = () => { const u1 = r(), u2 = r(); return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2); };
  const um = {
    normal: () => a.a + a.b * z(), lognormal: () => Math.exp(a.a + a.b * z()), lognormal_neg: () => -Math.exp(a.a + a.b * z()),
    exponencial: () => -a.a * Math.log(r()), gama3: () => { const u1 = r(), u2 = r(), u3 = r(); return -a.a * Math.log(u1 * u2 * u3); },
    gama3_ruido: () => { const u1 = r(), u2 = r(), u3 = r(); const g = -a.a * Math.log(u1 * u2 * u3); return g + a.b * z() + a.c; },
    weibull: () => a.a * (-Math.log(r())) ** (1 / a.b),
  }[a.receita];
  return Float64Array.from({ length: n }, um);
}

let nOK = 0;
const falhas = [], ok = (c, m) => { if (c) nOK++; else falhas.push(m); };
const rel = (a, b) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-12);
// SciPy otimiza gama e Weibull numericamente (tolerancia propria): parametros a 1e-4 e ln L a 1e-7
const TOL = { p: 1e-4, lnL: 1e-7, ks: 1e-4 };

for (const a of cfg.amostras) {
  const R = ref.amostras[a.nome], y = amostra(a, cfg.n);
  ok(y.length === R.n && rel(y.reduce((s, v) => s + v, 0), R.soma) < 1e-12, `${a.nome}: amostra igual a do Python (soma)`);
  const d = analisarDistribuicao(y);
  for (const [k, e] of Object.entries(R.ajustes)) {
    const c = d.candidatas.find((x) => x.chave === k);
    if (!c) { falhas.push(`${a.nome}/${k}: ajuste ausente`); continue; }
    // valores todos negativos: o LabForce ajusta tudo ao modulo (espelho); a media da normal muda de sinal
    const val = (p) => (c.espelho && k === "normal" && p === "mu" ? -c.p[p] : c.p[p]);
    for (const [p, v] of Object.entries(e.p)) ok(rel(val(p), v) < TOL.p, `${a.nome}/${k}: ${p} = ${val(p)} (SciPy ${v})`);
    ok(rel(c.lnL, e.lnL) < TOL.lnL, `${a.nome}/${k}: ln L = ${c.lnL} (SciPy ${e.lnL})`);
    ok(Math.abs(c.ks - e.ks) < TOL.ks, `${a.nome}/${k}: KS D = ${c.ks} (SciPy ${e.ks})`);
  }
  // mesma vencedora entre as candidatas que o SciPy tambem ajustou (a mistura fica de fora)
  const aic = (k, e) => 2 * Object.keys(e.p).length - 2 * e.lnL;
  const venc = Object.entries(R.ajustes).sort((x, y2) => aic(...x) - aic(...y2))[0][0];
  const nossa = d.candidatas.filter((x) => x.chave in R.ajustes).sort((x, y2) => x.aic - y2.aic)[0].chave;
  ok(venc === nossa, `${a.nome}: menor AIC ${nossa} (SciPy ${venc})`);
}

if (falhas.length) { console.log("FALHAS:\n  " + falhas.join("\n  ")); process.exit(1); }
console.log(`teste_distribuicao: ${nOK} verificacoes OK contra o SciPy (${ref.gerado_com})`);
