// graficos.js - graficos em <canvas> sem bibliotecas (comum aos modulos): series com cor + marcador
// distintos (mesmos estilos da v5.3.3), barras agrupadas, eixo log, linhas de
// limite e legenda. A mesma figura aparece na tela e vira o PNG gravado.

export const ESTILOS = [
  { cor: "rgb(0,0,205)", marca: "o", tam: 6 }, { cor: "rgb(0,128,0)", marca: "x", tam: 7 },
  { cor: "rgb(220,0,0)", marca: "^", tam: 9 }, { cor: "rgb(190,0,190)", marca: "s", tam: 6 },
  { cor: "rgb(230,120,0)", marca: "d", tam: 8 }, { cor: "rgb(0,0,0)", marca: "v", tam: 9 },
];
const FONTE = "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";

// ---- tamanho do texto dos graficos (ferramenta A− / A+ de todos os modulos) ----
// Fator sobre os tamanhos de fonte do desenho (1 = padrao), guardado no navegador e comum a
// todos os modulos. Margens, legenda e espacamento dos ticks acompanham o fator. Ao mudar,
// o evento "labforce:fonte" redesenha as figuras na tela (figuraViva) e a selecao de faixas.
const CHAVE_FONTE = "labforce-fonte-graficos";
export const FONTE_MIN = 0.7, FONTE_MAX = 2;
let kF = (() => { try { const v = Number(localStorage.getItem(CHAVE_FONTE)); return v >= FONTE_MIN && v <= FONTE_MAX ? v : 1; } catch { return 1; } })();
export const escalaFonte = () => kF;
export const fpx = (tam) => Math.round(tam * kF * 10) / 10;                 // tamanho do desenho -> px com o fator
export const fonte = (tam, peso = 400) => `${peso} ${fpx(tam)}px ${FONTE}`;
let espera = 0;
export function definirEscalaFonte(k) {
  kF = Math.min(FONTE_MAX, Math.max(FONTE_MIN, Math.round(k * 100) / 100));
  try { localStorage.setItem(CHAVE_FONTE, String(kF)); } catch { /* sem armazenamento */ }
  clearTimeout(espera);                     // varios cliques seguidos: redesenha uma vez so
  espera = setTimeout(() => globalThis.dispatchEvent?.(new Event("labforce:fonte")), 250);
  return kF;
}
export function aoMudarFonte(fn) {
  globalThis.addEventListener?.("labforce:fonte", fn);
  return () => globalThis.removeEventListener?.("labforce:fonte", fn);
}
// Figura na tela que se redesenha quando o texto muda: construir() -> canvas (novo a cada
// chamada, com os mesmos dados). aoTrocar(novo) roda depois de cada troca (ex.: regravar o PNG).
// A figura que saiu da tela (nova rodada) deixa de ser vigiada e libera os dados.
// inicial: canvas ja desenhado (quem precisa de mais coisas do primeiro desenho, como a tabela).
export function figuraViva(construir, aoTrocar, inicial) {
  let cv = inicial || construir(), k = kF, visto = false, espera = null;
  const t0 = Date.now();
  // A figura pode entrar na tela depois do evento (gravacoes antes de mostrar): espera ate 30 s.
  // Depois de mostrada, sair da tela desliga o vigia.
  const refazer = () => {
    espera = null;
    if (!cv.isConnected) {
      if (visto || Date.now() - t0 > 30000) parar(); else espera = setTimeout(refazer, 250);
      return;
    }
    visto = true;
    if (k === kF) return;
    k = kF;
    const nova = construir();
    for (const a of ["role", "aria-label", "title", "tabindex", "hidden"]) { const v = cv.getAttribute(a); if (v !== null) nova.setAttribute(a, v); }
    nova.classList.add(...cv.classList);
    cv.replaceWith(nova); cv = nova;
    if (aoTrocar) Promise.resolve(aoTrocar(nova)).catch((e) => console.error(e));
  };
  const parar = aoMudarFonte(() => { if (!espera) refazer(); });
  return cv;
}

