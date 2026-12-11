// figuras.js - figuras do modulo de tracao: curva tensao-deformacao (com o detalhe do trecho
// elastico) e comparacao dos corpos de prova da rodada
import { painel, novaFigura, ESTILOS } from "../../comum/js/graficos.js";

const AZUL = "rgb(0,0,205)", CINZA = "rgb(120,120,120)", PRETO = "rgb(20,20,20)", VERM = "rgb(220,0,0)", VERDE = "rgb(0,128,0)", ROXO = "rgb(190,0,190)";
const pct = (a) => Float64Array.from(a, (v) => 100 * v);
const vg = (v, d) => v.toFixed(d).replace(".", ",");
const ponto = (x, y, cor, marca, rotulo, tam = 10) => ({ x: [x], y: [y], cor, marca, tam, soMarca: true, rotulo });

// R: resultado de analisarFaixa; q: {offset [%], corda, fonte}; real: desenhar a curva real
export function figuraCurva(R, q, real = true) {
  const W = 1300, H = 560, { c, ctx } = novaFigura(W, H);
  const e = pct(R.curva.e), s = R.curva.s, n = e.length, E = R.E / 100;    // E por % de deformacao
  const emax = e[n - 1], smax = Math.max(...s, real ? Math.max(...R.real.s) : 0);
  const marcas = [];
  if (R.Rp) marcas.push(ponto(100 * R.Rp.e, R.Rp.s, VERDE, "o", `Rp${vg(q.offset, 1)} = ${vg(R.Rp.s, 0)} MPa`));
  if (Number.isFinite(R.ReH)) marcas.push(ponto(100 * R.curva.e[R.curva.s.indexOf(R.ReH)], R.ReH, ROXO, "v", `ReH = ${vg(R.ReH, 0)} MPa`));
  if (Number.isFinite(R.sy)) marcas.push(ponto(100 * R.ey, R.sy, ROXO, "v", `σy = ${vg(R.sy, 1)} MPa`));
  marcas.push(ponto(e[R.km], s[R.km], VERM, "^", `${R.material === "metal" ? "Rm" : "σm"} = ${vg(R.sm, R.material === "metal" ? 0 : 1)} MPa`));
  marcas.push(ponto(e[n - 1], s[n - 1], PRETO, "x", `ruptura: ε = ${vg(e[n - 1], 2)} %`));
  const linhaE = (e0, sAte, rot, traco) => ({ x: [e0, e0 + sAte / E], y: [0, sAte], cor: CINZA, largura: 1.5, traco, rotulo: rot });
  const ap = q.fonte === "travessa" && !R.comRef ? " aparente" : "";
  const med = R.medida && q.folga ? [{ x: pct(R.medida.e), y: R.medida.s, cor: "rgb(170,170,170)", largura: 1, rotulo: "medida (folga não trocada pela reta)" }] : [];
  const seriesComuns = [
    ...med,
    { x: e, y: s, cor: AZUL, largura: 2, rotulo: "curva de engenharia" },
    linhaE(0, smax * 0.95, `E${ap} = ${vg(R.E / 1000, 1)} GPa`, "--"),
  ];
  if (R.material === "metal") seriesComuns.push(linhaE(q.offset, R.Rp ? R.Rp.s * 1.08 : smax * 0.9, `paralela a ${vg(q.offset, 1)} %`, ":"));
  const sReal = real && R.real.e.length > 1 ? [{ x: pct(R.real.e), y: R.real.s, cor: "rgb(230,120,0)", largura: 1.5, traco: "--", rotulo: "curva real (até Fm)" }] : [];
  painel(ctx, { x: 0, y: 0, w: W * 0.6, h: H }, {
    titulo: `${R.rotulo} - curva tensão-deformação`, xlabel: "ε: deformação [%]", ylabel: "σ: tensão [MPa]",
    xlim: [Math.min(0, ...(med.length ? [Math.min(...med[0].x)] : [0])), emax * 1.05 || 1], ylim: [0, smax * 1.15 || 1], legenda: "se",
    series: [...seriesComuns, ...sReal, ...marcas],
  });
  // detalhe: trecho elastico (pontos usados na regressao em destaque) e o limite de escoamento
  const kA = Math.max(0, R.curva.s.findIndex((v) => v >= R.fit.lo * R.sm)), kB = Math.max(kA, R.curva.s.findIndex((v) => v > R.fit.hi * R.sm) - 1);
  const eDet = Math.max(R.Rp ? 1.6 * 100 * R.Rp.e : 0, Number.isFinite(R.ey) ? 1.5 * 100 * R.ey : 0, (R.material !== "metal" ? 1.4 * q.corda[R.material][1] : 0), e[Math.min(n - 1, kB + 1)] * 1.6, e[R.km] * (R.material === "metal" && !R.Rp ? 1.05 : 0));
  const eLim = Math.min(eDet || emax, emax * 1.02);
  let sLim = 0; for (let k = 0; k < n && e[k] <= eLim; k++) sLim = Math.max(sLim, s[k]);
  const det = [{ x: e, y: s, cor: AZUL, largura: 1.5, rotulo: "curva" },
    { x: e.subarray(kA, kB + 1), y: s.subarray(kA, kB + 1), cor: AZUL, marca: "o", tam: 5, soMarca: true, rotulo: `pontos da regressão (R² = ${vg(R.fit.r2, 4)})` },
    linhaE(0, sLim * 1.05, "reta elástica", "--")];
  if (R.material === "metal") det.push(linhaE(q.offset, sLim * 1.05, `paralela a ${vg(q.offset, 1)} %`, ":"));
  else {
    const [a, b] = q.corda[R.material], sa = interp(e, s, a), sb = interp(e, s, b);
    if (Number.isFinite(sa) && Number.isFinite(sb)) det.push({ x: [a, b], y: [sa, sb], cor: VERM, marca: "s", tam: 7, largura: 2, rotulo: `corda ${vg(a, 2)}–${vg(b, 2)} %` });
  }
  painel(ctx, { x: W * 0.6, y: 0, w: W * 0.4, h: H }, {
    titulo: "Detalhe: trecho elástico", xlabel: "ε: deformação [%]", ylabel: "σ: tensão [MPa]",
    xlim: [0, eLim || 1], ylim: [0, sLim * 1.15 || 1], legenda: "nw",
    series: [...det, ...marcas.filter((m) => m.x[0] <= eLim)].map((x) => ({ ...x, rotulo: x.marca && x.soMarca && x.tam !== 5 ? undefined : x.rotulo })),
  });
  return c;
}
function interp(x, y, xv) {
  for (let i = 0; i < x.length - 1; i++) if ((x[i] - xv) * (x[i + 1] - xv) <= 0 && x[i + 1] !== x[i]) return y[i] + (y[i + 1] - y[i]) * (xv - x[i]) / (x[i + 1] - x[i]);
  return NaN;
}

// Curvas de todos os CPs da rodada
export function figuraComparacao(lista, titulo) {
  const { c, ctx } = novaFigura(1100, 600);
  let emax = 0, smax = 0;
  for (const R of lista) { emax = Math.max(emax, 100 * R.curva.e[R.curva.e.length - 1]); smax = Math.max(smax, R.sm); }
  painel(ctx, { x: 0, y: 0, w: 1100, h: 600 }, {
    titulo, xlabel: "ε: deformação [%]", ylabel: "σ: tensão [MPa]", xlim: [0, emax * 1.05 || 1], ylim: [0, smax * 1.15 || 1], legenda: "se",
    series: lista.map((R, i) => { const st = ESTILOS[i % ESTILOS.length]; return { x: pct(R.curva.e), y: R.curva.s, cor: st.cor, marca: st.marca, tam: st.tam, nMarc: 12, largura: 1.6, rotulo: R.rotulo }; }),
  });
  return c;
}
