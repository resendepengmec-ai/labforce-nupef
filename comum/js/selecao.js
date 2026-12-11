// selecao.js - selecao de faixas de um ensaio (comum aos modulos).
// Formas equivalentes de marcar e ajustar cada limite:
//   - clique no grafico (o clique preenche o proximo limite vazio);
//   - arrasto de uma barra ja marcada (perto da barra o ponteiro vira <->);
//   - setas do teclado com o grafico em foco: movem a ultima barra tocada (Shift: 10 amostras);
//   - digitacao do tempo [s] na tabela (alternativa por teclado, WCAG 2.5.7).
// Desfazer (Ctrl+Z) volta cada mudanca ao valor anterior, inclusive os arrastos.
// Com zoom, os 2 primeiros limites delimitam a regiao de interesse; as faixas
// ficam limitadas a ela. Com zoom em cada faixa (zoomPorFaixa), cada faixa tem a
// sua regiao: a tela volta ao sinal completo depois de cada faixa, o usuario
// delimita a proxima regiao e marca a faixa dentro dela.
// Faixa com duracao nao maior que o intervalo de amostragem (dt = 1/fs; menos de MIN_AMOSTRAS
// amostras), ou menor que durMin (quando o modulo usa faixa minima), fica marcada "(curta)" e nao
// e analisada; as demais mantem o numero escolhido. O modulo de forcas usa durMin = 0: vale
// qualquer faixa maior que dt. Com el.durMin (campo da tela), o usuario
// muda a faixa minima ali mesmo, sem voltar a configuracao; el.aoDurMin(v) guarda o valor.
// Ensaios com impactos curtos (furacao, entrada da ferramenta) tem trechos de 0,05 s a 0,3 s.
import { painel, desenharFaixas, aoMudarFonte } from "./graficos.js";
import { virg, numero } from "./ui.js";

export const MIN_AMOSTRAS = 3;         // duracao > dt: pelo menos 2 intervalos de amostragem
export const MAX_FAIXAS = 10;
// segundos com ate 3 casas, sem zeros a direita: 0,05 / 0,5 / 1,25
const seg = (v) => String(Number(v.toFixed(3))).replace(".", ",");
// duracao de faixa: 3 casas abaixo de 1 s (impactos de 0,05 s a 0,3 s), 2 casas acima; igual na tabela e na mensagem
const dseg = (v) => virg(v, Math.abs(v) < 1 ? 3 : 2);