// ---- ticks ---------------------------------------------------------------
export function ticksLineares(a, b, n = 6) {
  if (!(b > a)) { const d = Math.abs(a) || 1; a -= d * 0.5; b += d * 0.5; }
  const bruto = (b - a) / n, p = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => (b - a) / s <= n) || 10 * p;
  const t = [];
  for (let v = Math.ceil(a / passo - 1e-9) * passo; v <= b + passo * 1e-9; v += passo) t.push(Math.abs(v) < passo * 1e-9 ? 0 : v);
  return { t, passo };
}
export function fmtTick(v, passo) {
  const dec = Math.max(0, -Math.floor(Math.log10(passo) + 1e-9));
  return v.toFixed(Math.min(dec + (passo / 10 ** Math.floor(Math.log10(passo)) === 2.5 ? 1 : 0), 6)).replace(".", ",");
}

// ---- marcadores ----------------------------------------------------------
export function marcador(ctx, x, y, tipo, tam, cor) {
  const r = tam / 2;
  ctx.save(); ctx.fillStyle = cor; ctx.strokeStyle = cor; ctx.lineWidth = 1.6; ctx.setLineDash([]);
  ctx.beginPath();
  switch (tipo) {
    case "o": ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fill(); break;
    case "x": ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); ctx.stroke(); break;
    case "^": ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); ctx.closePath(); ctx.fill(); break;
    case "v": ctx.moveTo(x, y + r); ctx.lineTo(x + r, y - r * 0.8); ctx.lineTo(x - r, y - r * 0.8); ctx.closePath(); ctx.fill(); break;
    case "s": ctx.rect(x - r, y - r, 2 * r, 2 * r); ctx.fill(); break;
    case "d": ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); ctx.fill(); break;
  }
  ctx.restore();
}
const tracos = { "-": [], "--": [9, 6], ":": [2, 4] };

