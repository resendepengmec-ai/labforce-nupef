// previa.js - interface da previa do modulo de desgaste de flanco.
// A imagem fica no navegador. Pontos em pixels da imagem; a escala converte para mm.
// Interacao: clique simples marca pontos (sem arrasto obrigatorio); setas movem o ponto
// selecionado (Shift: 10 px); roda do mouse aproxima; Espaco + arrasto ou "Mover" desloca a vista.
import { escalaDoisPontos, escalaDireta, corrigirPlano, reducaoImagem, medidaLinear, anguloVertice, ajusteCirculo, desgasteFlanco, avaliarCriterios, resolucaoSuficiente, ZONAS_MONO, ZONAS_MULTI, resumoDente, avaliarDentes } from "./geometria.js";
import { EXEMPLO } from "../exemplos/exemplo.js";
import { iniciarEnsaio } from "./painel_ensaio.js";
import { $, virg, numero } from "../../comum/js/ui.js";
import { baixar } from "../../comum/js/saida.js";

const VERSAO = "previa 0.3.0";
const CRIT = { mono: { VBB: 0.3, VBBmax: 0.6 }, multi: { VBB: 0.3, VBBmax: 0.5 } };
const NOTA = {
  mono: "Monocortante (torneamento): VB medido perpendicular à aresta de corte principal original, nas zonas C (raio de ponta), B (trecho reto) e N (fim da profundidade de corte). Referência: ISO 3685:1993, seção 8 e Anexo C [A CONFIRMAR: a cópia anexada termina no início da seção 8.2]. Os valores dos critérios são editáveis.",
  multi: "Multicortante (fresamento de topo), ISO 8688-2:1989: desgaste uniforme VB1 ou não uniforme VB2, e localizado VB3 nas posições 1, 2 e 3 da figura 8 (7.3.1). Critérios recomendados (7.4.1): uniforme 0,3 mm na média de todos os dentes; localizado 0,5 mm no máximo em qualquer dente. Lascamento é tratado como desgaste localizado, VB3 = 0,5 mm (7.4.2). Examine todas as arestas; a medida vale para a mais deteriorada (9.5). Fresamento frontal (ISO 8688-1) e furação: norma não conferida; registre o critério adotado.",
};
const COR = { escala: "#ffd23f", aresta: "#4fd1c5", vb: "#ff6b6b", C: "#ffa94d", B: "#ff6b6b", N: "#da77f2", U: "#ff6b6b", L1: "#ffa94d", L2: "#ffd43b", L3: "#da77f2", geo: "#74c0fc", sel: "#ffffff" };
// zonas (monocortante, ISO 3685) e classes (multicortante, ISO 8688-2, 7.3.1 e figura 8)
const ZONAS = {
  mono: { lista: ZONAS_MONO, padrao: "B", rot: { C: "C (raio de ponta)", B: "B (VBB)", N: "N (fim de ap)" }, curto: { C: "C", B: "B", N: "N" } },
  multi: { lista: ZONAS_MULTI, padrao: "U", rot: { U: "Uniforme (VB1, VB2)", L1: "Localizado, posição 1", L2: "Localizado, posição 2", L3: "Localizado, posição 3" }, curto: { U: "Uniforme", L1: "VB3 pos. 1", L2: "VB3 pos. 2", L3: "VB3 pos. 3" } },
};
const ROT_CRIT = { mono: ["Critério VB<sub>B</sub> [mm]", "Critério VB<sub>Bmax</sub> [mm]"], multi: ["Uniforme: média de todos os dentes [mm]", "Localizado: máximo em qualquer dente [mm]"] };
const PASSOS = { escala: 2, aresta: 2, linear: 2, angulo: 3 };
const DICA = {
  escala: "Escala: clique nas duas pontas de uma distância conhecida (ex.: 1 mm da barra de escala ou 10 mm do papel milimetrado) e informe o valor no painel.",
  aresta: "Aresta de corte: clique em 2 pontos da aresta original, no trecho sem desgaste. O VB é medido perpendicular a esta reta.",
  vb: "VB: clique na borda inferior da marca de desgaste. Cada ponto mede a distância até a aresta, perpendicular a ela. Escolha a zona ou a classe no painel.",
  linear: "Linear: clique nas duas pontas da distância.",
  angulo: "Ângulo: clique no primeiro lado, no vértice e no segundo lado.",
  raio: "Raio: clique em 3 ou mais pontos do arco e pressione Enter (ou Concluir raio). Mais pontos e arco mais longo dão raio mais preciso.",
  mover: "Mover: arraste a imagem, ou clique num ponto para selecioná-lo e ajuste-o com as setas (Shift: 10 px).",
};

const cv = $("cv"), ctx = cv.getContext("2d");
const S = {
  img: null, nome: "", tipo: "mono", dentes: [], fator: 1, sha: "", tamOrig: null, escBase: null, plano: null, ferr: "escala", s: 1, ox: 0, oy: 0, temp: [],
  escPts: null, esc: null, aresta: null, vb: [], medidas: [], hist: [], sel: null, mouse: null, espaco: false, arr: null,
};

