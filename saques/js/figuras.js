// figuras.js - figuras do modulo SAQUES (canvas, sem bibliotecas), com os paineis de
// comum/js/graficos.js: a mesma figura aparece na tela e vira o PNG gravado.
import { painel, novaFigura, maxF } from "../../comum/js/graficos.js";
import { FS } from "./nucleo.js";

export const COR_FONTE = { 1: "rgb(0,0,205)", 2: "rgb(220,0,0)" };
const ROT = { U: ["tensão", "V"], I: ["corrente", "A"], Va: ["vel. do arame", "m/min"], Vz: ["vazão de gás", "l/min"] };

function faixaY(a) {
  let mn = Infinity, mx = -Infinity;
  for (const v of a) { if (v < mn) mn = v; if (v > mx) mx = v; }
  if (!Number.isFinite(mn)) return [0, 1];
  if (mx - mn < 1e-6) return [mn - 1, mx + 1];
  const d = mx - mn; return [mn - 0.06 * d, mx + 0.08 * d];
}

// Sinais da faixa (U, I, Va, Vz) empilhados; t0 = tempo do primeiro ponto [s]
export function figuraInstantaneos(r, t0, titulo) {
  const canais = ["U", "I", "Va", "Vz"], W = 1200, H = 210 * canais.length + 20;
  const { c, ctx } = novaFigura(W, H);
  const n = r.inst.U.length, t = Float64Array.from({ length: n }, (_, k) => t0 + k / FS);
  canais.forEach((k, j) => {
    painel(ctx, { x: 0, y: j * 210 + 10, w: W, h: 210 }, {
      titulo: j === 0 ? titulo : "", xlabel: j === canais.length - 1 ? "t [s]" : "", ylabel: `${ROT[k][0]} [${ROT[k][1]}]`,
      xlim: [t[0], t[n - 1]], ylim: faixaY(r.inst[k]), series: [{ x: t, y: r.inst[k], cor: COR_FONTE[r.f], largura: 1 }],
    });
  });
  return c;
}

// Forma de onda: janela curta (padrao 0,2 s) no meio da faixa, tensao e corrente
export function figuraForma(r, t0, titulo, jan = 0.2) {
  const n = r.inst.U.length, m = Math.min(n, Math.round(jan * FS)), a = Math.max(0, Math.floor((n - m) / 2));
  const t = Float64Array.from({ length: m }, (_, k) => (t0 + (a + k) / FS));
  const { c, ctx } = novaFigura(1200, 520);
  ["U", "I"].forEach((k, j) => {
    const y = r.inst[k].subarray(a, a + m);
    const T = painel(ctx, { x: 0, y: j * 255 + 5, w: 1200, h: 255 }, {
      titulo: j === 0 ? titulo : "", xlabel: j ? "t [s]" : "", ylabel: `${ROT[k][0]} [${ROT[k][1]}]`,
      xlim: [t[0], t[m - 1]], ylim: faixaY(y), series: [{ x: t, y, cor: COR_FONTE[r.f], largura: 1.3 }],
    });
    const lim = k === "U" ? [[r.res.uLim, "rgb(0,128,0)"], [r.res.uAlto, "rgb(230,120,0)"]] : [[r.res.iLim, "rgb(0,128,0)"]];
    for (const [v, cor] of lim) {
      if (!Number.isFinite(v)) continue;
      ctx.save(); ctx.strokeStyle = cor; ctx.setLineDash([8, 5]); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(T.X0, T.py(v)); ctx.lineTo(T.X1, T.py(v)); ctx.stroke(); ctx.restore();
    }
  });
  return c;
}

// Ciclo U x I: janela de 0,4 s no meio da faixa (linha; muitos pontos viram mancha)
export function figuraUxI(r, titulo, jan = 0.4) {
  const n = r.inst.U.length, m = Math.min(n, Math.round(jan * FS)), a = Math.max(0, Math.floor((n - m) / 2));
  const x = r.inst.I.subarray(a, a + m), y = r.inst.U.subarray(a, a + m);
  const { c, ctx } = novaFigura(800, 640);
  painel(ctx, { x: 0, y: 0, w: 800, h: 640 }, {
    titulo, xlabel: "corrente [A]", ylabel: "tensão [V]", xlim: faixaY(x), ylim: faixaY(y),
    series: [{ x, y, cor: COR_FONTE[r.f], largura: 0.8 }],
  });
  return c;
}

