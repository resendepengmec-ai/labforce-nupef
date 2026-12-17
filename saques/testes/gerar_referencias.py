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
(AQUI / "referencias.json").write_text(json.dumps(ref, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("referencias.json:", (AQUI / "referencias.json").stat().st_size, "bytes")