// ---- coordenadas ------------------------------------------------------------------
const dpr = () => window.devicePixelRatio || 1;
const paraImg = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left - S.ox) / S.s, y: (e.clientY - r.top - S.oy) / S.s }; };
const paraTela = (p) => ({ x: p.x * S.s + S.ox, y: p.y * S.s + S.oy });
function redimensionar() {
  const r = cv.getBoundingClientRect();
  cv.width = Math.round(r.width * dpr()); cv.height = Math.round(r.height * dpr());
  desenhar();
}
function ajustar() {
  if (!S.img) return;
  const r = cv.getBoundingClientRect(), s = Math.min(r.width / S.img.width, r.height / S.img.height) * 0.96;
  S.s = s; S.ox = (r.width - S.img.width * s) / 2; S.oy = (r.height - S.img.height * s) / 2; desenhar();
}
function zoom(f, cx, cy) {
  const r = cv.getBoundingClientRect(); cx ??= r.width / 2; cy ??= r.height / 2;
  const s = Math.min(Math.max(S.s * f, 0.05), 40);
  S.ox = cx - (cx - S.ox) * s / S.s; S.oy = cy - (cy - S.oy) * s / S.s; S.s = s; desenhar();
}

// ---- desenho ----------------------------------------------------------------------
function ponto(c, p, cor, raio = 4, selecionado = false) {
  const q = paraTela(p);
  c.beginPath(); c.arc(q.x, q.y, raio, 0, 2 * Math.PI); c.fillStyle = cor; c.fill();
  c.lineWidth = selecionado ? 3 : 1.5; c.strokeStyle = selecionado ? COR.sel : "#111"; c.stroke();
}
function linha(c, a, b, cor, larg = 2, traco = []) {
  const p = paraTela(a), q = paraTela(b);
  c.save(); c.setLineDash(traco); c.strokeStyle = cor; c.lineWidth = larg; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); c.stroke(); c.restore();
}
function rotulo(c, p, txt, cor = "#fff") {
  const q = paraTela(p);
  c.save(); c.font = "600 13px system-ui, sans-serif"; const w = c.measureText(txt).width;
  // perto da borda direita (ou do fim da imagem exportada) o rotulo vai para a esquerda do ponto
  const lim = c.canvas === cv ? cv.width / dpr() : c.canvas.width, x = q.x + w + 24 > lim ? q.x - w - 18 : q.x + 8, y = Math.max(q.y, 26);
  c.fillStyle = "rgba(10,12,14,.78)"; c.fillRect(x, y - 22, w + 10, 20);
  c.fillStyle = cor; c.fillText(txt, x + 5, y - 7); c.restore();
}
// reta da aresta estendida para os lados da imagem (referencia do VB)
function arestaEstendida() {
  const { a, b } = S.aresta, L = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, k = 2 * (S.img.width + S.img.height);
  return [{ x: a.x - ux * k, y: a.y - uy * k }, { x: a.x + ux * k, y: a.y + uy * k }];
}
function pePerpendicular(p) {
  const { a, b } = S.aresta, L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2, t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L2;
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}
function sobreposicao(c) {
  if (S.escPts && modoEsc() === "pontos") { linha(c, S.escPts[0], S.escPts[1], COR.escala, 3); S.escPts.forEach((p, i) => ponto(c, p, COR.escala, 4, sel("esc", i))); rotulo(c, S.escPts[1], `escala ${virg(numero($("escMm").value), 3)} mm`, COR.escala); }
  if (S.aresta) { const [e1, e2] = arestaEstendida(); linha(c, e1, e2, COR.aresta, 1.5, [8, 6]); ponto(c, S.aresta.a, COR.aresta, 4, sel("ar", 0)); ponto(c, S.aresta.b, COR.aresta, 4, sel("ar", 1)); }
  const R = resultadoVB();
  S.vb.forEach((p, i) => {
    if (S.aresta) linha(c, pePerpendicular(p), p, COR[p.zona], 1.5);
    ponto(c, p, COR[p.zona], 4, sel("vb", i));
  });
  if (R && S.tipo === "mono") { const B = R.zonas.B; if (B) { const pm = R.pontos.reduce((m, p) => (p.zona === "B" && p.vb === B.max ? p : m), null); if (pm) rotulo(c, pm, `VBBmax ${fmtV(B.max, R.unidade)}`, COR.B); } }
  if (R && S.tipo === "multi" && R.pontos.length) { const pm = R.pontos.reduce((m, p) => (p.vb > m.vb ? p : m)); rotulo(c, pm, `VB máx ${fmtV(pm.vb, R.unidade)}`, COR[pm.zona]); }
  S.medidas.forEach((m, i) => desenharMedida(c, m, i));
  S.temp.forEach((p) => ponto(c, p, "#fff", 4));
  if (S.ferr === "raio" && S.temp.length >= 3) { const f = ajusteCirculo(S.temp); if (f) circulo(c, f, "#fff"); }
}
function circulo(c, f, cor) { const q = paraTela({ x: f.cx, y: f.cy }); c.save(); c.setLineDash([6, 5]); c.strokeStyle = cor; c.lineWidth = 1.5; c.beginPath(); c.arc(q.x, q.y, f.r * S.s, 0, 2 * Math.PI); c.stroke(); c.restore(); }
function desenharMedida(c, m, i) {
  if (m.tipo === "linear") { linha(c, m.pts[0], m.pts[1], COR.geo, 2); m.pts.forEach((p, j) => ponto(c, p, COR.geo, 4, sel("m" + i, j))); rotulo(c, m.pts[1], `L${i + 1} ${textoMedida(m)}`, COR.geo); }
  if (m.tipo === "angulo") { linha(c, m.pts[1], m.pts[0], COR.geo); linha(c, m.pts[1], m.pts[2], COR.geo); m.pts.forEach((p, j) => ponto(c, p, COR.geo, 4, sel("m" + i, j))); rotulo(c, m.pts[1], `A${i + 1} ${textoMedida(m)}`, COR.geo); }
  if (m.tipo === "raio") { const f = ajusteCirculo(m.pts); if (f) circulo(c, f, COR.geo); m.pts.forEach((p, j) => ponto(c, p, COR.geo, 3.5, sel("m" + i, j))); rotulo(c, m.pts[0], `R${i + 1} ${textoMedida(m)}`, COR.geo); }
}
// lupa: 4x a vista em volta do cursor, no canto superior direito, com cruz
function lupa(c) {
  if (!S.mouse || !S.img) return;
  // no canto superior direito; com o cursor por perto, passa para o canto superior esquerdo
  const r = cv.getBoundingClientRect(), L = 170, z = 4, src = L / z, perto = S.mouse.x > r.width - L - 40 && S.mouse.y < L + 40;
  const x0 = perto ? 10 : r.width - L - 10, y0 = 10;
  c.save(); c.beginPath(); c.rect(x0, y0, L, L); c.clip();
  c.fillStyle = "#111"; c.fillRect(x0, y0, L, L);
  c.imageSmoothingEnabled = false;
  c.drawImage(cv, (S.mouse.x - src / 2) * dpr(), (S.mouse.y - src / 2) * dpr(), src * dpr(), src * dpr(), x0, y0, L, L);
  c.strokeStyle = "#fff"; c.lineWidth = 1; c.beginPath(); c.moveTo(x0 + L / 2, y0); c.lineTo(x0 + L / 2, y0 + L); c.moveTo(x0, y0 + L / 2); c.lineTo(x0 + L, y0 + L / 2); c.stroke();
  c.restore(); c.strokeStyle = "#fff"; c.lineWidth = 2; c.strokeRect(x0, y0, L, L);
}
function desenhar() {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
  if (!S.img) return;
  ctx.setTransform(dpr(), 0, 0, dpr(), 0, 0);
  ctx.imageSmoothingEnabled = S.s < 2;
  ctx.drawImage(S.img, S.ox, S.oy, S.img.width * S.s, S.img.height * S.s);
  sobreposicao(ctx);
  lupa(ctx);
}