// Histogramas T, Tc, Ta e Ip (grade 2 x 2)
export function figuraHistogramas(r, titulo) {
  const chaves = ["T", "Tc", "Ta", "Ip"], W = 1200, H = 760;
  const { c, ctx } = novaFigura(W, H);
  ctx.font = "600 15px system-ui, sans-serif"; ctx.fillStyle = "#111"; ctx.textAlign = "center"; ctx.fillText(titulo, W / 2, 18);
  chaves.forEach((k, j) => {
    const h = r.hist[k], R = { x: (j % 2) * (W / 2), y: 26 + Math.floor(j / 2) * ((H - 26) / 2), w: W / 2, h: (H - 26) / 2 };
    const { bordas, cont, larg } = classesDe(h);
    const xs = cont.map((_, q) => (bordas[q] + bordas[q + 1]) / 2);
    painel(ctx, R, {
      titulo: `${h.nome} (n = ${h.n})`, xlabel: `${k} [${h.un}]`, ylabel: "ocorrências",
      xlim: [bordas[0], bordas[bordas.length - 1]], ylim: [0, maxF(cont) * 1.12],
      barras: { x: xs, Y: [cont], cores: [COR_FONTE[r.f]], rotulos: [""], larg: larg * 0.9 },
    });
  });
  return c;
}
// classes de largura fixa; acima de 60 classes, a largura cresce (so na figura)
function classesDe(h) {
  if (!h.v.length) return { bordas: [0, h.larg], cont: [0], larg: h.larg };
  let mn = Infinity, mx = -Infinity; for (const v of h.v) { if (v < mn) mn = v; if (v > mx) mx = v; }
  let larg = h.larg; while ((mx - mn) / larg > 60) larg *= 2;
  const lo = Math.floor(mn / larg) * larg, nb = Math.max(1, Math.ceil((mx - lo) / larg + 1e-9) + (mx === lo ? 1 : 0)), cont = new Array(nb).fill(0);
  for (const v of h.v) cont[Math.min(nb - 1, Math.floor((v - lo) / larg + 1e-9))]++;
  return { bordas: Array.from({ length: nb + 1 }, (_, q) => lo + q * larg), cont, larg };
}

// Medias ao longo do tempo: tensao, corrente e potencia (paineis separados, sem eixo duplo)
export function figuraMedias(r, titulo) {
  const m = r.medias, lin = [["Um", "tensão média [V]"], ["Im", "corrente média [A]"], ["P", "potência [kW]"]];
  const { c, ctx } = novaFigura(1200, 680);
  const t = m.t, xl = t.length > 1 ? [t[0], t[t.length - 1]] : [t[0] - 0.5, t[0] + 0.5];
  lin.forEach(([k, rot], j) => {
    painel(ctx, { x: 0, y: j * 222 + 6, w: 1200, h: 222 }, {
      titulo: j === 0 ? titulo : "", xlabel: j === 2 ? "t [s]" : "", ylabel: rot, xlim: xl, ylim: faixaY(m[k]),
      series: [{ x: t, y: m[k], cor: COR_FONTE[r.f], marca: t.length <= 60 ? "o" : null, tam: 5, largura: 1.5 }],
    });
  });
  return c;
}

// Osciloscopio da aquisicao ao vivo (tela pequena): U e I das fontes em uso
export function desenharAoVivo(cv, sig, fontes) {
  const ctx = cv.getContext("2d"), W = cv.width, H = cv.height, n = sig.U1.length;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
  if (!n) return;
  const t = Float64Array.from({ length: n }, (_, k) => k / FS * 1000);
  ["U", "I"].forEach((k, j) => {
    const series = fontes.map((f) => ({ x: t, y: sig[k + f], cor: COR_FONTE[f], largura: 1 }));
    const todos = fontes.flatMap((f) => [...faixaY(sig[k + f])]);
    painel(ctx, { x: 0, y: j * H / 2, w: W, h: H / 2 }, {
      xlabel: j ? "últimos ms" : "", ylabel: `${ROT[k][0]} [${ROT[k][1]}]`, xlim: [0, t[n - 1]],
      ylim: [Math.min(...todos), Math.max(...todos)], series,
    });
  });
}