// ---- painel --------------------------------------------------------------
// cfg: {titulo, xlabel, ylabel, xlim:[a,b], ylim:[a,b], logY, xticks:{pos,rot}, yticks:{pos,rot},
//       series:[{x, y, cor, marca, tam, traco, largura, nMarc, rotulo, soMarca}],
//       barras:{x, Y:[[...serie1],[...]], cores, rotulos, larg}, legenda:"ne"|"nw"|"se"}
export function painel(ctx, R, cfg) {
  const k = kF, m = { e: Math.round(30 + 44 * k), d: 16, s: Math.round(12 + 22 * k), i: Math.round(12 + 38 * k) };   // k = 1: 74, 16, 34, 50
  const X0 = R.x + m.e, X1 = R.x + R.w - m.d, Y0 = R.y + m.s, Y1 = R.y + R.h - m.i;
  let [xa, xb] = cfg.xlim, [ya, yb] = cfg.ylim;
  if (!(xb > xa)) xb = xa + 1;
  if (cfg.logY) { ya = Math.log10(ya); yb = Math.log10(yb); }
  if (!(yb > ya)) yb = ya + 1;
  const px = (x) => X0 + (x - xa) / (xb - xa) * (X1 - X0);
  const py = (y) => Y1 - ((cfg.logY ? Math.log10(Math.max(y, 1e-300)) : y) - ya) / (yb - ya) * (Y1 - Y0);
  ctx.save();
  ctx.fillStyle = "#fff"; ctx.fillRect(R.x, R.y, R.w, R.h);
  ctx.font = fonte(13); ctx.fillStyle = "#222"; ctx.strokeStyle = "#ddd"; ctx.lineWidth = 1;
  // grade e ticks
  ctx.textAlign = "right"; ctx.textBaseline = "middle";
  if (cfg.logY) {
    for (let e = Math.ceil(ya); e <= Math.floor(yb); e++) {
      const y = py(10 ** e); ctx.beginPath(); ctx.moveTo(X0, y); ctx.lineTo(X1, y); ctx.stroke();
      ctx.fillText(e >= -3 && e <= 4 ? String(10 ** e).replace(".", ",") : `1e${e}`, X0 - 6, y);
    }
  } else if (cfg.yticks) {
    cfg.yticks.pos.forEach((v, i) => { const y = py(v); ctx.beginPath(); ctx.moveTo(X0, y); ctx.lineTo(X1, y); ctx.stroke(); ctx.fillText(cfg.yticks.rot[i], X0 - 6, y); });
  } else {
    const { t, passo } = ticksLineares(ya, yb, Math.max(3, Math.round((Y1 - Y0) / (55 * k))));
    for (const v of t) { const y = py(v); if (y < Y0 - 1 || y > Y1 + 1) continue;
      ctx.beginPath(); ctx.moveTo(X0, y); ctx.lineTo(X1, y); ctx.stroke(); ctx.fillText(fmtTick(v, passo), X0 - 6, y); }
  }
  ctx.textAlign = "center"; ctx.textBaseline = "top";
  if (cfg.xticks) {
    cfg.xticks.pos.forEach((x, i) => { const X = px(x); ctx.fillText(cfg.xticks.rot[i], X, Y1 + 6); });
  } else {
    const { t, passo } = ticksLineares(xa, xb, Math.max(3, Math.round((X1 - X0) / (90 * k))));
    for (const v of t) { const X = px(v); if (X < X0 - 1 || X > X1 + 1) continue;
      ctx.beginPath(); ctx.moveTo(X, Y0); ctx.lineTo(X, Y1); ctx.stroke(); ctx.fillText(fmtTick(v, passo), X, Y1 + 6); }
  }
  // rotulos
  ctx.fillStyle = "#111"; ctx.font = fonte(14, 600); ctx.fillText(cfg.titulo || "", (X0 + X1) / 2, R.y + 8);
  ctx.font = fonte(13); ctx.fillText(cfg.xlabel || "", (X0 + X1) / 2, Y1 + 6 + 20 * k);
  ctx.save(); ctx.translate(R.x + 16 * k, (Y0 + Y1) / 2); ctx.rotate(-Math.PI / 2); ctx.textBaseline = "middle";
  ctx.fillText(cfg.ylabel || "", 0, 0); ctx.restore();
  // dados (recortados na area)
  ctx.save(); ctx.beginPath(); ctx.rect(X0, Y0, X1 - X0, Y1 - Y0); ctx.clip();
  const leg = [];
  if (cfg.barras) {
    const B = cfg.barras, ns = B.Y.length, larg = (B.larg || 0.8) / ns;
    B.Y.forEach((serie, s) => {
      ctx.fillStyle = B.cores[s];
      serie.forEach((v, i) => {
        const xc = B.x[i] - (B.larg || 0.8) / 2 + (s + 0.5) * larg;
        const xl = px(xc - larg / 2), xr = px(xc + larg / 2), yv = py(Math.max(v, 0)), y0 = py(0);
        ctx.fillRect(xl, Math.min(yv, y0), Math.max(xr - xl - 1, 1), Math.abs(y0 - yv));
      });
      if (B.rotulos[s]) leg.push({ rotulo: B.rotulos[s], cor: B.cores[s], barra: true });
    });
  }
  for (const S of cfg.series || []) {
    const n = S.y.length;
    ctx.strokeStyle = S.cor; ctx.lineWidth = S.largura || 1.5; ctx.setLineDash(tracos[S.traco || "-"] || []);
    if (!S.soMarca) {
      ctx.beginPath();
      // decima por pixel (min/max) quando ha muitos pontos
      if (n > 4 * (X1 - X0)) {
        let col = -1, mn = 0, mx = 0, primeiro = true;
        const flush = () => { if (col < 0) return; const X = col + 0.5;
          if (primeiro) { ctx.moveTo(X, py(mn)); primeiro = false; } else ctx.lineTo(X, py(mn)); ctx.lineTo(X, py(mx)); };
        for (let i = 0; i < n; i++) {
          const c = Math.floor(px(S.x[i])), v = S.y[i];
          if (c !== col) { flush(); col = c; mn = v; mx = v; } else { if (v < mn) mn = v; if (v > mx) mx = v; }
        }
        flush();
      } else {
        for (let i = 0; i < n; i++) { const X = px(S.x[i]), Y = py(S.y[i]); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }
      }
      ctx.stroke();
    }
    if (S.marca) {
      let idx;
      if (S.nMarc && n > S.nMarc) {
        const k0 = S.desloc || 0; idx = [];
        for (let j = 0; j < S.nMarc; j++) idx.push(Math.round(k0 + j * (n - 1 - k0) / (S.nMarc - 1)));
      } else idx = Array.from({ length: n }, (_, i) => i);
      for (const i of idx) marcador(ctx, px(S.x[i]), py(S.y[i]), S.marca, S.tam || 7, S.cor);
    }
    if (S.rotulo) leg.push(S);
  }
  ctx.restore();
  ctx.setLineDash([]); ctx.strokeStyle = "#555"; ctx.lineWidth = 1; ctx.strokeRect(X0, Y0, X1 - X0, Y1 - Y0);
  // legenda
  if (leg.length) {
    ctx.font = fonte(12); ctx.textAlign = "left"; ctx.textBaseline = "middle";
    const lw = Math.max(...leg.map((l) => ctx.measureText(l.rotulo).width)) + 46, lh = 17 * k;
    const lx = cfg.legenda === "nw" ? X0 + 8 : X1 - lw - 8, ly = cfg.legenda === "se" ? Y1 - leg.length * lh - 16 : Y0 + 8;   // se: canto inferior direito
    ctx.fillStyle = "rgba(255,255,255,0.92)"; ctx.fillRect(lx, ly, lw, leg.length * lh + 8);
    ctx.strokeStyle = "#999"; ctx.strokeRect(lx, ly, lw, leg.length * lh + 8);
    leg.forEach((l, i) => {
      const y = ly + 4 + lh * (i + 0.5);
      if (l.barra) { ctx.fillStyle = l.cor; ctx.fillRect(lx + 8, y - 5, 22, 10); }
      else {
        if (!l.soMarca) { ctx.strokeStyle = l.cor; ctx.lineWidth = l.largura || 1.5; ctx.setLineDash(tracos[l.traco || "-"] || []);
          ctx.beginPath(); ctx.moveTo(lx + 6, y); ctx.lineTo(lx + 32, y); ctx.stroke(); ctx.setLineDash([]); }
        if (l.marca) marcador(ctx, lx + 19, y, l.marca, l.tam || 7, l.cor);
      }
      ctx.fillStyle = "#111"; ctx.fillText(l.rotulo, lx + 40, y);
    });
  }
  ctx.restore();
  return { px, py, X0, X1, Y0, Y1, xa, xb, inv: (X) => xa + (X - X0) / (X1 - X0) * (xb - xa) };
}