// ---- estado, pontos e selecao -----------------------------------------------------
const sel = (grupo, i) => S.sel && S.sel.grupo === grupo && S.sel.i === i;
function pontosSelecionaveis() {
  const l = [];
  if (S.escPts) S.escPts.forEach((p, i) => l.push({ grupo: "esc", i, p }));
  if (S.aresta) [S.aresta.a, S.aresta.b].forEach((p, i) => l.push({ grupo: "ar", i, p }));
  S.vb.forEach((p, i) => l.push({ grupo: "vb", i, p }));
  S.medidas.forEach((m, k) => m.pts.forEach((p, i) => l.push({ grupo: "m" + k, i, p })));
  return l;
}
function maisProximo(pi, raioTela = 10) {
  let best = null, d0 = raioTela / S.s;
  for (const it of pontosSelecionaveis()) { const d = Math.hypot(it.p.x - pi.x, it.p.y - pi.y); if (d < d0) { d0 = d; best = it; } }
  return best;
}
function guardar() { S.hist.push(JSON.stringify({ escPts: S.escPts, aresta: S.aresta, vb: S.vb, medidas: S.medidas })); if (S.hist.length > 100) S.hist.shift(); }
function desfazer() {
  if (S.temp.length) { S.temp.pop(); return atualizar(); }
  const h = S.hist.pop(); if (!h) return;
  Object.assign(S, JSON.parse(h)); S.sel = null; calcularEscala(); atualizar();
}
// escala = (2 pontos na imagem ou um/px informado) corrigida pelo plano da referencia
const modoEsc = () => document.querySelector('input[name="modoEsc"]:checked').value;
const modoPlano = () => document.querySelector('input[name="plano"]:checked').value;
function calcularEscala() {
  const direta = modoEsc() === "direta";
  $("escPontos").hidden = direta; $("escDireta").hidden = !direta; $("blocoPlano").hidden = modoPlano() !== "abaixo";
  let e = null;
  // imagem reduzida: cada px da copia cobre "fator" px da original -> um/px da copia = informado · fator
  if (direta) e = escalaDireta(numero($("escUm").value) * (S.fator || 1), numero($("escUmU").value) || 0);
  else { const L = numero($("escMm").value); e = S.escPts && L > 0 ? escalaDoisPontos(S.escPts[0], S.escPts[1], L, 1, 0) : null; }
  S.escBase = e; S.plano = null;
  if (e && modoPlano() === "abaixo") {
    const h = numero($("planoH").value), D = numero($("planoD").value);
    const c = corrigirPlano(e, h, D, 1, 0.1 * D);
    S.plano = c ? { h, D, k: c.k, uK: c.uK } : { erro: true };
    e = c;            // sem h e D validos nao ha escala: a medida no flanco sairia errada
  }
  S.esc = e;
}
function clicar(pi) {
  if (!S.img) return;
  if (S.ferr === "mover") { S.sel = maisProximo(pi); return atualizar(); }
  if (S.ferr === "escala" && modoEsc() === "direta") return atualizar();
  S.temp.push(pi);
  const n = PASSOS[S.ferr];
  if (S.ferr === "vb") {
    S.temp = [];
    if (!S.aresta) { $("instrucao").textContent = "Marque antes a aresta de corte (2 pontos): o VB é medido a partir dela."; return; }
    guardar(); S.vb.push({ ...pi, zona: document.querySelector('input[name="zona"]:checked').value });
  } else if (n && S.temp.length === n) {
    guardar();
    if (S.ferr === "escala") { S.escPts = S.temp; calcularEscala(); }
    else if (S.ferr === "aresta") S.aresta = { a: S.temp[0], b: S.temp[1] };
    else S.medidas.push({ tipo: S.ferr, pts: S.temp });
    S.temp = [];
  }
  atualizar();
}
function concluirRaio() {
  if (S.ferr !== "raio" || S.temp.length < 3) return;
  if (!ajusteCirculo(S.temp)) { $("instrucao").textContent = "Raio: os pontos estão alinhados. Marque pontos ao longo do arco."; return; }
  guardar(); S.medidas.push({ tipo: "raio", pts: S.temp }); S.temp = []; atualizar();
}
function moverSelecionado(dx, dy) {
  const it = S.sel && pontosSelecionaveis().find((x) => x.grupo === S.sel.grupo && x.i === S.sel.i); if (!it) return false;
  guardar(); it.p.x += dx; it.p.y += dy;
  if (it.grupo === "esc") calcularEscala();
  atualizar(); return true;
}

