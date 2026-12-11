// figdist.js - painel de distribuicao (comum aos modulos): histograma da faixa, curva da distribuicao
// que melhor se ajusta (comum/js/distribuicao.js), normal de referencia, linha da metrica recomendada
// e quadro com o ajuste, a metrica a usar, assimetria e curtose.
import { painel, fonte, escalaFonte } from "./graficos.js";
import { densidadeOriginal, valorRecomendado } from "./distribuicao.js";


// Histograma em densidade (area = 1), classes pela regra de Freedman-Diaconis (10 a 60 classes).
// Devolve {x: centros, d: densidade, w: largura da classe, min, max}.
export function histograma(y) {
  const n = y.length, s = Float64Array.from(y).sort(), mn = s[0], mx = s[n - 1];
  if (!(mx > mn)) return { x: [mn], d: [1], w: 1, min: mn - 0.5, max: mn + 0.5 };
  const q = (p) => { const i = p * (n - 1), a = Math.floor(i); return s[a] + (s[Math.min(a + 1, n - 1)] - s[a]) * (i - a); };
  const iqr = q(0.75) - q(0.25), hFD = 2 * iqr * Math.cbrt(1 / n);
  // piso de min(raiz(n), 40) classes: com dois patamares o IIQ e largo e Freedman-Diaconis daria classes grossas
  const nb = Math.min(60, Math.max(10, Math.min(Math.ceil(Math.sqrt(n)), 40), hFD > 0 ? Math.ceil((mx - mn) / hFD) : 30)), w = (mx - mn) / nb;
  const cont = new Float64Array(nb);
  for (const v of s) cont[Math.min(nb - 1, Math.floor((v - mn) / w))]++;
  return { x: Array.from({ length: nb }, (_, i) => mn + (i + 0.5) * w), d: Array.from(cont, (c) => c / (n * w)), w, min: mn, max: mx };
}
// Leitura curta dos dois indices (curtose de Pearson: normal = 3)
export function leituraForma(assim, curt) {
  const a = Math.abs(assim) < 0.5 ? "simétrica" : assim > 0 ? "cauda à direita (assimetria positiva)" : "cauda à esquerda (assimetria negativa)";
  const k = curt < 2.5 ? "achatada (platicúrtica)" : curt > 3.5 ? "picos e caudas longas (leptocúrtica)" : "pico próximo da normal (mesocúrtica)";
  return { a, k };
}
const rgba = (cor, al) => cor.replace("rgb(", "rgba(").replace(")", `,${al})`);
// numero com casas conforme o tamanho (virgula decimal, sinal de menos tipografico)
export const vnum = (v) => {
  if (!Number.isFinite(v)) return "–";
  const a = Math.abs(v), d = a >= 1000 ? 0 : a >= 100 ? 1 : a >= 10 ? 2 : 3;
  return v.toFixed(d).replace(".", ",").replace("-", "−");
};
const vg = (v, d) => v.toFixed(d).replace(".", ",").replace("-", "−");

// Quadro curto da metrica recomendada (tela e figura)
export function textoRecomendado(d, un) {
  const v = valorRecomendado(d);
  if (d.recomendada.chave === "patamares") return `patamares ${vnum(v.principal)} ${un} (${vg(100 * v.peso, 0)} %) e ${vnum(v.disp)} ${un} (${vg(100 - 100 * v.peso, 0)} %)`;
  return `${v.rot} = ${vnum(v.principal)} ${un} (${v.rotDisp} ${vnum(v.disp)} ${un})`;
}