// escala: pixels do canvas por unidade do desenho (1 = como antes). Com escala 3 uma figura
// de 1000 unidades vira um PNG de 3000 px (300 dpi em 10 polegadas), com o mesmo desenho.
export function novaFigura(w, h, escala = 1) {
  const c = document.createElement("canvas");
  c.width = Math.round(w * escala); c.height = Math.round(h * escala); c.className = "figura"; c.dataset.larg = w;
  const ctx = c.getContext("2d"); ctx.scale(escala, escala); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  return { c, ctx };
}

export const paraPNG = (c) => new Promise((ok) => c.toBlob(ok, "image/png"));

// Figuras de uma faixa: lista de [arquivo | null, construir]. Grava as que tem arquivo e deixa
// todas vivas: ao mudar o texto dos graficos, redesenha na tela e regrava o PNG no destino.
// Devolve os canvas, na ordem, para a tela.
export async function figurasVivas(lista, destino) {
  const out = [];
  for (const [arq, construir] of lista) {
    const cv = figuraViva(construir, arq ? async (nova) => destino.gravar(arq, await paraPNG(nova)) : null);
    if (arq) await destino.gravar(arq, await paraPNG(cv));
    out.push(cv);
  }
  return out;
}

export const serie = (x, y, k, rotulo, extra = {}) => ({ x, y, cor: ESTILOS[k].cor, marca: ESTILOS[k].marca, tam: ESTILOS[k].tam, rotulo, ...extra });
export const hlin = (x0, x1, v, cor, traco, rotulo) => ({ x: [x0, x1], y: [v, v], cor, traco, largura: 2, rotulo });
// Maximo e minimo positivo por laco: Math.max(...v) estoura a pilha acima de ~100 mil valores.
// Aceitam numeros, arrays e Float64Array aninhados; ignoram NaN e infinitos.
function percorre(v, f) {
  if (typeof v === "number") { if (Number.isFinite(v)) f(v); } else if (v && v.length !== undefined) for (const x of v) percorre(x, f);
}
export function maxF(...a) { let m = 1e-6; percorre(a, (v) => { if (v > m) m = v; }); return m; }
export function minPos(...a) { let m = Infinity; percorre(a, (v) => { if (v > 0 && v < m) m = v; }); return m; }

