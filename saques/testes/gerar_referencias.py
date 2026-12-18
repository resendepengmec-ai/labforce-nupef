"""Gera testes/referencias.json com o pacote Python do SAQUES (repositório resendepengmec-ai/SAQUES).

Uso: SAQUES_REPO=/caminho/SAQUES python saques/testes/gerar_referencias.py
As referências conferem o porte em JavaScript (js/nucleo.js) contra a aplicação de mesa,
validada com os ensaios gravados pelo SAP V4.
"""
import json
import os
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, os.environ.get("SAQUES_REPO", str(Path(__file__).resolve().parents[3] / "saques")))
from saques.analysis import transfer_histograms, window_stats, beads  # noqa: E402
from saques.calibration import Calibration  # noqa: E402
from saques.files import read_aqi, read_aqm, header_info  # noqa: E402
from saques.protocol import decode, encode, find_alignment  # noqa: E402
from saques import calibrar as cb  # noqa: E402
from saques.transferencia import Parametros, classificar_ensaio, faixa_arco  # noqa: E402

AQUI = Path(__file__).resolve().parent
EX = AQUI.parent / "exemplos"
f = lambda v: None if not np.isfinite(v) else float(v)  # noqa: E731

ref = {"aqi": {}, "aqm": {}, "transferencia": {}}
for p in sorted(EX.glob("*.aqi")):
    sig, hdr = read_aqi(p)
    info = header_info(hdr)
    r = {"N": len(sig["U1"]), "info": {"obs": list(info["obs"]), "fonte1": info["fonte1"]},
         "amostras": {c: [f(x) for x in sig[c][[0, 1, 1000, len(sig[c]) - 1]]] for c in sig}, "fontes": {}}
    for src in (1, 2):
        u, i = sig[f"U{src}"], sig[f"I{src}"]
        if not (np.abs(i) >= 20).any():
            continue
        h = transfer_histograms(u, i)
        g = h.pop("_geral")
        ws = window_stats(sig, src, 1.0, 20.0)
        r["fontes"][src] = {
            "geral": {k: f(v) for k, v in g.items()},
            "hist": {k: {"n": v.total, "media": f(v.mean), "dp": f(v.std)} for k, v in h.items()},
            "medias1s": {k: [f(x) for x in ws[k][:3]] for k in ("Um", "Im", "Ue", "Ie", "P", "Va", "Vz", "tsa", "Qm")},
            "nMedias": len(ws["t"]),
            "cordoes": [{k: f(v) for k, v in c.items()} for c in beads(ws, 20.0)][:3],
        }
    ref["aqi"][p.name] = r
    # caracterização da transferência (js/transferencia.js): trecho com arco, janelas de 1 s
    for src in (1, 2):
        u, i = sig[f"U{src}"], sig[f"I{src}"]
        a, b = faixa_arco(i)
        if b <= a:
            continue
        for px, chave in ((Parametros(), ""), (Parametros(x_dp=60.0), "_x60")):
            ce = classificar_ensaio(u[a:b], i[a:b], px)
            ref["transferencia"][f"{p.name}|{src}{chave}"] = {
                "faixa": [a, b], "x": px.x_dp, "predominante": ce["predominante"],
                "percentual": {k: f(v) for k, v in ce["percentual"].items()},
                "janelas": [{"modo": j.modo, "motivo": j.motivo, "m": {k: f(v) for k, v in j.medidas.items()}}
                            for j in ce["janelas"]]}
for p in sorted(EX.glob("*.aqm")):
    m, dt, info = read_aqm(p)
    ref["aqm"][p.name] = {"N": len(m[1]["Um"]), "dt": dt,
                          "fonte1": {k: [f(x) for x in m[1][k][:3]] for k in ("Um", "Im", "P", "Qm", "tsa", "Vz", "Va", "Ue", "Ie")}}

cal = Calibration.load(AQUI.parent / "calibracao" / "SAPV4.CNF")
ref["cnf"] = {k: f(v) for k, v in cal.values.items()}
rng = np.random.default_rng(7)
n = 64
data = {"U1": rng.uniform(15, 30, n), "I1": rng.uniform(50, 300, n), "Va1": rng.uniform(2, 10, n), "Vz1": rng.uniform(12, 20, n),
        "U2": np.zeros(n), "I2": np.zeros(n), "Va2": np.zeros(n), "Vz2": np.zeros(n)}
w = encode(data, cal, 12.6)
ref["codec"] = {"palavras": w.astype(int).tolist(), "dec": {k: [f(x) for x in v] for k, v in decode(w, cal).items() if not k.startswith("_")}}
ref["alinhamento"] = [list(find_alignment(np.roll(np.tile(w, 4), -k), cal)) for k in range(8)]
# calibração (js/calibrar.js): quadros sintéticos com ruído, medidas, ajustes, CNF e registro
rng = np.random.default_rng(11)
t = np.arange(1000) / 5000
casos = []
for canal, refs, gerar in (
        ("U1", [10.0, 25.0, 40.0], lambda r: (r - 0.02) / 0.00301 + rng.normal(0, 3, 1000)),
        ("I2", [50.0, 120.0, 250.0], lambda r: 7 + r / 0.0183 * np.sqrt(2) * np.sin(2 * np.pi * 60.2 * t + r) + rng.normal(0, 5, 1000)),
        ("Va2", [3.0, 8.0, 14.0], lambda r: r * 15 + 4 + rng.integers(-1, 2, 1000)),
        ("Vz1", [8.0, 15.0, 22.0], lambda r: (r - 10) / 0.00305 + rng.normal(0, 2, 1000))):
    col = cb.COLUNA[canal]
    pontos, cols = [], []
    for r in refs:
        q = np.zeros((1000, 8), np.int16)
        v = np.clip(np.rint(gerar(r)), -32768, 32767).astype(np.int16)
        q[:, col] = (v.astype(np.uint16) << 8).view(np.int16) if canal == "Va2" else v
        cols.append(q[:, col].astype(int).tolist())
        m = cb.medir(q, canal)
        pontos.append(cb.Ponto(r, m.media, m.rms_ca, m.freq, m.n))
    aj = cb.ajustar(canal, pontos, cal[f"Angular{canal}"])
    quando = __import__("datetime").datetime(2026, 12, 18, 9, 5, 7)
    novos, _ = cb.coeficientes(canal, aj, {"TipoSensorVazao": 1} if canal == "Vz1" else cal.values)
    casos.append({"canal": canal, "refs": refs, "colunas": cols,
                  "medidas": [{"media": p.media, "rms_ca": p.rms_ca, "freq": f(p.freq), "n": p.n} for p in pontos],
                  "ajuste": {"angular": aj.angular, "linear": aj.linear, "r2": aj.r2, "residuos": aj.residuos, "avisos": aj.avisos},
                  "cnf": cb.gravar_cnf((AQUI.parent / "calibracao" / "SAPV4.CNF").read_text("latin-1"), novos,
                                       cb.comentario(canal, pontos, aj, quando)),
                  "csv": cb.registro_csv(canal, pontos, aj, (cal[f"Angular{canal}"], cal[f"Linear{canal}"]), quando)})
ref["calibracao"] = casos
ref["num_cnf"] = [[x, cb.num_cnf(x)] for x in (0.00301, -12.0, 1 / 3, 1.5e-6, 123456789.5, -0.000123456789, 4.577706569)]
(AQUI / "referencias.json").write_text(json.dumps(ref, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("referencias.json:", (AQUI / "referencias.json").stat().st_size, "bytes")
