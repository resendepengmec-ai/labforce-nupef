# gerar_ref_scipy.py - referencia do ajuste de distribuicoes (comum/js/distribuicao.js) pelo SciPy.
# Gera as amostras de amostras_distribuicao.json (mesmo gerador do teste em Node), ajusta normal,
# log-normal, exponencial, gama e Weibull por maxima verossimilhanca (scipy.stats.<dist>.fit, com
# origem fixa em 0 nas de um so sinal) e grava ref_scipy.json com parametros, ln L e KS D.
# Uso (so quando mudar as amostras ou o metodo): python comum/testes/gerar_ref_scipy.py
# O teste (teste_distribuicao.js) roda so com Node e le o ref_scipy.json gravado.
import json, math, os, platform
import numpy as np, scipy
from scipy import stats

AQUI = os.path.dirname(os.path.abspath(__file__))
cfg = json.load(open(os.path.join(AQUI, "amostras_distribuicao.json"), encoding="utf-8"))

def amostra(a, n):
    s = a["semente"]
    def r():
        nonlocal s
        s = (s * 16807) % 2147483647
        return s / 2147483647
    def z():
        u1 = r(); u2 = r()
        return math.sqrt(-2 * math.log(u1)) * math.cos(2 * math.pi * u2)
    k = a["receita"]
    def um():
        if k == "normal": return a["a"] + a["b"] * z()
        if k == "lognormal": return math.exp(a["a"] + a["b"] * z())
        if k == "lognormal_neg": return -math.exp(a["a"] + a["b"] * z())
        if k == "exponencial": return -a["a"] * math.log(r())
        if k == "gama3": u1 = r(); u2 = r(); u3 = r(); return -a["a"] * math.log(u1 * u2 * u3)
        if k == "gama3_ruido": u1 = r(); u2 = r(); u3 = r(); g = -a["a"] * math.log(u1 * u2 * u3); return g + a["b"] * z() + a["c"]
        if k == "weibull": return a["a"] * (-math.log(r())) ** (1 / a["b"])
        raise ValueError(k)
    return np.array([um() for _ in range(n)])

def medida(dist, pars, x):
    return {"lnL": float(dist.logpdf(x, *pars).sum()), "ks": float(stats.kstest(x, dist.cdf, args=pars).statistic)}

ref = {"gerado_com": f"Python {platform.python_version()}, NumPy {np.__version__}, SciPy {scipy.__version__}", "amostras": {}}
for a in cfg["amostras"]:
    y = amostra(a, cfg["n"])
    e = {"n": len(y), "soma": float(y.sum()), "ajustes": {}}
    mu, sd = stats.norm.fit(y)
    e["ajustes"]["normal"] = {"p": {"mu": mu, "s": sd}, **medida(stats.norm, (mu, sd), y)}
    if (y > 0).all() or (y < 0).all():
        x = np.abs(y)
        sh, _, sc = stats.lognorm.fit(x, floc=0)
        e["ajustes"]["lognormal"] = {"p": {"mu": math.log(sc), "s": sh}, **medida(stats.lognorm, (sh, 0, sc), x)}
        _, sc = stats.expon.fit(x, floc=0)
        e["ajustes"]["exponencial"] = {"p": {"lam": 1 / sc}, **medida(stats.expon, (0, sc), x)}
        k, _, sc = stats.gamma.fit(x, floc=0)
        e["ajustes"]["gama"] = {"p": {"k": k, "th": sc}, **medida(stats.gamma, (k, 0, sc), x)}
        c, _, sc = stats.weibull_min.fit(x, floc=0)
        e["ajustes"]["weibull"] = {"p": {"k": c, "l": sc}, **medida(stats.weibull_min, (c, 0, sc), x)}
    ref["amostras"][a["nome"]] = e
    print(a["nome"], ", ".join(f"{k}: lnL {v['lnL']:.3f}" for k, v in e["ajustes"].items()))

with open(os.path.join(AQUI, "ref_scipy.json"), "w", encoding="utf-8", newline="\n") as f:
    json.dump(ref, f, indent=1)
    f.write("\n")
print("gravado ref_scipy.json")