// Sinal com as faixas escolhidas (registro da selecao): <ensaio>_faixas.png
// series: [{y, cor, rotulo}] sobre o vetor de tempo t
export function figuraFaixas(t, series, faixas, titulo, rotY) {
  const { c, ctx } = novaFigura(1200, 500);
  let mn = Infinity, mx = -Infinity;
  for (const S of series) for (let i = 0; i < S.y.length; i++) { if (S.y[i] < mn) mn = S.y[i]; if (S.y[i] > mx) mx = S.y[i]; }
  const d = (mx - mn) || Math.abs(mx) || 1;
  const T = painel(ctx, { x: 0, y: 0, w: 1200, h: 500 }, {
    titulo, xlabel: "t [s]", ylabel: rotY, xlim: [t[0], t[t.length - 1]],
    ylim: [mn - 0.05 * d, mx + 0.12 * d], legenda: series.length > 1 ? "ne" : undefined,
    series: series.map((S) => ({ x: t, y: S.y, cor: S.cor, largura: 1, rotulo: series.length > 1 ? S.rotulo : undefined })),
  });
  desenharFaixas(ctx, T, faixas, t);
  return c;
}

// t: tempo de cada amostra (no modulo de forcas vem do arquivo e pode ter passo irregular)
// Rotulos das faixas escalonados em linhas: faixas estreitas e vizinhas (impactos curtos, ate 10
// faixas por ensaio) nao sobrepoem "f1 (curta)" e "f2 (curta)".
export function desenharFaixas(ctx, T, faixas, t) {
  ctx.save();
  const fimLinha = [];                       // x final do ultimo rotulo de cada linha
  faixas.forEach((f) => {
    const cor = f.curta ? "rgb(150,150,150)" : ESTILOS[(f.num - 1) % 6].cor;
    const a = T.px(t[f.c1]), b = T.px(t[f.c2]);
    ctx.fillStyle = cor; ctx.globalAlpha = 0.12; ctx.fillRect(a, T.Y0, b - a, T.Y1 - T.Y0);
    ctx.globalAlpha = 1; ctx.strokeStyle = cor; ctx.lineWidth = 2;
    for (const X of [a, b]) { ctx.beginPath(); ctx.moveTo(X, T.Y0); ctx.lineTo(X, T.Y1); ctx.stroke(); }
    ctx.fillStyle = cor; ctx.font = fonte(13, 600); ctx.textAlign = "left"; ctx.textBaseline = "top";
    const rot = `f${f.num}${f.curta ? " (curta)" : ""}`, w = ctx.measureText(rot).width, x = Math.min(a + 4, T.X1 - w - 2);
    let lin = fimLinha.findIndex((fim) => x > fim + 6);
    if (lin < 0) { lin = fimLinha.length < 4 ? fimLinha.length : fimLinha.indexOf(Math.min(...fimLinha)); }
    fimLinha[lin] = x + w;
    ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.fillRect(x - 2, T.Y0 + 3 + 17 * kF * lin, w + 4, 16 * kF);
    ctx.fillStyle = cor; ctx.fillText(rot, x, T.Y0 + 4 + 17 * kF * lin);
  });
  ctx.restore();
}