export function criarSelecao(el) {
  // el: {canvas, leitura, instrucao, tabela, btDesfazer, btReiniciar, aoMudar, durMin?, aoDurMin?}
  let S = null;

  function idx(tt) {                   // amostra mais proxima de tt (t crescente)
    const t = S.t; let a = 0, b = S.N - 1;
    if (tt <= t[0]) return 0;
    if (tt >= t[b]) return b;
    while (b - a > 1) { const m = (a + b) >> 1; if (t[m] <= tt) a = m; else b = m; }
    return tt - t[a] < t[b] - tt ? a : b;
  }

  // chave da regiao de interesse da faixa j: uma so ("z") ou uma por faixa ("z0", "z1"...)
  const chaveZoom = (j) => (S.zoomPorFaixa ? "z" + j : "z");
  function vagas() {                   // ordem de preenchimento dos limites
    const v = [];
    if (S.zoom && !S.zoomPorFaixa) v.push(["z", 0], ["z", 1]);
    for (let j = 0; j < S.n; j++) {
      if (S.zoom && S.zoomPorFaixa) v.push(["z" + j, 0], ["z" + j, 1]);
      v.push(["f" + j, 0], ["f" + j, 1]);
    }
    return v;
  }
  const valor = ([k, p]) => (S.lim[k] ? S.lim[k][p] : null);
  const definir = ([k, p], v) => { if (!S.lim[k]) S.lim[k] = [null, null]; S.lim[k][p] = v; };
  // muda um limite guardando o valor anterior no historico (Desfazer)
  const mudar = (ch, v) => { S.hist.push({ ch, v: valor(ch) }); definir(ch, v); S.ativo = ch; };
  // [i1, i2] de uma regiao completa (e com pelo menos 3 amostras), ou null
  function regiao(k) {
    const z = S.lim[k];
    if (!z || z[0] === null || z[1] === null) return null;
    const a = idx(Math.min(...z)), b = idx(Math.max(...z));
    return b - a < 2 ? null : [a, b];
  }

  function calcular() {
    const N = S.N, inteiro = [0, N - 1];
    S.faixas = [];
    for (let j = 0; j < S.n; j++) {
      const f = S.lim["f" + j];
      if (!f || f[0] === null || f[1] === null) continue;
      const [r1, r2] = (S.zoom && regiao(chaveZoom(j))) || inteiro;
      const c1 = Math.max(idx(Math.min(...f)), r1), c2 = Math.min(idx(Math.max(...f)), r2);
      const dur = S.t[c2] - S.t[c1], poucas = c2 - c1 + 1 < MIN_AMOSTRAS;
      // tolerancia de arredondamento: uma faixa de 0,05 s digitada nao vira 0,0499999 s e "curta"
      S.faixas.push({ c1, c2, num: j + 1, dur, poucas, curta: dur < S.durMin - 1e-9 * Math.max(1, S.durMin) || poucas });
    }
    const prox = vagas().find((v) => valor(v) === null);
    S.prox = prox || null;
    S.pronto = !prox && S.faixas.some((f) => !f.curta);
    // vista: zoom unico fica na regiao; zoom por faixa so enquanto se marca a faixa dela
    // (depois volta ao sinal completo para delimitar a proxima regiao)
    let vista = null;
    if (S.zoom && !S.zoomPorFaixa) vista = regiao("z");
    else if (S.zoom && prox && prox[0][0] === "f") vista = regiao(chaveZoom(Number(prox[0].slice(1))));
    S.zoomFeito = !!vista;
    S.vistaFaixa = S.zoomPorFaixa && vista ? Number(prox[0].slice(1)) + 1 : null;
    [S.i1, S.i2] = vista || inteiro;
  }

  function mensagem() {
    const p = S.prox;
    let m;
    if (p && p[0][0] === "z" && S.zoomPorFaixa) m = `Região de interesse da faixa ${Number(p[0].slice(1)) + 1} de ${S.n}: clique no ${p[1] ? "FIM" : "INÍCIO"} da região (ou digite o tempo na tabela).`;
    else if (p && p[0] === "z") m = `Região de interesse: clique no ${p[1] ? "FIM" : "INÍCIO"} da região (ou digite o tempo na tabela).`;
    else if (p) m = `Faixa ${Number(p[0].slice(1)) + 1} de ${S.n}: clique no ${p[1] ? "FIM" : "INÍCIO"} da faixa (ou digite o tempo na tabela).`;
    else m = S.pronto ? `${S.n > 1 ? "Faixas prontas" : "Faixa pronta"}. Para ajustar, arraste as barras no gráfico (ou use as setas do teclado com o gráfico em foco, ou digite os tempos na tabela). Depois clique em “${S.botao || "Analisar faixas"}”.`
      : "Nenhuma faixa válida: todas são curtas.";
    const curtas = S.faixas.filter((f) => f.curta);
    if (curtas.length) {
      const porDur = curtas.filter((f) => !f.poucas), porAm = curtas.filter((f) => f.poucas);
      if (porDur.length) m += ` ${porDur.map((f) => `f${f.num} (${dseg(f.dur)} s)`).join(", ")}: menor${porDur.length > 1 ? "es" : ""} que a faixa mínima de ${seg(S.durMin)} s.`;
      if (porAm.length) m += ` ${porAm.map((f) => `f${f.num}`).join(", ")}: duração não maior que o intervalo de amostragem Δt = ${String(Number((1 / S.fs).toPrecision(3))).replace(".", ",")} s (marque pelo menos ${MIN_AMOSTRAS} amostras).`;
      m += ` ${curtas.length > 1 ? "Essas faixas não serão analisadas" : "Essa faixa não será analisada"}.`;
      if (porDur.length) m += el.durMin ? " Para analisar, reduza a “Faixa mínima” abaixo do gráfico ou aumente a faixa na tabela." : " Para analisar, aumente a faixa na tabela ou reduza a faixa mínima em Parâmetros avançados (etapa 2).";
      else m += " Para analisar, aumente a faixa na tabela.";
    }
    el.instrucao.textContent = m;
  }

  function tabela() {
    const tb = el.tabela; tb.replaceChildren();
    const cab = tb.createTHead().insertRow();
    for (const c of ["", "Início [s]", "Fim [s]", "Duração [s]", "Situação"]) { const th = document.createElement("th"); th.textContent = c; cab.appendChild(th); }
    const corpo = tb.createTBody();
    const linhas = [];
    if (S.zoom && !S.zoomPorFaixa) linhas.push(["z", "Região"]);
    for (let j = 0; j < S.n; j++) {
      if (S.zoom && S.zoomPorFaixa) linhas.push(["z" + j, `Região f${j + 1}`]);
      linhas.push(["f" + j, `f${j + 1}`]);
    }
    for (const [k, rot] of linhas) {
      const tr = corpo.insertRow();
      tr.insertCell().textContent = rot;
      const lim = S.lim[k] || [null, null];
      for (const p of [0, 1]) {
        const td = tr.insertCell(), inp = document.createElement("input");
        inp.inputMode = "decimal"; inp.autocomplete = "off";
        inp.setAttribute("aria-label", `${rot}: ${p ? "fim" : "início"} [s]`);
        inp.value = lim[p] === null ? "" : virg(lim[p], 2);
        inp.addEventListener("change", () => {
          const v = numero(inp.value);
          if (inp.value.trim() === "") mudar([k, p], null);
          else if (!Number.isFinite(v) || v < S.t[0] || v > S.t[S.N - 1]) { inp.setAttribute("aria-invalid", "true"); el.instrucao.textContent = `${rot}: digite um tempo entre ${virg(S.t[0], 2)} e ${virg(S.t[S.N - 1], 2)} s.`; return; }
          else mudar([k, p], v);
          atualizar(true);
        });
        td.appendChild(inp);
      }
      const dur = tr.insertCell(), est = tr.insertCell(); est.className = "est";
      if (k[0] === "z") {
        const r = regiao(k);
        dur.textContent = r ? dseg(S.t[r[1]] - S.t[r[0]]) : "";
        est.textContent = r ? (k === "z" ? "delimita as faixas" : `delimita a faixa f${Number(k.slice(1)) + 1}`) : "";
      } else {
        const f = S.faixas.find((x) => x.num === Number(k.slice(1)) + 1);
        dur.textContent = f ? dseg(f.dur) : "";
        est.textContent = f ? (f.poucas ? "curta (≤ Δt): não analisada" : f.curta ? `curta (< ${seg(S.durMin)} s): não analisada` : "válida") : "";
      }
    }
  }

  // soCursor: so o mouse mexeu. O grafico (milhoes de pontos) fica guardado em S.base e
  // so a linha do cursor e redesenhada; antes cada movimento percorria todas as amostras.
  function desenhar(soCursor = false) {
    const cv = el.canvas, dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    const ctx = cv.getContext("2d");
    const linha = (tt, cor, larg = 2, tr = []) => {
      const T = S.T, X = T.px(tt); if (X < T.X0 - 1 || X > T.X1 + 1) return;
      ctx.save(); ctx.strokeStyle = cor; ctx.lineWidth = larg; ctx.setLineDash(tr);
      ctx.beginPath(); ctx.moveTo(X, T.Y0); ctx.lineTo(X, T.Y1); ctx.stroke(); ctx.restore();
    };
    const cursor = () => { if (S.hover !== null && S.prox) linha(S.hover, "rgba(0,0,0,0.35)", 1, [4, 4]); };
    if (soCursor && S.base && S.base.width === cv.width && S.base.height === cv.height) {
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(S.base, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); cursor();
      return;
    }
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { t, i1, i2 } = S;
    let mn = Infinity, mx = -Infinity;
    for (const s of S.series) for (let i = i1; i <= i2; i++) { const v = s.y[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
    const d = (mx - mn) || Math.abs(mx) || 1;
    S.T = painel(ctx, { x: 0, y: 0, w, h }, {
      titulo: `${S.nome}${S.zoomFeito ? ` - região de interesse${S.vistaFaixa ? ` da faixa f${S.vistaFaixa}` : ""}` : ""}`, xlabel: "t [s]", ylabel: S.rotY,
      xlim: [t[i1], t[i2]], ylim: [mn - 0.05 * d, mx + 0.12 * d], legenda: S.series.length > 1 ? "ne" : undefined,
      series: S.series.map((s) => ({ x: t.subarray(i1, i2 + 1), y: s.y.subarray(i1, i2 + 1), cor: s.cor, largura: 1, rotulo: S.series.length > 1 ? s.rotulo : undefined })),
    });
    desenharFaixas(ctx, S.T, S.faixas, t);
    for (const ch of limites()) alca(ctx, ch);
    // regiao sendo delimitada (um limite ja marcado): linha cinza
    if (S.prox && S.prox[0][0] === "z" && S.lim[S.prox[0]]) for (const v of S.lim[S.prox[0]]) if (v !== null) linha(v, "rgb(130,130,130)");
    for (let j = 0; j < S.n; j++) {               // faixa com 1 limite so: linha pendente
      const f = S.lim["f" + j];
      if (f && (f[0] === null) !== (f[1] === null)) linha(f[0] ?? f[1], "rgb(20,20,20)", 2, [6, 3]);
    }
    if (!S.base) S.base = document.createElement("canvas");
    S.base.width = cv.width; S.base.height = cv.height; S.base.getContext("2d").drawImage(cv, 0, 0);
    cursor();
  }

  // limites das faixas, que o operador pode arrastar (a regiao de interesse muda a vista: so pela tabela)
  function limites() {
    const r = [];
    for (const k of Object.keys(S.lim).filter((k) => k[0] === "f")) for (const p of [0, 1]) if (S.lim[k][p] !== null) r.push([k, p]);
    return r;
  }
  const igual = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1];
  // alca de arrasto no meio da barra (so na tela); a barra ativa (setas do teclado) fica preenchida
  function alca(ctx, ch) {
    const T = S.T, X = T.px(valor(ch)); if (X < T.X0 - 1 || X > T.X1 + 1) return;
    const Y = (T.Y0 + T.Y1) / 2, ativo = igual(S.ativo, ch);
    ctx.save(); ctx.fillStyle = ativo ? "rgb(20,20,20)" : "rgb(255,255,255)"; ctx.strokeStyle = "rgb(20,20,20)"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.rect(X - 5, Y - 14, 10, 28); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = ativo ? "rgb(255,255,255)" : "rgb(20,20,20)"; ctx.lineWidth = 1;
    for (const dy of [-5, 0, 5]) { ctx.beginPath(); ctx.moveTo(X - 2.5, Y + dy); ctx.lineTo(X + 2.5, Y + dy); ctx.stroke(); }
    ctx.restore();
  }
  // barra marcada mais perto do ponteiro (ate 8 px), ou null
  function barraPerto(e) {
    if (!S || !S.T) return null;
    const r = el.canvas.getBoundingClientRect(), X = e.clientX - r.left, T = S.T;
    let melhor = null, dmin = 8;
    for (const ch of limites()) { const d = Math.abs(T.px(valor(ch)) - X); if (d <= dmin) { dmin = d; melhor = ch; } }
    return melhor;
  }

  function atualizar(refazTabela) {
    calcular(); mensagem(); if (refazTabela) tabela(); desenhar();
    el.btDesfazer.disabled = S.hist.length === 0;
    el.aoMudar && el.aoMudar(S.pronto);
  }

  function tempoDoEvento(e) {
    if (!S || !S.T) return null;
    const r = el.canvas.getBoundingClientRect(), X = e.clientX - r.left, T = S.T;
    if (X < T.X0 - 8 || X > T.X1 + 8) return null;
    return Math.min(Math.max(T.inv(X), S.t[S.i1]), S.t[S.i2]);
  }

  el.canvas.addEventListener("pointerdown", (e) => {
    if (!S || e.button !== 0) return;
    const b = barraPerto(e);
    if (b) {                                       // arrasto de uma barra ja marcada
      S.arrasto = { ch: b, v0: valor(b), t0: tempoDoEvento(e), x0: e.clientX, movido: false }; S.ativo = b;
      try { el.canvas.setPointerCapture(e.pointerId); } catch { /* sem captura */ }
      el.canvas.classList.add("arrastando"); e.preventDefault(); desenhar();
      return;
    }
    if (!S.prox) return;
    const tt = tempoDoEvento(e); if (tt === null) return;
    mudar(S.prox, tt); atualizar(true);
  });
  const soltar = () => {
    if (!S || !S.arrasto) return;
    const { ch, v0, t0, movido } = S.arrasto; S.arrasto = null; el.canvas.classList.remove("arrastando");
    if (valor(ch) !== v0) S.hist.push({ ch, v: v0 });
    // clique sem arrastar perto de uma barra, com limite ainda vazio: marca o limite (faixas vizinhas)
    else if (!movido && S.prox && t0 !== null) { definir(ch, v0); mudar(S.prox, t0); }
    atualizar(true);
  };
  el.canvas.addEventListener("pointerup", soltar);
  el.canvas.addEventListener("pointercancel", soltar);
  el.canvas.addEventListener("pointermove", (e) => {
    if (!S) return;
    const tt = tempoDoEvento(e); S.hover = tt;
    if (S.arrasto) { if (Math.abs(e.clientX - S.arrasto.x0) >= 3) S.arrasto.movido = true; if (S.arrasto.movido && S.T) {           // fora do grafico, a barra para na borda
      const r = el.canvas.getBoundingClientRect(), T = S.T, X = Math.min(Math.max(e.clientX - r.left, T.X0), T.X1);
      definir(S.arrasto.ch, S.t[idx(Math.min(Math.max(T.inv(X), S.t[S.i1]), S.t[S.i2]))]); atualizar(false);
    } }
    else el.canvas.classList.toggle("arrastavel", !!barraPerto(e));
    if (tt === null) el.leitura.textContent = "";
    else {
      const i = idx(tt);
      el.leitura.textContent = `t = ${virg(tt, 2)} s · ` + S.series.map((s) => `${s.rotulo || "y"} = ${virg(s.y[i], 1)}`).join(" · ") + (S.unidade ? ` ${S.unidade}` : "");
    }
    if (!S.arrasto) desenhar(true);
  });
  el.canvas.addEventListener("pointerleave", () => { if (S) { S.hover = null; el.leitura.textContent = ""; desenhar(true); } });
  const desfazer = () => { if (S && S.hist.length) { const h = S.hist.pop(); definir(h.ch, h.v); S.ativo = h.ch; atualizar(true); } };
  el.btDesfazer.addEventListener("click", desfazer);
  el.btReiniciar.addEventListener("click", () => { if (S) { S.lim = {}; S.hist = []; atualizar(true); } });
  document.addEventListener("keydown", (e) => {
    if (!S || el.canvas.closest("[hidden]")) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); desfazer(); }
  });
  // setas com o grafico em foco: movem a barra ativa (a ultima tocada) uma amostra; Shift: 10 amostras
  el.canvas.addEventListener("keydown", (e) => {
    if (!S || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    const ch = S.ativo && valor(S.ativo) !== null ? S.ativo : limites().pop(); if (!ch) return;
    e.preventDefault();
    const i = Math.min(Math.max(idx(valor(ch)) + (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 10 : 1), S.i1), S.i2);
    if (S.t[i] !== valor(ch)) { mudar(ch, S.t[i]); atualizar(true); }
  });
  window.addEventListener("resize", () => { if (S) desenhar(); });
  aoMudarFonte(() => { if (S) desenhar(); });             // texto dos graficos (A− / A+)
  // faixa minima editavel na tela de faixas: vale para este ensaio e os seguintes da rodada
  if (el.durMin) el.durMin.addEventListener("change", () => {
    const v = numero(el.durMin.value);
    if (!(v >= 0)) { el.durMin.setAttribute("aria-invalid", "true"); el.instrucao.textContent = "Faixa mínima: digite um valor de 0 s ou mais."; return; }
    el.durMin.removeAttribute("aria-invalid"); el.durMin.value = seg(v);
    if (el.aoDurMin) el.aoDurMin(v);
    if (S) { S.durMin = v; atualizar(true); }
  });

  return {
    // cfg: {t, fs, series:[{y, cor, rotulo}], nome, n, zoom, zoomPorFaixa, durMin, rotY, unidade, botao?}
    iniciar(cfg) {
      S = { ...cfg, N: cfg.t.length, lim: {}, hist: [], hover: null, T: null, ativo: null, arrasto: null };
      if (el.durMin) { el.durMin.value = seg(cfg.durMin); el.durMin.removeAttribute("aria-invalid"); }
      atualizar(true);
    },
    get estado() { return S ? { pronto: S.pronto, faixas: S.faixas, i1: S.i1, i2: S.i2 } : null; },
    // limites sugeridos para a faixa j (tempos), sem zoom: o usuario confere e ajusta (Desfazer apaga)
    sugerir(j, t0, t1) { if (!S || S.zoom) return; mudar(["f" + j, 0], t0); mudar(["f" + j, 1], t1); atualizar(true); },
    // limpa a tela: com a leitura no Worker a pagina segue ativa enquanto o proximo arquivo
    // carrega, e a tabela antiga nao pode aceitar tempos de um ensaio que ja acabou
    encerrar() {
      S = null;
      el.tabela.replaceChildren(); el.instrucao.textContent = ""; el.leitura.textContent = "";
      const cv = el.canvas; cv.getContext("2d").clearRect(0, 0, cv.width, cv.height);
      el.btDesfazer.disabled = true; el.aoMudar && el.aoMudar(false);
    },
    desenhar() { if (S) desenhar(); },
  };
}