// ---- resultados -------------------------------------------------------------------
const fmtV = (v, un) => (un === "mm" ? `${virg(v, 3)} mm` : `${virg(v, 1)} px`);
function resultadoVB() { return S.aresta && S.vb.length ? desgasteFlanco(S.aresta.a, S.aresta.b, S.vb, S.esc, ZONAS[S.tipo].lista) : null; }
// radios de zona/classe conforme o tipo de ferramenta
function montarZonas() {
  const Z = ZONAS[S.tipo], el = $("zonasVB"); el.replaceChildren();
  const t = document.createElement("span"); t.textContent = S.tipo === "mono" ? "Zona do próximo ponto (ISO 3685):" : "Classe do próximo ponto (ISO 8688-2):"; el.appendChild(t);
  for (const z of Z.lista) {
    const l = document.createElement("label"), i = document.createElement("input"); i.type = "radio"; i.name = "zona"; i.value = z; i.checked = z === Z.padrao;
    l.append(i, " " + Z.rot[z]); el.appendChild(l);
  }
  // pontos de outro tipo passam para a zona/classe padrao
  for (const p of S.vb) if (!Z.lista.includes(p.zona)) p.zona = Z.padrao;
}
function registrarDente() {
  const R = resultadoVB(), d = R && R.unidade === "mm" ? resumoDente(R) : null;
  if (!d) { $("instrucao").textContent = "Para registrar o dente: escala definida, aresta marcada e pelo menos um ponto de VB."; return; }
  const aresta = Math.max(1, Math.round(numero($("nAresta").value)) || 1), i = S.dentes.findIndex((x) => x.aresta === aresta);
  const reg = { aresta, ...d, imagem: S.nome, sha: S.sha, med: medidaAtual(R, aresta, d) };
  if (i >= 0) S.dentes[i] = reg; else S.dentes.push(reg);
  S.dentes.sort((a, b) => a.aresta - b.aresta);
  guardar(); S.vb = []; $("nAresta").value = String(aresta + 1);
  $("instrucao").textContent = `Dente ${aresta} registrado. Abra a imagem do próximo dente ou continue nesta imagem (marque a aresta dele).`;
  atualizar();
}
// medida de uma aresta para o registro do ensaio: pontos em px da imagem ORIGINAL (x fator) e
// escala em mm por px da original, para conferir a medida depois na imagem gravada
function medidaAtual(R, aresta, d = null) {
  const f = S.fator || 1, e = S.esc, orig = (p) => ({ x: p.x * f, y: p.y * f });
  return {
    aresta, zonas: R.zonas, vbU: d ? d.vbU : null, vbMax: d ? d.vbMax : null,
    imagem: { nome: S.nome, sha256: S.sha, largura: S.tamOrig?.w, altura: S.tamOrig?.h },
    escala: { mmPorPx: e.mmPorPx / f, uMmPorPx: e.uMmPorPx / f, modo: modoEsc(), plano: modoPlano(), h: S.plano?.h, D: S.plano?.D, k: S.plano?.k },
    pontos: R.pontos.map((p) => ({ ...orig(p), zona: p.zona, vb: p.vb })), arestaRef: { a: orig(S.aresta.a), b: orig(S.aresta.b) },
  };
}
// medidas da parada: mono = VB medido agora; multi = dentes registrados
function medidasParada() {
  if (S.tipo === "multi") {
    if (!S.dentes.length) return { erro: "Registre pelo menos um dente (Registrar este dente) antes de registrar a parada." };
    const R = resultadoVB();
    if (R && R.pontos.length) return { erro: "Há pontos de VB medidos e não registrados como dente: registre o dente ou desfaça os pontos antes da parada." };
    return { medidas: S.dentes.map((d) => d.med) };
  }
  const R = resultadoVB();
  if (!R) return { erro: "Para registrar a parada: aresta de corte marcada e pelo menos um ponto de VB." };
  if (R.unidade !== "mm") return { erro: "Defina a escala: a parada precisa do VB em mm." };
  if (!R.zonas.B) return { erro: "Meça pelo menos um ponto na zona B: VBB e VBBmax saem dela." };
  return { medidas: [medidaAtual(R, 1)] };
}
function textoMedida(m) {
  if (m.tipo === "linear") { const r = medidaLinear(m.pts[0], m.pts[1], S.esc, 1); return S.esc ? `${virg(r.mm, 3)} ± ${virg(r.u, 3)} mm` : `${virg(r.px, 1)} px`; }
  if (m.tipo === "angulo") return `${virg(anguloVertice(m.pts[0], m.pts[1], m.pts[2]), 1)}°`;
  const f = ajusteCirculo(m.pts); if (!f) return "-";
  const k = S.esc ? S.esc.mmPorPx : 1, un = S.esc ? "mm" : "px", d = S.esc ? 3 : 1;
  return `${virg(f.r * k, d)}${Number.isFinite(f.ur) ? ` ± ${virg(f.ur * k, d)}` : ""} ${un}`;
}
function painel() {
  const tipo = S.tipo, Z = ZONAS[tipo], crit = { VBB: numero($("critVBB").value), VBBmax: numero($("critVBBmax").value) };
  // escala e resolucao
  if (S.plano && S.plano.erro) { $("infoEsc").textContent = "Referência abaixo do flanco: informe h e D (com D maior que h) para corrigir a escala."; $("infoEsc").className = "aviso"; }
  else $("infoEsc").className = "info";
  if (S.esc) {
    $("infoEsc").textContent = `1 px = ${virg(1000 * S.esc.mmPorPx, 2)} µm (${virg(1 / S.esc.mmPorPx, 1)} px/mm), incerteza ${virg(100 * S.esc.uMmPorPx / S.esc.mmPorPx, 1)} %.`
      + (S.plano && S.plano.k ? ` Corrigida pelo plano: fator ${virg(S.plano.k, 4)} (${virg(100 * (S.plano.k - 1), 1)} %).` : "");
    const rs = resolucaoSuficiente(S.esc, Math.min(...[crit.VBB, crit.VBBmax].filter((v) => v > 0)));
    $("infoRes").textContent = rs ? (rs.ok ? `O critério cobre ${virg(rs.px, 0)} px: resolução suficiente.` : `Atenção: o critério cobre só ${virg(rs.px, 0)} px. Um erro de 1 px passa de 5 % do critério: aproxime a câmera ou use o microscópio.`) : "";
    $("infoRes").className = rs && !rs.ok ? "aviso" : "nota";
  } else { if (!(S.plano && S.plano.erro)) $("infoEsc").textContent = modoEsc() === "direta" ? "Informe a escala em µm/px." : "Sem escala: as medidas ficam em pixels."; $("infoRes").textContent = ""; }
  // VB por zona
  const R = resultadoVB(), tb = $("tabVB"); tb.replaceChildren();
  const cab = tb.createTHead().insertRow(); for (const h of [tipo === "mono" ? "Zona" : "Classe", "Pontos", "VB média", "VB máx."]) { const th = document.createElement("th"); th.textContent = h; cab.appendChild(th); }
  const corpo = tb.createTBody();
  for (const z of Z.lista) {
    const d = R && R.zonas[z], tr = corpo.insertRow();
    [Z.curto[z], d ? String(d.n) : "0", d ? fmtV(d.media, R.unidade) : "–", d ? fmtV(d.max, R.unidade) : "–"].forEach((t) => { tr.insertCell().textContent = t; });
  }
  const sit = $("situacao"); sit.replaceChildren();
  $("blocoDentes").hidden = tipo !== "multi";
  if (tipo === "multi") painelDentes(R, crit);
  else if (R && R.unidade === "mm") for (const c of avaliarCriterios(R, crit)) {
    const d = document.createElement("div"); d.className = "criterio " + (c.atingido ? "fim" : "ok");
    d.innerHTML = ""; const a = document.createElement("span"), b = document.createElement("strong");
    a.textContent = `${c.nome === "VBB" ? "VBB" : "VBBmax"} ${virg(c.valor, 3)} mm de ${virg(c.limite, 2)} mm`; b.textContent = c.atingido ? "fim de vida" : "dentro";
    d.append(a, b); sit.appendChild(d);
  } else if (R) { const p = document.createElement("p"); p.className = "nota"; p.textContent = "Defina a escala para comparar com os critérios em mm."; sit.appendChild(p); }
  // geometria
  const ul = $("listaMed"); ul.replaceChildren();
  if (!S.medidas.length) { const li = document.createElement("li"); li.className = "vazio-lista"; li.textContent = "Nenhuma medida de geometria."; ul.appendChild(li); }
  S.medidas.forEach((m, i) => {
    const li = document.createElement("li"), t = document.createElement("span"), v = document.createElement("strong"), bt = document.createElement("button");
    t.textContent = `${{ linear: "L", angulo: "A", raio: "R" }[m.tipo]}${i + 1} ${{ linear: "linear", angulo: "ângulo", raio: "raio" }[m.tipo]}`; v.textContent = textoMedida(m);
    bt.type = "button"; bt.textContent = "Excluir"; bt.setAttribute("aria-label", `Excluir a medida ${i + 1}`);
    bt.addEventListener("click", () => { guardar(); S.medidas.splice(i, 1); S.sel = null; atualizar(); });
    li.append(t, v, bt); ul.appendChild(li);
  });
  $("notaNorma").textContent = NOTA[tipo];
}
function instrucao() {
  let m = DICA[S.ferr];
  if (!S.img) m = "Abra uma imagem da ferramenta (ou o exemplo) para começar.";
  else if (S.ferr === "escala" && modoEsc() === "direta") m = "Escala informada em µm/px no painel: não é preciso marcar pontos.";
  else if (S.ferr !== "escala" && !S.esc && S.ferr !== "mover") m += " Sem escala, os valores saem em pixels.";
  if (PASSOS[S.ferr] && S.temp.length) m += ` (${S.temp.length} de ${PASSOS[S.ferr]} pontos)`;
  if (S.ferr === "raio" && S.temp.length) m += ` (${S.temp.length} pontos)`;
  $("instrucao").textContent = m;
}
function atualizar() {
  $("btConcluirRaio").hidden = !(S.ferr === "raio" && S.temp.length >= 3);
  instrucao(); painel(); desenhar();
}
function escolherFerr(f) {
  S.ferr = f; S.temp = []; cv.dataset.ferr = f;
  document.querySelectorAll("button.ferr").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ferr === f)));
  atualizar();
}