// y: valores da faixa; d: analisarDistribuicao(y); o: {rot, un, cor}
export function painelDistribuicao(ctx, Rp, y, d, o) {
  const m = d.metricas, h = histograma(y), mu = m.media, dp = m.dp;
  const fx = (h.max - h.min) || 1, xa = h.min - 0.1 * fx, xb = h.max + 0.1 * fx;   // eixo nos dados (a normal de referencia e cortada)
  const nx = 300, xs = Array.from({ length: nx }, (_, j) => xa + (xb - xa) * j / (nx - 1));
  const normal = dp > 0 ? xs.map((x) => Math.exp(-0.5 * ((x - mu) / dp) ** 2) / (dp * Math.sqrt(2 * Math.PI))) : xs.map(() => 0);
  const b = d.melhor, ajuste = b && b.chave !== "normal" ? xs.map((x) => densidadeOriginal(b, x)) : null;
  const topo = Math.max(...h.d, ...(ajuste ? ajuste.filter(Number.isFinite) : normal)), ymax = topo * 1.45 || 1;
  const series = [];
  if (b) series.push(ajuste
    ? { x: xs, y: ajuste.map((v) => Math.min(v, ymax)), cor: "rgb(20,20,20)", largura: 2.2, rotulo: `melhor ajuste: ${b.nome}` }
    : { x: xs, y: normal, cor: "rgb(20,20,20)", largura: 2.2, rotulo: "melhor ajuste: normal" });
  if (ajuste) series.push({ x: xs, y: normal, cor: "rgb(120,120,120)", largura: 1.5, traco: "--", rotulo: "normal (mesma média e DP)" });
  const v = b ? valorRecomendado(d) : { principal: mu, rot: "média" };
  if (d.recomendada.chave === "patamares") {
    series.push({ x: [v.principal, v.principal], y: [0, ymax], cor: o.cor, largura: 1.8, traco: ":", rotulo: `patamares: ${vnum(v.principal)} e ${vnum(v.disp)} ${o.un}` });
    series.push({ x: [v.disp, v.disp], y: [0, ymax], cor: o.cor, largura: 1.8, traco: ":" });
  } else series.push({ x: [v.principal, v.principal], y: [0, ymax], cor: o.cor, largura: 1.8, rotulo: `${v.rot} = ${vnum(v.principal)} ${o.un}` });
  const k = escalaFonte(), RODAPE = Math.round(b ? 9 + 51 * k : 7 + 17 * k);   // k = 1: 60 e 24              // texto do ajuste abaixo do grafico (nao cobre barras nem legenda)
  const T = painel(ctx, { ...Rp, h: Rp.h - RODAPE }, {
    titulo: o.titulo || o.rot, xlabel: `${o.rot} [${o.un}]`, ylabel: `densidade [1/${o.un}]`, xlim: [xa, xb], ylim: [0, ymax], legenda: "ne",
    barras: { x: h.x, Y: [h.d], cores: [rgba(o.cor, 0.4)], rotulos: ["dados da faixa"], larg: h.w },
    series,
  });
  const L = leituraForma(m.assimetria, m.curtose), curto = (t) => t.replace(/ \(.*\)/, "");
  const linhas = b
    ? [`usar: ${textoRecomendado(d, o.un)}`,
      `melhor ajuste: ${b.nome} (KS D = ${vg(d.ks, 3)}${d.fraco ? ", ajuste fraco" : ""}) · ${curto(L.a)}, ${curto(L.k)}`,
      `média ${vnum(m.media)} · mediana ${vnum(m.mediana)} · moda ${vnum(m.moda)} ${o.un} · assimetria ${vg(m.assimetria, 2)} · curtose ${vg(m.curtose, 2)}`]
    : [d.recomendada.porque];
  ctx.save(); ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillStyle = "#111";
  const y0 = Rp.y + Rp.h - RODAPE + 8;
  linhas.forEach((l, j) => { ctx.font = j === 0 ? fonte(13, 600) : fonte(12); ctx.fillText(l, T.X0, y0 + j * 17 * k, T.X1 - T.X0); });
  ctx.restore();
  return T;
}

// ---- interface (pagina) ----
// Tabela da faixa: um sinal por linha. itens: [{rot, d, un}]
export function tabelaDistribuicao(itens) {
  const tw = document.createElement("div"); tw.className = "tabela-rolar";
  const t = document.createElement("table"); t.className = "tabela";
  const cab = ["Sinal", "Melhor ajuste", "KS D [-]", "Média", "Mediana", "Moda", "Usar", "Valor recomendado"];
  const th = t.createTHead().insertRow();
  for (const c of cab) { const e = document.createElement("th"); e.textContent = c; th.appendChild(e); }
  const tb = t.createTBody();
  for (const { rot, d, un } of itens) {
    const m = d.metricas, tr = tb.insertRow();
    const cel = [rot, d.melhor ? d.melhor.nome + (d.fraco ? " (fraco)" : "") : "–", d.melhor ? vg(d.ks, 3) : "–",
      `${vnum(m.media)} ${un}`, `${vnum(m.mediana)} ${un}`, `${vnum(m.moda)} ${un}`, d.recomendada.texto, d.melhor ? textoRecomendado(d, un) : "–"];
    cel.forEach((v, j) => { const td = tr.insertCell(); td.textContent = v; if (j === 6) td.title = d.recomendada.porque; });
  }
  tw.appendChild(t);
  const p = document.createElement("p"); p.className = "info dist-nota";
  p.textContent = "Melhor ajuste pelo AIC entre normal, log-normal, exponencial, gama, Weibull e mistura de 2 normais. KS D é o afastamento entre dados e modelo (acima de 0,08: ajuste fraco). Passe o mouse em \"Usar\" para ver o motivo; o apêndice completo está em distribuicao.csv.";
  const box = document.createElement("div"); box.append(tw, p);
  return box;
}
// Quadro do fim da rodada: mesma metrica para todos os ensaios de cada sinal. itens: [{rot, mc}]
export function quadroMetricaComum(el, itens) {
  el.replaceChildren();
  if (!itens.length) { el.hidden = true; return; }
  const h = document.createElement("h3"); h.textContent = "Métrica para comparar os ensaios";
  const p = document.createElement("p"); p.className = "info";
  p.textContent = "Para comparar ensaios (por exemplo, no planejamento de experimentos), use a mesma métrica em todos: a indicada abaixo é a mais recomendada nas faixas de cada sinal.";
  const ul = document.createElement("ul");
  for (const { rot, mc } of itens) {
    const li = document.createElement("li");
    li.textContent = `${rot}: ${mc.texto} (${mc.n} de ${mc.total} faixa(s))${mc.unanime ? "" : ". As faixas divergiram: confira a coluna MetricaRecomendada em distribuicao.csv."}`;
    ul.appendChild(li);
  }
  el.append(h, p, ul); el.hidden = false;
}