// ---- imagem -----------------------------------------------------------------------
// SHA-256 do arquivo (rastreabilidade: a medida fica ligada a esta imagem exata)
async function sha256(blob) {
  if (!crypto.subtle) return "";
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()));
  return Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("");
}
async function abrirImagem(blob, nome) {
  try {
    let img = await createImageBitmap(blob, { imageOrientation: "from-image" });
    const tamOrig = { w: img.width, h: img.height }, r = reducaoImagem(img.width, img.height);
    if (r.fator > 1) { const red = await createImageBitmap(img, { resizeWidth: r.largura, resizeHeight: r.altura, resizeQuality: "high" }); img.close(); img = red; }
    Object.assign(S, { img, nome, fator: r.fator, tamOrig, sha: "", escPts: null, esc: null, escBase: null, aresta: null, vb: [], medidas: [], hist: [], temp: [], sel: null });
    calcularEscala();
    $("vazio").hidden = true;
    $("infoImg").textContent = `${nome}: ${tamOrig.w} × ${tamOrig.h} px.` + (r.fator > 1 ? ` Acima de 40 MP: medida numa cópia de ${r.largura} × ${r.altura} px (as medidas em mm não mudam; os pontos no CSV ficam em px da imagem original).` : "");
    sha256(blob).then((h) => { S.sha = h; if (h) $("infoImg").title = `SHA-256: ${h}`; }).catch(() => {});
    redimensionar(); ajustar(); atualizar(); cv.focus({ preventScroll: true });
  } catch (e) { $("infoImg").textContent = `Não foi possível abrir a imagem (${e.message}).`; }
}

// ---- exportacao -------------------------------------------------------------------
function csv() {
  const n = (v) => String(v).replace(".", ","), f = S.fator || 1;
  const L = ["tipo;item;valor;unidade;incerteza;x_px;y_px", `imagem;${S.nome.replace(/;/g, ",")};${S.tamOrig ? `${S.tamOrig.w}x${S.tamOrig.h}` : ""};px;;;`, `imagem;sha256;${S.sha};;;;`];
  if (f > 1) L.push(`imagem;reducao para medicao;${n(f)};fator;;;`);
  L.push(`escala;modo;${modoEsc() === "direta" ? "um/px informado" : "2 pontos na imagem"};;;;`);
  L.push(`escala;plano da referencia;${modoPlano() === "abaixo" ? "abaixo do flanco" : "no plano do flanco"};;;;`);
  if (S.plano && S.plano.k) L.push(`escala;h;${n(S.plano.h)};mm;1;;`, `escala;D;${n(S.plano.D)};mm;${n(0.1 * S.plano.D)};;`, `escala;fator do plano k;${n(S.plano.k)};;${n(S.plano.uK)};;`);
  if (S.esc) L.push(`escala;mm_por_px;${n(S.esc.mmPorPx)};mm/px;${n(S.esc.uMmPorPx)};;`);
  const R = resultadoVB();
  if (R) {
    for (const z of ZONAS[S.tipo].lista) if (R.zonas[z]) L.push(`VB;zona ${z} media;${virg(R.zonas[z].media, 4)};${R.unidade};;;`, `VB;zona ${z} max;${virg(R.zonas[z].max, 4)};${R.unidade};;;`);
    R.pontos.forEach((p, i) => L.push(`VB_ponto;${i + 1} zona ${p.zona};${virg(p.vb, 4)};${R.unidade};;${virg(p.x * f, 1)};${virg(p.y * f, 1)}`));
  }
  S.medidas.forEach((m, i) => L.push(`${m.tipo};${i + 1};${textoMedida(m).replace(/ ± .*$/, "").replace(/[^0-9,.-]/g, "")};${m.tipo === "angulo" ? "graus" : S.esc ? "mm" : "px"};;;`));
  if (S.tipo === "multi") for (const d of S.dentes) L.push(`dente;${d.aresta} uniforme;${Number.isFinite(d.vbU) ? virg(d.vbU, 4) : ""};mm;;;`, `dente;${d.aresta} maximo;${virg(d.vbMax, 4)};mm;;;`, `dente;${d.aresta} imagem;${String(d.imagem).replace(/;/g, ",")} ${d.sha};;;;`);
  if (S.tipo === "multi") { const av = avaliarDentes(S.dentes, { uniforme: numero($("critVBB").value), localizado: numero($("critVBBmax").value) });
    if (av && av.uniforme) L.push(`criterio;uniforme media dos dentes (ISO 8688-2 7.4.1);${virg(av.uniforme.valor, 4)};mm;limite ${virg(av.uniforme.limite, 3)};${av.uniforme.atingido ? "fim de vida" : "dentro"};`);
    if (av && av.localizado) L.push(`criterio;localizado maximo em um dente (ISO 8688-2 7.4.1);${virg(av.localizado.valor, 4)};mm;limite ${virg(av.localizado.limite, 3)};${av.localizado.atingido ? "fim de vida" : "dentro"};dente ${av.localizado.aresta}`); }
  baixar(new Blob([L.join("\r\n") + "\r\n"], { type: "text/csv" }), `${(S.nome || "imagem").replace(/\.[^.]+$/, "")}_desgaste.csv`);
}
function pngBlob() {
  if (!S.img) return Promise.resolve(null);
  const c = document.createElement("canvas"); c.width = S.img.width; c.height = S.img.height;
  const k = c.getContext("2d"), vis = { s: S.s, ox: S.ox, oy: S.oy, mouse: S.mouse };
  Object.assign(S, { s: 1, ox: 0, oy: 0, mouse: null });
  k.drawImage(S.img, 0, 0); sobreposicao(k);
  Object.assign(S, vis);
  return new Promise((ok) => c.toBlob(ok, "image/png"));
}
async function png() { const b = await pngBlob(); if (b) baixar(b, `${(S.nome || "imagem").replace(/\.[^.]+$/, "")}_medida.png`); }

// tabela de dentes registrados e criterios da ISO 8688-2 (7.4.1)
function linhaCriterio(el, txt, atingido) {
  const d = document.createElement("div"), a = document.createElement("span"), b = document.createElement("strong");
  d.className = "criterio " + (atingido ? "fim" : "ok"); a.textContent = txt; b.textContent = atingido ? "fim de vida" : "dentro"; d.append(a, b); el.appendChild(d);
}
function painelDentes(R, crit) {
  const atual = R && R.unidade === "mm" ? resumoDente(R) : null, sit = $("situacao");
  if (atual) { const p = document.createElement("p"); p.className = "info"; p.textContent = `Dente em medição: uniforme ${Number.isFinite(atual.vbU) ? virg(atual.vbU, 3) + " mm" : "sem pontos"} · máximo ${virg(atual.vbMax, 3)} mm.`; sit.appendChild(p); }
  else if (R) { const p = document.createElement("p"); p.className = "nota"; p.textContent = "Defina a escala para registrar o dente em mm."; sit.appendChild(p); }
  const tb = $("tabDentes"); tb.replaceChildren();
  const av = avaliarDentes(S.dentes, { uniforme: crit.VBB, localizado: crit.VBBmax });
  if (S.dentes.length) {
    const cab = tb.createTHead().insertRow(); for (const h of ["Dente", "Unif. [mm]", "Máx. [mm]", ""]) { const th = document.createElement("th"); th.textContent = h; cab.appendChild(th); }
    const corpo = tb.createTBody();
    S.dentes.forEach((d, i) => {
      const tr = corpo.insertRow(); if (av && d.aresta === av.maisDesgastada) tr.className = "pior";
      [`${d.aresta}${av && d.aresta === av.maisDesgastada ? " (pior)" : ""}`, Number.isFinite(d.vbU) ? virg(d.vbU, 3) : "–", virg(d.vbMax, 3)].forEach((t) => { tr.insertCell().textContent = t; });
      const bt = document.createElement("button"); bt.type = "button"; bt.textContent = "×"; bt.className = "mini"; bt.title = `Excluir o dente ${d.aresta}`; bt.setAttribute("aria-label", `Excluir o dente ${d.aresta}`);
      bt.addEventListener("click", () => { S.dentes.splice(i, 1); atualizar(); }); tr.insertCell().appendChild(bt);
    });
  }
  const sd = $("situacaoDentes"); sd.replaceChildren();
  if (av && av.uniforme) linhaCriterio(sd, `Uniforme: média de ${av.uniforme.n} dente(s) ${virg(av.uniforme.valor, 3)} mm de ${virg(av.uniforme.limite, 2)} mm`, av.uniforme.atingido);
  if (av && av.localizado) linhaCriterio(sd, `Localizado: ${virg(av.localizado.valor, 3)} mm no dente ${av.localizado.aresta}, de ${virg(av.localizado.limite, 2)} mm`, av.localizado.atingido);
}

// ---- eventos ----------------------------------------------------------------------
function iniciar() {
  $("versao").textContent = `Versão ${VERSAO}.`;
  const aplicaTipo = () => {
    S.tipo = document.querySelector('input[name="tipo"]:checked').value;
    $("rotAresta").hidden = S.tipo !== "multi";
    $("critVBB").value = virg(CRIT[S.tipo].VBB, 1); $("critVBBmax").value = virg(CRIT[S.tipo].VBBmax, 1);
    $("rotCrit1").innerHTML = ROT_CRIT[S.tipo][0]; $("rotCrit2").innerHTML = ROT_CRIT[S.tipo][1];   // textos fixos do codigo, sem dado do usuario
    montarZonas(); atualizar();
  };
  document.querySelectorAll('input[name="tipo"]').forEach((r) => r.addEventListener("change", aplicaTipo));
  for (const id of ["critVBB", "critVBBmax"]) $(id).addEventListener("input", atualizar);
  for (const id of ["escMm", "escUm", "escUmU", "planoH", "planoD"]) $(id).addEventListener("input", () => { calcularEscala(); atualizar(); });
  document.querySelectorAll('input[name="modoEsc"], input[name="plano"]').forEach((r) => r.addEventListener("change", () => { calcularEscala(); atualizar(); }));
  document.querySelectorAll("button.ferr").forEach((b) => b.addEventListener("click", () => escolherFerr(b.dataset.ferr)));
  $("btZoomMais").addEventListener("click", () => zoom(1.25)); $("btZoomMenos").addEventListener("click", () => zoom(0.8)); $("btAjustar").addEventListener("click", ajustar);
  $("btDesfazer").addEventListener("click", desfazer); $("btConcluirRaio").addEventListener("click", concluirRaio);
  $("btCSV").addEventListener("click", csv); $("btRegistrarDente").addEventListener("click", registrarDente); $("btPNG").addEventListener("click", png);
  $("arqImg").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) abrirImagem(f, f.name); });
  $("btExemplo").addEventListener("click", async () => { const r = await fetch(`exemplos/${EXEMPLO.arquivo}`); abrirImagem(await r.blob(), EXEMPLO.arquivo); });
  const zona = $("soltarImg");
  zona.addEventListener("dragover", (e) => { e.preventDefault(); zona.classList.add("sobre"); });
  zona.addEventListener("dragleave", () => zona.classList.remove("sobre"));
  zona.addEventListener("drop", (e) => { e.preventDefault(); zona.classList.remove("sobre"); const f = e.dataTransfer.files[0]; if (f) abrirImagem(f, f.name); });
  // ponteiro: clique marca; arrasto (Mover, Espaco ou botao do meio) desloca a vista
  cv.addEventListener("pointerdown", (e) => {
    const desloca = S.ferr === "mover" || S.espaco || e.button === 1;
    S.arr = { x: e.clientX, y: e.clientY, ox: S.ox, oy: S.oy, desloca, moveu: false };
    if (desloca) { cv.setPointerCapture(e.pointerId); cv.classList.add("arrastando"); }
  });
  cv.addEventListener("pointermove", (e) => {
    const r = cv.getBoundingClientRect(); S.mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (S.arr && S.arr.desloca) { const dx = e.clientX - S.arr.x, dy = e.clientY - S.arr.y; if (Math.hypot(dx, dy) > 3) S.arr.moveu = true; S.ox = S.arr.ox + dx; S.oy = S.arr.oy + dy; }
    if (S.img) { const p = paraImg(e); $("estado").textContent = `x ${virg(p.x, 1)} px · y ${virg(p.y, 1)} px${S.esc ? ` · ${virg(p.x * S.esc.mmPorPx, 3)} ; ${virg(p.y * S.esc.mmPorPx, 3)} mm` : ""} · zoom ${virg(S.s * 100, 0)} %`; }
    desenhar();
  });
  cv.addEventListener("pointerup", (e) => {
    const a = S.arr; S.arr = null; cv.classList.remove("arrastando");
    if (!a || e.button !== 0) return;
    if (a.desloca && a.moveu) return;
    if (S.espaco) return;
    clicar(paraImg(e));
  });
  cv.addEventListener("pointerleave", () => { S.mouse = null; desenhar(); });
  cv.addEventListener("wheel", (e) => { if (!S.img) return; e.preventDefault(); const r = cv.getBoundingClientRect(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  cv.addEventListener("dblclick", (e) => { e.preventDefault(); concluirRaio(); });
  document.addEventListener("keydown", (e) => {
    const emCampo = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
    if (e.key === " " && !emCampo) { S.espaco = true; if (e.target === cv) e.preventDefault(); }
    if (emCampo) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); return desfazer(); }
    if (e.target !== cv) return;
    const passo = e.shiftKey ? 10 : 1, d = { ArrowLeft: [-passo, 0], ArrowRight: [passo, 0], ArrowUp: [0, -passo], ArrowDown: [0, passo] }[e.key];
    if (d) { e.preventDefault(); if (!moverSelecionado(d[0], d[1])) { S.ox -= d[0] * 10; S.oy -= d[1] * 10; desenhar(); } }
    if (e.key === "+" || e.key === "=") zoom(1.25);
    if (e.key === "-") zoom(0.8);
    if (e.key === "0") ajustar();
    if (e.key === "Enter") concluirRaio();
    if (e.key === "Escape") { S.temp = []; S.sel = null; atualizar(); }
  });
  document.addEventListener("keyup", (e) => { if (e.key === " ") S.espaco = false; });
  new ResizeObserver(redimensionar).observe(cv);
  escolherFerr("escala"); aplicaTipo();
  iniciarEnsaio({
    tipo: () => S.tipo,
    criterios: () => ({ VBB: numero($("critVBB").value) || 0, VBBmax: numero($("critVBBmax").value) || 0 }),
    definirTipo: (tipo, crit) => {
      document.querySelector(`input[name="tipo"][value="${tipo === "multi" ? "multi" : "mono"}"]`).checked = true; aplicaTipo();
      $("critVBB").value = virg(crit.VBB, 2); $("critVBBmax").value = virg(crit.VBBmax, 2); atualizar();
    },
    travarTipo: (t) => document.querySelectorAll('input[name="tipo"]').forEach((r) => { r.disabled = t; r.closest("label").title = t ? "Tipo fixado pelo ensaio aberto" : ""; }),
    medidasParada, pngBlob,
    limparParada: () => { guardar(); S.vb = []; S.dentes = []; S.sel = null; if (S.tipo === "multi") $("nAresta").value = "1"; atualizar(); },
  });
}
iniciar();
