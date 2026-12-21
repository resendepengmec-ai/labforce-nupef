// app.js - interface da previa do modulo de vida da ferramenta.
import { ajustarTaylor, preverVida, vcParaVida, METODOS, VARIAVEIS, PROCESSOS, ajustarCurva } from "./taylor.js";
import { lerEnsaioDesgaste, ensaioManual, montarPontos, noGrupo, exemploEstudo, BASES, novoEstudo, validarEstudo, paraGravarEstudo, compararCopias } from "./estudo.js";
import { criarArmazem } from "../../comum/js/armazem.js";
import { lerXlsx, lerCsv } from "../../comum/js/xlsx.js";
import { detectarTabelas, ensaiosDaTabela, resumoTabela } from "./importar.js";
import { painel, novaFigura, paraPNG, figuraViva, ESTILOS, ticksLineares } from "../../comum/js/graficos.js";
import { $, virg, numero } from "../../comum/js/ui.js";
import { baixar } from "../../comum/js/saida.js";

const VERSAO = "previa 0.4.0";
const S = { ensaios: [], mod: null, M: null, grupo: "", imp: null };
const A = criarArmazem({ bd: "labforce-vida", sufixo: "vida", id: "vida-estudo" });
// G: estudo aberto. meta = {id, criado, gravacao}; pasta = handle (Chrome/Edge); pendente = mudancas sem arquivo
const G = { meta: novoEstudo(), pasta: null, pendente: false, timer: 0, quieto: true, lista: [] };

const processo = () => document.querySelector('input[name="processo"]:checked').value;
const estendida = () => document.querySelector('input[name="modelo"]:checked').value === "estendida";
const criterio = () => ({ qual: Number($("critQual").value), valor: numero($("critValor").value), metodo: $("critMetodo").value });
const varsProcesso = () => PROCESSOS[processo()].vars;
function varsModelo() {
  if (!estendida()) return ["vc"];
  return ["vc", ...varsProcesso().slice(1).filter((v) => document.getElementById(`usa_${v}`)?.checked)];
}
const fmt = (v, d = 3) => (Number.isFinite(v) ? virg(v, d) : "–");
const fmtG = (v) => { if (!Number.isFinite(v)) return "–"; const a = Math.abs(v); if (a >= 1e5 || (a > 0 && a < 1e-3)) return v.toExponential(3).replace(".", ",").replace(/e\+?(-?)(\d+)/, " × 10^$1$2"); return virg(v, a >= 1000 ? 0 : a >= 100 ? 1 : a >= 10 ? 2 : a >= 1 ? 3 : 4); };
const unBase = () => BASES[S.M?.base || "tempo"]?.un ?? "min";
function msg(t, tipo = "info") { const el = $("msgEnsaios"); el.textContent = t; el.className = tipo; }

// ---- cartao 1 -------------------------------------------------------------------------
function montarVars() {
  const el = $("varsExt"), antes = Object.fromEntries([...el.querySelectorAll("input")].map((i) => [i.value, i.checked]));
  el.replaceChildren();
  for (const v of varsProcesso().slice(1)) {
    const l = document.createElement("label"), i = document.createElement("input");
    i.type = "checkbox"; i.id = `usa_${v}`; i.value = v; i.checked = antes[v] ?? true; i.addEventListener("change", calcular);
    l.append(i, ` ${VARIAVEIS[v].rot} (${VARIAVEIS[v].nome})`); el.appendChild(l);
  }
  el.hidden = !estendida();
}

// ---- cartao 2: ensaios --------------------------------------------------------------------
function tabela() {
  const tb = $("tabEnsaios"); tb.replaceChildren();
  if (!S.ensaios.length) { const td = tb.insertRow().insertCell(); td.className = "vazio-lista"; td.textContent = "Nenhum ensaio. Adicione ensaios do módulo de desgaste, uma vida medida ou o exemplo."; return; }
  const vars = varsProcesso(), cab = tb.createTHead().insertRow();
  for (const h of ["Usar", "Ensaio", "Grupo", "Origem", ...vars.map((v) => `${VARIAVEIS[v].rot} [${VARIAVEIS[v].un}]`), `Vida [${unBase()}]`, "Situação", ""]) { const th = document.createElement("th"); th.textContent = h; cab.appendChild(th); }
  const corpo = tb.createTBody();
  const ocultos = S.ensaios.filter((e) => !noGrupo(e, S.grupo)).length;
  S.ensaios.forEach((e, i) => {
    if (!noGrupo(e, S.grupo)) return;       // outro grupo: oculto (continua no estudo)
    const tr = corpo.insertRow(), r = S.M?.vidas[e.id], noG = true; if (!e.usar || !noG) tr.className = "fora";
    const cU = document.createElement("input"); cU.type = "checkbox"; cU.checked = e.usar; cU.setAttribute("aria-label", `Usar o ensaio ${e.nome}`);
    cU.addEventListener("change", () => { e.usar = cU.checked; calcular(); }); tr.insertCell().appendChild(cU);
    const nm = document.createElement("input"); nm.type = "text"; nm.className = "nome"; nm.value = e.nome; nm.maxLength = 80; nm.setAttribute("aria-label", "Nome do ensaio");
    nm.addEventListener("change", () => { e.nome = nm.value.trim() || e.nome; calcular(); }); tr.insertCell().appendChild(nm);
    const gr = document.createElement("input"); gr.type = "text"; gr.className = "grupo"; gr.value = e.grupo || ""; gr.maxLength = 40; gr.setAttribute("aria-label", `Grupo (meio) do ensaio ${e.nome}`);
    gr.addEventListener("change", () => { e.grupo = gr.value.trim(); grupos(); calcular(); }); tr.insertCell().appendChild(gr);
    const pl = / · (.*), linha (\d+)$/.exec(e.arquivo || ""), cO = tr.insertCell();
    cO.textContent = e.origem === "manual" ? "vida medida" : pl ? `planilha · ${pl[1]} L${pl[2]}` : `desgaste (${e.arquivo})`; if (e.arquivo) cO.title = e.arquivo;
    for (const v of vars) {
      const inp = document.createElement("input"); inp.type = "text"; inp.inputMode = "decimal"; inp.value = Number.isFinite(e.cond[v]) ? virg(e.cond[v], e.cond[v] < 1 ? 3 : 1).replace(/,?0+$/, "") : "";
      inp.setAttribute("aria-label", `${VARIAVEIS[v].nome} do ensaio ${e.nome}`);
      inp.addEventListener("change", () => { e.cond[v] = numero(inp.value); calcular(); }); tr.insertCell().appendChild(inp);
    }
    const cT = tr.insertCell();
    if (e.origem === "manual") {
      const inp = document.createElement("input"); inp.type = "text"; inp.inputMode = "decimal"; inp.value = Number.isFinite(e.Tmanual) ? virg(e.Tmanual, 3) : ""; inp.setAttribute("aria-label", `Vida medida do ensaio ${e.nome}`);
      inp.addEventListener("change", () => { e.Tmanual = numero(inp.value); calcular(); }); cT.appendChild(inp);
    } else cT.textContent = r && r.T > 0 ? fmt(r.T, 3) : "–";
    const cS = tr.insertCell(); cS.className = "situ";
    if (!e.usar) cS.textContent = "fora do ajuste";
    else if (!noG) cS.textContent = "outro grupo";
    else if (r?.erro) { cS.textContent = r.erro; cS.classList.add("aviso-t"); }
    else if (r?.extrapolado) { cS.textContent = "extrapolada: o critério não foi atingido nas paradas"; cS.classList.add("aviso-t"); }
    else if (r) cS.textContent = e.origem === "manual" ? "informada" : METODOS[r.metodo]?.rot ?? "";
    if (e.avisos?.length) { const s = document.createElement("span"); s.className = "av"; s.textContent = ` ⚠ ${e.avisos.length}`; s.title = e.avisos.join("\n"); s.setAttribute("aria-label", `${e.avisos.length} aviso(s): ${e.avisos.join(" ")}`); cS.appendChild(s); }
    const bx = document.createElement("button"); bx.type = "button"; bx.className = "mini"; bx.textContent = "×"; bx.title = `Remover ${e.nome}`; bx.setAttribute("aria-label", `Remover o ensaio ${e.nome}`);
    bx.addEventListener("click", () => { S.ensaios.splice(i, 1); calcular(); }); tr.insertCell().appendChild(bx);
  });
  if (ocultos) { const td = corpo.insertRow().insertCell(); td.colSpan = 7 + vars.length; td.className = "vazio-lista"; td.textContent = `${ocultos} ensaio(s) de outros grupos ocultos: escolha “todos os grupos” para ver.`; }
}

async function adicionarArquivos(files) {
  const erros = []; let n = 0;
  for (const f of files) {
    const r = lerEnsaioDesgaste(await f.text(), f.name);
    if (!r.ok) { erros.push(...r.erros); continue; }
    const i = S.ensaios.findIndex((e) => e.id === r.ensaio.id);
    if (i >= 0) S.ensaios[i] = { ...r.ensaio, cond: { ...r.ensaio.cond, ...S.ensaios[i].cond }, usar: S.ensaios[i].usar };   // mesmo ensaio: atualiza a curva, mantem as condicoes editadas
    else S.ensaios.push(r.ensaio);
    n++;
  }
  calcular();
  msg(`${n} ensaio(s) adicionado(s).${erros.length ? " " + erros.join(" ") : ""}`, erros.length ? "aviso" : "info");
}

// ---- grupos (meio) e avisos ----------------------------------------------------------------
function grupos() {
  const G = [...new Set(S.ensaios.map((e) => e.grupo || "").filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  if (S.grupo && !G.includes(S.grupo)) S.grupo = "";
  const sel = $("selGrupo"); sel.replaceChildren(...["", ...G].map((g) => { const o = document.createElement("option"); o.value = g; o.textContent = g ? `${g} (${S.ensaios.filter((e) => e.grupo === g).length})` : "todos os grupos"; return o; }));
  sel.value = S.grupo; $("linGrupo").hidden = !G.length;
}
function listaAvisos() {
  const L = S.ensaios.filter((e) => e.avisos?.length), ul = $("listaAvisos"); ul.replaceChildren();
  for (const e of L) for (const a of e.avisos) { const li = document.createElement("li"); li.textContent = `${e.nome}: ${a}`; ul.appendChild(li); }
  $("avisosEnsaios").hidden = !L.length; $("sumAvisos").textContent = `Avisos da importação (${L.length} ensaio(s))`;
}

// ---- importacao de planilha --------------------------------------------------------------------
async function lerPlanilha(f) {
  msg(`Lendo “${f.name}”…`);
  let abas;
  try { abas = /\.(csv|txt)$/i.test(f.name) ? lerCsv(await f.text()).abas : (await lerXlsx(await f.arrayBuffer())).abas; }
  catch (e) { return msg(`${f.name}: ${e.message}`, "aviso"); }
  const tabs = detectarTabelas(abas);
  if (!tabs.length) return msg(`${f.name}: nenhuma tabela de vida reconhecida. O cabeçalho precisa da velocidade de corte (vc ou Velocidade) e de pares de colunas por parada, como “Comp 1 | Desgaste 1” (VB em mm) ou “C1 (mm) | D1 (µm)”.`, "aviso");
  S.imp = { arquivo: f.name, abas, tabs };
  const L = $("listaTabs"); L.replaceChildren();
  tabs.forEach((t, i) => {
    const l = document.createElement("label"), c = document.createElement("input"), s = document.createElement("span");
    c.type = "checkbox"; c.value = String(i); c.checked = true; s.textContent = resumoTabela(t, abas); l.append(c, s); L.appendChild(l);
  });
  $("tituloImport").textContent = `${f.name}: ${tabs.length} tabela(s) de vida encontrada(s)`;
  $("painelImport").hidden = false; msg("");
}
function importar() {
  const I = S.imp; if (!I) return;
  const sel = [...$("listaTabs").querySelectorAll("input:checked")].map((c) => I.tabs[Number(c.value)]);
  if (!sel.length) return msg("Marque pelo menos uma tabela.", "aviso");
  const vazio = !S.ensaios.length, avisos = []; let n = 0, novos = 0;
  for (const t of sel) {
    const r = ensaiosDaTabela(t, I.abas, { arquivo: I.arquivo, base: $("baseImport").value });
    avisos.push(...r.avisos);
    for (const e of r.ensaios) {
      const i = S.ensaios.findIndex((x) => x.id === e.id);
      if (i >= 0) S.ensaios[i] = { ...e, nome: S.ensaios[i].nome, usar: S.ensaios[i].usar, grupo: S.ensaios[i].grupo ?? e.grupo };   // reimportar: curva nova, edicoes mantidas
      else { S.ensaios.push(e); novos++; }
      n++;
    }
  }
  if (vazio && sel[0]) { document.querySelector(`input[name="processo"][value="${sel[0].processo}"]`).checked = true; montarVars(); }
  S.imp = null; $("painelImport").hidden = true;
  grupos(); calcular();
  const fora = S.ensaios.filter((e) => !e.usar).length, comAv = S.ensaios.filter((e) => e.avisos?.length).length;
  msg(`${n} ensaio(s) importado(s) (${novos} novo(s)). ${comAv ? `${comAv} com avisos (lista abaixo da tabela). ` : ""}${fora ? `${fora} fora do ajuste. ` : ""}Confira o critério de fim de vida no cartão 1${$("linGrupo").hidden ? "" : " e escolha o grupo (meio) a ajustar: misturar meios diferentes numa equação de Taylor não tem sentido físico"}.${avisos.length ? " " + [...new Set(avisos)].join(" ") : ""}`, comAv || avisos.length ? "aviso" : "info");
}

// ---- graficos -------------------------------------------------------------------------------
const corE = (k) => ESTILOS[k % ESTILOS.length];
function figCurvas() {
  const L = S.ensaios.filter((e) => e.usar && e.origem === "desgaste" && noGrupo(e, S.grupo)), c = criterio(), un = unBase();
  const { c: cv, ctx } = novaFigura(900, 400);
  let xmax = 1e-6, ymax = c.valor > 0 ? c.valor : 0.1;
  for (const e of L) for (const p of e.curva) { xmax = Math.max(xmax, p.base); ymax = Math.max(ymax, c.qual ? p.c2 : p.c1); }
  for (const e of L) { const T = S.M?.vidas[e.id]?.T; if (T > xmax) xmax = T; }
  xmax *= 1.05; ymax *= 1.12;
  const series = [];
  L.forEach((e, k) => {
    const st = corE(k), pts = e.curva.map((p) => ({ base: p.base, v: c.qual ? p.c2 : p.c1 }));
    const aj = c.metodo !== "interp" ? ajustarCurva(pts, c.metodo) : null;
    series.push({ x: pts.map((p) => p.base), y: pts.map((p) => p.v), cor: st.cor, marca: st.marca, tam: st.tam, soMarca: !!aj, rotulo: e.nome });
    if (aj) { const xs = Array.from({ length: 101 }, (_, i) => (xmax * i) / 100); series.push({ x: xs, y: xs.map(aj.f), cor: st.cor, largura: 1.2 }); }
    const r = S.M?.vidas[e.id];
    if (r?.T > 0) series.push({ x: [r.T], y: [c.valor], cor: st.cor, marca: r.extrapolado ? "s" : "d", tam: 11, soMarca: true });
  });
  if (c.valor > 0) series.push({ x: [0, xmax], y: [c.valor, c.valor], cor: "#000", traco: "--", largura: 1.5, rotulo: `critério ${virg(c.valor, 2)} mm` });
  painel(ctx, { x: 0, y: 0, w: 900, h: 400 }, { xlim: [0, xmax], ylim: [0, ymax], series, legenda: "se", titulo: "Curvas de desgaste e vida pelo critério", xlabel: `${BASES[S.M?.base || "tempo"].rot} [${un}]`, ylabel: c.qual ? "VB máximo [mm]" : "VB médio [mm]" });
  cv.setAttribute("role", "img"); cv.setAttribute("aria-label", `Curvas de desgaste de ${L.length} ensaios com o critério de ${virg(c.valor, 2)} mm.`);
  return cv;
}
// ticks "bonitos" em escala log: 1, 2, 5 x 10^k dentro de [a, b]
function ticksLog(a, b) {
  const t = []; for (let e = Math.floor(Math.log10(a)); e <= Math.ceil(Math.log10(b)); e++) for (const m of [1, 2, 5]) { const v = m * 10 ** e; if (v >= a * 0.999 && v <= b * 1.001) t.push(v); }
  if (t.length < 3) return ticksLineares(a, b, 5).t.filter((v) => v >= a && v <= b);   // faixa curta: ticks lineares
  return t;
}
function figTaylor() {
  const mod = S.mod, R = mod.residuos, un = unBase(), { c: cv, ctx } = novaFigura(760, 520);
  if (mod.vars.length === 1) {
    const v0 = Math.min(...R.map((r) => r.vc)) / 1.15, v1 = Math.max(...R.map((r) => r.vc)) * 1.15;
    const xs = Array.from({ length: 60 }, (_, i) => v0 * (v1 / v0) ** (i / 59)), pr = xs.map((vc) => preverVida(mod, { vc }));
    const T0 = Math.min(...R.map((r) => r.T), ...pr.map((p) => p.icPrev[0])) / 1.2, T1 = Math.max(...R.map((r) => r.T), ...pr.map((p) => p.icPrev[1])) * 1.2;
    const lx = (v) => Math.log10(v), tk = ticksLog(v0, v1);
    const med = R.filter((r) => !r.extrapolado), ext = R.filter((r) => r.extrapolado);
    const series = [
      { x: xs.map(lx), y: pr.map((p) => p.T), cor: ESTILOS[0].cor, largura: 2, rotulo: `Taylor: vc·T^${virg(mod.n, 3)} = ${fmtG(mod.C)}` },
      { x: xs.map(lx), y: pr.map((p) => p.icMedia[0]), cor: ESTILOS[0].cor, traco: ":", rotulo: "IC 95 % da média" }, { x: xs.map(lx), y: pr.map((p) => p.icMedia[1]), cor: ESTILOS[0].cor, traco: ":" },
      { x: xs.map(lx), y: pr.map((p) => p.icPrev[0]), cor: "#777", traco: "--", rotulo: "intervalo de previsão 95 %" }, { x: xs.map(lx), y: pr.map((p) => p.icPrev[1]), cor: "#777", traco: "--" },
      { x: med.map((r) => lx(r.vc)), y: med.map((r) => r.T), cor: ESTILOS[2].cor, marca: "o", tam: 8, soMarca: true, rotulo: "ensaios" },
    ];
    if (ext.length) series.push({ x: ext.map((r) => lx(r.vc)), y: ext.map((r) => r.T), cor: ESTILOS[2].cor, marca: "s", tam: 8, soMarca: true, rotulo: "vida extrapolada" });
    painel(ctx, { x: 0, y: 0, w: 760, h: 520 }, { xlim: [lx(v0), lx(v1)], ylim: [T0, T1], logY: true, xticks: { pos: tk.map(lx), rot: tk.map((v) => String(v)) }, series, legenda: "ne", titulo: "Vida × velocidade de corte (escalas log)", xlabel: "vc [m/min]", ylabel: `T [${un}]` });
  } else {
    const a = Math.min(...R.map((r) => Math.min(r.T, r.Tprev))) / 1.3, b = Math.max(...R.map((r) => Math.max(r.T, r.Tprev))) * 1.3, lx = (v) => Math.log10(v), tk = ticksLog(a, b);
    painel(ctx, { x: 0, y: 0, w: 760, h: 520 }, { xlim: [lx(a), lx(b)], ylim: [a, b], logY: true, xticks: { pos: tk.map(lx), rot: tk.map((v) => String(v).replace(".", ",")) }, legenda: "nw",
      series: [{ x: [lx(a), lx(b)], y: [a, b], cor: "#777", traco: "--", rotulo: "previsto = medido" }, { x: R.map((r) => lx(r.T)), y: R.map((r) => r.Tprev), cor: ESTILOS[2].cor, marca: "o", tam: 8, soMarca: true, rotulo: "ensaios" }],
      titulo: "Taylor estendida: vida prevista × medida", xlabel: `T medida [${un}]`, ylabel: `T prevista [${un}]` });
  }
  cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "Gráfico da equação de Taylor ajustada com os ensaios.");
  return cv;
}

// ---- cartao 3: Taylor -------------------------------------------------------------------------
function equacaoTexto(mod) {
  if (mod.vars.length === 1) return `vc · T^${virg(mod.n, 3)} = ${fmtG(mod.C)}   (vc em m/min, T em ${unBase()})`;
  return `T = ${fmtG(mod.K)} · ` + mod.vars.map((v, i) => `${VARIAVEIS[v].rot}^${virg(mod.coef[i + 1].valor, 3)}`).join(" · ");
}
function painelTaylor() {
  const mod = S.mod, res = $("resTaylor"); res.replaceChildren();
  $("blocoTaylor").hidden = !(mod && !mod.erro);
  const avisos = [...(S.M?.erros || [])];
  if (!mod || mod.erro) { const p = document.createElement("p"); p.className = mod?.erro ? "aviso" : "nota"; p.textContent = mod?.erro ? `Sem ajuste: ${mod.erro}` : "Adicione 3 ensaios ou mais com vida e condições de corte."; res.appendChild(p); }
  if (mod?.aviso) avisos.push(mod.aviso);
  if (S.constantes?.length) avisos.push(`${S.constantes.join(" e ")} ${S.constantes.length > 1 ? "têm" : "tem"} o mesmo valor em todos os ensaios do ajuste: ${S.constantes.length > 1 ? "ficaram" : "ficou"} fora do modelo (o efeito não pode ser estimado).`);
  const nExt = (mod?.residuos || []).filter((r) => r.extrapolado).length;
  if (nExt) avisos.push(`${nExt} ensaio(s) com vida extrapolada entram no ajuste: o resultado depende da forma suposta da curva depois da última parada.`);
  for (const a of avisos) { const p = document.createElement("p"); p.className = "aviso"; p.textContent = a; res.appendChild(p); }
  if (!mod || mod.erro) { $("grafTaylor").replaceChildren(); return; }
  $("equacao").textContent = equacaoTexto(mod);
  const tb = $("tabCoef"); tb.replaceChildren(); const cab = tb.createTHead().insertRow();
  for (const h of ["Parâmetro", "Valor", "Erro-padrão", "IC 95 %"]) { const th = document.createElement("th"); th.textContent = h; cab.appendChild(th); }
  const corpo = tb.createTBody(), lin = (a, b, c, d) => { const tr = corpo.insertRow(); [a, b, c, d].forEach((t) => { tr.insertCell().textContent = t; }); };
  const ic = (x) => (mod.gl > 0 && x.every(Number.isFinite) ? `${fmtG(x[0])} a ${fmtG(x[1])}` : "–");
  mod.coef.forEach((c) => lin(c.nome, fmt(c.valor, 4), mod.gl > 0 ? fmt(c.ep, 4) : "–", ic(c.ic)));
  if (Number.isFinite(mod.n)) lin("n (vc · T^n)", fmt(mod.n, 4), "–", ic(mod.icN));
  if (Number.isFinite(mod.C)) lin("C [m/min]", fmtG(mod.C), "–", ic(mod.icC));
  $("notaAjuste").textContent = `${mod.nEnsaios} ensaios, ${mod.gl} grau(s) de liberdade, R² = ${fmt(mod.r2, 4)}${Number.isFinite(mod.r2aj) ? `, R² ajustado = ${fmt(mod.r2aj, 4)}` : ""}, desvio-padrão residual de ln T = ${fmt(mod.s, 4)}. Regressão de ln T em ln vc${mod.vars.length > 1 ? " e nas demais variáveis" : ""}; IC pela t de Student com ${mod.gl} gl.`
    + (mod.gl === 0 ? " Sem grau de liberdade: a equação passa exatamente pelos pontos e não há intervalo de confiança." : "") + (mod.gl > 0 && mod.gl < 3 ? " Poucos graus de liberdade: intervalos largos." : "");
  // previsao
  const cp = $("camposPrev");
  if (cp.dataset.vars !== mod.vars.join()) {
    cp.dataset.vars = mod.vars.join(); cp.replaceChildren();
    for (const v of mod.vars) { const l = document.createElement("label"), s = document.createElement("span"), i = document.createElement("input"); l.className = "lin"; s.textContent = `${VARIAVEIS[v].rot} [${VARIAVEIS[v].un}]`; i.id = `prev_${v}`; i.inputMode = "decimal"; i.value = String(+Math.sqrt(mod.faixa[v][0] * mod.faixa[v][1]).toPrecision(3)).replace(".", ","); i.addEventListener("input", prever); l.append(s, i); cp.appendChild(l); }
  }
  $("blocoVc").hidden = mod.vars.length !== 1 || !Number.isFinite(mod.C);
  $("vidaAlvo").previousElementSibling.textContent = `Vida desejada [${unBase()}]`;
  prever(); vcAlvo();
  $("grafTaylor").replaceChildren(figuraViva(figTaylor));
}
function prever() {
  const mod = S.mod, el = $("resPrev"); el.replaceChildren(); if (!mod || mod.erro) return;
  const cond = Object.fromEntries(mod.vars.map((v) => [v, numero($(`prev_${v}`)?.value)])), P = preverVida(mod, cond);
  if (!P) return;
  const p = document.createElement("p"), un = unBase();
  p.textContent = `Vida prevista: ${fmtG(P.T)} ${un}` + (mod.gl > 0 ? ` (média: ${fmtG(P.icMedia[0])} a ${fmtG(P.icMedia[1])}; novo ensaio: ${fmtG(P.icPrev[0])} a ${fmtG(P.icPrev[1])} ${un}, 95 %).` : ".");
  el.appendChild(p);
  if (P.fora.length) { const a = document.createElement("p"); a.className = "aviso"; a.textContent = `Extrapolação: ${P.fora.map((v) => `${VARIAVEIS[v].rot} fora da faixa ensaiada (${fmtG(mod.faixa[v][0])} a ${fmtG(mod.faixa[v][1])} ${VARIAVEIS[v].un})`).join("; ")}. A equação de Taylor não garante o resultado fora da faixa dos ensaios.`; el.appendChild(a); }
}
function vcAlvo() {
  const mod = S.mod, el = $("resVc"); el.replaceChildren(); const T = numero($("vidaAlvo").value);
  if (!mod || !(T > 0) || !Number.isFinite(mod.C)) return;
  const vc = vcParaVida(mod, T), p = document.createElement("p");
  p.textContent = `Velocidade de corte para ${fmtG(T)} ${unBase()}: ${fmtG(vc)} m/min.`; el.appendChild(p);
  if (vc < mod.faixa.vc[0] * 0.999 || vc > mod.faixa.vc[1] * 1.001) { const a = document.createElement("p"); a.className = "aviso"; a.textContent = `Extrapolação: fora da faixa ensaiada de vc (${fmtG(mod.faixa.vc[0])} a ${fmtG(mod.faixa.vc[1])} m/min).`; el.appendChild(a); }
}

// ---- exportacao -----------------------------------------------------------------------------
function csvTexto() {
  const mod = S.mod, c = criterio(), n = (v, d = 6) => (Number.isFinite(v) ? v.toFixed(d).replace(".", ",") : "");
  const vars = varsProcesso(), un = unBase();
  const L = [`modulo;vida da ferramenta (LabForce NUPEF) ${VERSAO}`, `processo;${PROCESSOS[processo()].rot}`, `criterio;${c.qual ? "VB maximo" : "VB medio"};${n(c.valor, 3)};mm;${METODOS[c.metodo].rot}`, "",
    ...(S.grupo ? [`grupo ajustado;${S.grupo.replace(/;/g, ",")}`] : []),
    ["ensaio", "grupo", "origem", "usar", ...vars.map((v) => `${v} [${VARIAVEIS[v].un}]`), `vida [${un}]`, "extrapolada", "situacao"].join(";")];
  for (const e of S.ensaios) { const r = S.M?.vidas[e.id]; L.push([e.nome.replace(/;/g, ","), (e.grupo || "").replace(/;/g, ","), e.origem, e.usar ? "sim" : "nao", ...vars.map((v) => n(e.cond[v], 4)), n(r?.T, 4), r?.extrapolado ? "sim" : "nao", (r?.erro || "").replace(/;/g, ",")].join(";")); }
  if (mod && !mod.erro) {
    L.push("", `equacao;${equacaoTexto(mod).replace(/;/g, ",")}`, "parametro;valor;erro padrao;IC95 inf;IC95 sup");
    for (const k of mod.coef) L.push([k.nome, n(k.valor), n(k.ep), n(k.ic[0]), n(k.ic[1])].join(";"));
    if (Number.isFinite(mod.n)) L.push(["n", n(mod.n), "", n(mod.icN?.[0]), n(mod.icN?.[1])].join(";"));
    if (Number.isFinite(mod.C)) L.push(["C [m/min]", n(mod.C), "", n(mod.icC?.[0]), n(mod.icC?.[1])].join(";"));
    L.push(`R2;${n(mod.r2)}`, `R2 ajustado;${n(mod.r2aj)}`, `s (ln T);${n(mod.s)}`, `graus de liberdade;${mod.gl}`, "", `ensaio;vida medida [${un}];vida prevista [${un}];residuo ln T`);
    for (const r of mod.residuos) L.push([r.nome.replace(/;/g, ","), n(r.T, 4), n(r.Tprev, 4), n(r.res)].join(";"));
  }
  return "\ufeff" + L.join("\r\n") + "\r\n";
}
const csv = () => baixar(new Blob([csvTexto()], { type: "text/csv" }), `${A.nomeArquivo(nomeEstudo())}_vida.csv`);
async function pngs() {
  if (S.ensaios.some((e) => e.usar && e.origem === "desgaste")) baixar(await paraPNG(figCurvas()), "vida_curvas_desgaste.png");
  if (S.mod && !S.mod.erro) baixar(await paraPNG(figTaylor()), "vida_taylor.png");
}

// ---- calculo --------------------------------------------------------------------------------
function calcular() {
  S.M = montarPontos(S.ensaios, criterio(), S.grupo);
  // variaveis com o mesmo valor em todos os ensaios nao entram no modelo estendido (o ajuste seria singular)
  const vm = varsModelo(), P = S.M.pontos;
  S.constantes = P.length > 1 ? vm.slice(1).filter((v) => P.every((p) => Number.isFinite(p[v])) && P.every((p) => p[v] === P[0][v])) : [];
  const vars = vm.filter((v) => !S.constantes.includes(v));
  S.mod = P.length && !S.M.erros.length ? ajustarTaylor(P, vars) : (S.M.erros.length ? { erro: S.M.erros[0] } : null);
  if (S.mod && !S.mod.erro && !S.M.pontos.length) S.mod = null;
  tabela();
  $("grafCurvas").replaceChildren(...(S.ensaios.some((e) => e.usar && e.origem === "desgaste" && noGrupo(e, S.grupo)) ? [figuraViva(figCurvas)] : []));
  listaAvisos();
  painelTaylor();
  if (!G.quieto && (G.pasta || S.ensaios.length)) alterado();
}

// ---- estudo: gravacao, abertura -----------------------------------------------------------
const nomeEstudo = () => $("estNome").value.trim() || "estudo";
const dataBR = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("pt-BR"); };
function msgE(t, tipo = "info") { const el = $("estadoEstudo"); el.textContent = t; el.className = tipo; }
const varsMarcadas = () => [...$("varsExt").querySelectorAll("input:checked")].map((i) => i.value);
function estadoAtual() {
  return novoEstudo({ ...G.meta, nome: nomeEstudo(), processo: processo(), modelo: estendida() ? "estendida" : "simples", varsExt: varsMarcadas(), criterio: criterio(), grupo: S.grupo, ensaios: S.ensaios });
}
// mudanca na tela: grava 1,2 s depois da ultima alteracao
function alterado() { G.pendente = true; clearTimeout(G.timer); G.timer = setTimeout(gravar, 1200); }
async function gravar() {
  clearTimeout(G.timer); G.timer = 0;
  const { estudo, json } = paraGravarEstudo(estadoAtual());
  G.meta = estudo;
  await A.guardarCopia(estudo); await A.lembrarUltimo(estudo.id);
  if (!G.pasta) {
    msgE(`Gravação ${estudo.gravacao} guardada só neste navegador. ${A.temPasta ? "Use “Gravar na pasta…” para gravar o arquivo." : "Este navegador não grava direto na pasta: use “Baixar estudo” para guardar o arquivo."}`, "aviso");
    return;
  }
  try {
    if ((await G.pasta.queryPermission({ mode: "readwrite" })) !== "granted") throw new Error("o navegador pede de novo a permissão da pasta: clique em “Gravar na pasta…”");
    const arq = await A.gravar(G.pasta, estudo.nome, json);
    if (S.mod && !S.mod.erro) await A.gravarArquivo(G.pasta, `${A.nomeArquivo(estudo.nome)}_vida.csv`, csvTexto());
    G.pendente = false;
    msgE(`Gravado em “${G.pasta.name}/${arq}” (gravação ${estudo.gravacao}, ${dataBR(estudo.atualizado)}; versão anterior em .bak.json).`, "ok");
  } catch (e) {
    msgE(`Falha ao gravar na pasta (${e.message}). O estudo está guardado neste navegador.`, "aviso");
  }
}
// coloca o estudo na tela
function aplicar(est, pasta) {
  G.quieto = true;
  G.meta = est; G.pasta = pasta || null; G.pendente = false; clearTimeout(G.timer); G.timer = 0;
  $("estNome").value = est.nome;
  document.querySelector(`input[name="processo"][value="${est.processo}"]`).checked = true;
  document.querySelector(`input[name="modelo"][value="${est.modelo}"]`).checked = true;
  $("varsExt").replaceChildren(); montarVars();
  if (est.modelo === "estendida") for (const i of $("varsExt").querySelectorAll("input")) i.checked = est.varsExt.includes(i.value);
  $("critQual").value = String(est.criterio.qual); $("critValor").value = virg(est.criterio.valor, 3).replace(/,?0+$/, ""); $("critMetodo").value = est.criterio.metodo;
  S.ensaios = est.ensaios.map((e) => ({ ...e, cond: { ...e.cond } }));
  S.grupo = est.grupo || ""; grupos();
  $("listaEstudos").hidden = true; $("btRecuperar").hidden = true;
  calcular(); G.quieto = false;
}
async function carregar(texto, pasta, origem) {
  let obj; try { obj = JSON.parse(texto); } catch { return msgE(`${origem}: não é um JSON válido.`, "aviso"); }
  const v = validarEstudo(obj);
  if (!v.ok) return msgE(`${origem}: ${v.erros.join(" ")}`, "aviso");
  const copia = await A.lerCopia(v.estudo.id), cmp = compararCopias(v.estudo, copia);
  if (cmp.situacao === "arquivo-antigo") {
    const vc = validarEstudo(copia);
    if (vc.ok && confirm(`O arquivo “${origem}” está na gravação ${cmp.arquivo}, mas este navegador guardou a gravação ${cmp.copia} (${dataBR(cmp.quandoCopia)}).\n\nA pasta indicada pode não ser a da última gravação (outro computador, cópia antiga ou pendrive).\n\nOK: usar a cópia do navegador, mais recente${pasta ? ", e regravá-la na pasta" : ""}.\nCancelar: usar o arquivo como está.`)) {
      aplicar(vc.estudo, pasta);
      if (pasta) return gravar();
      G.pendente = true;
      return msgE("Cópia do navegador restaurada. Baixe o estudo para atualizar o arquivo.", "aviso");
    }
  }
  aplicar(v.estudo, pasta);
  await A.lembrarUltimo(v.estudo.id);
  const quando = `gravação ${v.estudo.gravacao}, ${dataBR(v.estudo.atualizado)}`;
  if (cmp.situacao === "sem-copia") msgE(`Estudo “${v.estudo.nome}” aberto (${quando}). Este navegador não tinha cópia dele: se o estudo foi alterado em outro computador, confira se esta é a pasta com a gravação mais recente.`, "aviso");
  else msgE(`Estudo “${v.estudo.nome}” aberto (${quando}).`, "ok");
}
async function abrirDaPasta(pasta) {
  if (!(await A.permitir(pasta))) return msgE("Sem permissão para ler a pasta.", "aviso");
  const lista = await A.listar(pasta);
  if (!lista.length) return msgE(`A pasta “${pasta.name}” não tem estudo de vida (*.vida.json). Indique a pasta onde o estudo foi gravado pela última vez.`, "aviso");
  if (lista.length === 1) return carregar(lista[0].texto, pasta, lista[0].arquivo);
  G.lista = lista; G.pastaLista = pasta;
  $("selEstudo").replaceChildren(...lista.map((x, i) => { const o = document.createElement("option"); o.value = String(i); o.textContent = x.arquivo; return o; }));
  $("listaEstudos").hidden = false; msgE(`A pasta tem ${lista.length} estudos: escolha um.`);
}
const descartar = () => !G.pendente || !S.ensaios.length || confirm("O estudo aberto tem alterações que não estão em arquivo (a cópia do navegador fica guardada). Continuar mesmo assim?");
async function gravarNaPasta() {
  let pasta; try { pasta = await A.escolherPasta(); } catch { return; }
  if (!(await A.permitir(pasta))) return msgE("Sem permissão de escrita na pasta.", "aviso");
  const arq = A.arquivoDe(nomeEstudo()), ja = (await A.listar(pasta)).find((x) => x.arquivo === arq);
  if (ja) { let id; try { id = JSON.parse(ja.texto).id; } catch { /* arquivo ilegivel */ }
    if (id !== G.meta.id && !confirm(`A pasta já tem outro estudo “${arq}”. Substituir? (a versão atual fica no .bak.json)\n\nPara manter os dois, cancele e mude o nome do estudo.`)) return; }
  G.pasta = pasta; await gravar();
}
function baixarEstudo() {
  const { estudo, json } = paraGravarEstudo(estadoAtual()); G.meta = estudo;
  A.guardarCopia(estudo); A.lembrarUltimo(estudo.id);
  baixar(new Blob([json], { type: "application/json" }), A.arquivoDe(estudo.nome));
  if (!G.pasta) G.pendente = false;
  msgE(`Estudo baixado (gravação ${estudo.gravacao}). Para continuar depois, use “Abrir estudo” com este arquivo.`, "ok");
}
async function iniciarEstudo() {
  $("btGravarPasta").hidden = !A.temPasta;
  $("btAbrirEst").addEventListener("click", async () => {
    if (!descartar()) return;
    if (!A.temPasta) return $("arqEstudo").click();
    let pasta; try { pasta = await A.escolherPasta(); } catch { return; }
    await abrirDaPasta(pasta);
  });
  $("arqEstudo").addEventListener("change", async (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) await carregar(await f.text(), null, f.name); });
  $("btAbrirSel").addEventListener("click", () => { const x = G.lista[Number($("selEstudo").value)]; if (x) carregar(x.texto, G.pastaLista, x.arquivo); });
  $("btGravarPasta").addEventListener("click", gravarNaPasta);
  $("btBaixarEst").addEventListener("click", baixarEstudo);
  $("btNovoEst").addEventListener("click", () => { if (!descartar()) return; aplicar(novoEstudo(), null); msgE("Novo estudo, ainda sem arquivo."); });
  $("estNome").addEventListener("change", () => { if (!G.quieto) alterado(); });
  window.addEventListener("beforeunload", (ev) => { if (G.timer || (G.pendente && !G.pasta && S.ensaios.length)) { ev.preventDefault(); ev.returnValue = ""; } });
  const lembrada = await A.pastaLembrada();
  if (lembrada) { const b = $("btRetomarEst"); b.hidden = false; b.textContent = `Retomar da pasta “${lembrada.name}”`; b.addEventListener("click", () => descartar() && abrirDaPasta(lembrada)); }
  const id = await A.ultimo(), copia = id ? await A.lerCopia(id) : null, vc = copia ? validarEstudo(copia) : null;
  if (vc?.ok && vc.estudo.ensaios.length) {
    const b = $("btRecuperar"); b.hidden = false; b.textContent = `Recuperar “${vc.estudo.nome}” (gravação ${vc.estudo.gravacao}, ${dataBR(vc.estudo.atualizado)})`;
    b.addEventListener("click", () => { if (!descartar()) return; aplicar(vc.estudo, null); b.hidden = true; msgE(`Estudo recuperado da cópia deste navegador (gravação ${vc.estudo.gravacao}). Grave na pasta ou baixe para ter o arquivo.`, "aviso"); G.pendente = true; });
  }
}

function iniciar() {
  $("versao").textContent = `Versão ${VERSAO}.`;
  document.querySelectorAll('input[name="processo"], input[name="modelo"]').forEach((r) => r.addEventListener("change", () => { montarVars(); calcular(); }));
  for (const id of ["critQual", "critValor", "critMetodo"]) $(id).addEventListener(id === "critValor" ? "input" : "change", calcular);
  $("arqEnsaios").addEventListener("change", (e) => { const f = [...e.target.files]; e.target.value = ""; if (f.length) adicionarArquivos(f); });
  $("btManual").addEventListener("click", () => { S.ensaios.push(ensaioManual(`ensaio ${S.ensaios.length + 1}`, NaN, S.M?.base || "tempo")); calcular(); msg("Vida medida adicionada: preencha as condições e a vida na tabela."); });
  $("btExemplo").addEventListener("click", () => {
    const Z = exemploEstudo(); S.ensaios = Z.ensaios; S.grupo = ""; grupos();
    document.querySelector(`input[name="processo"][value="${Z.processo}"]`).checked = true; document.querySelector('input[name="modelo"][value="simples"]').checked = true;
    $("critQual").value = String(Z.criterio.qual); $("critValor").value = virg(Z.criterio.valor, 1); $("critMetodo").value = Z.criterio.metodo;
    montarVars(); calcular(); msg("Exemplo: 5 ensaios de torneamento gerados por vc · T^0,25 = 400 (T em min), critério VBB = 0,3 mm.");
  });
  $("btLimpar").addEventListener("click", () => { if (S.ensaios.length && !confirm("Remover todos os ensaios do estudo?")) return; S.ensaios = []; S.grupo = ""; grupos(); calcular(); msg(""); });
  $("selExReal").addEventListener("change", async (e) => {
    const o = e.target.selectedOptions[0], arq = o.value; e.target.value = ""; if (!arq) return;
    msg(`Baixando “${arq}”…`);
    try {
      const r = await fetch(`exemplos/${arq}`); if (!r.ok) throw new Error(`HTTP ${r.status}`);
      $("critQual").value = "0"; $("critValor").value = virg(Number(o.dataset.crit), 1); $("critMetodo").value = "interp"; calcular();
      await lerPlanilha(new File([await r.blob()], arq));
      if (!$("painelImport").hidden) $("tituloImport").textContent += ` · critério do trabalho: VB = ${virg(Number(o.dataset.crit), 1)} mm (cartão 1)`;
    } catch (err) { msg(`Não foi possível baixar o exemplo (${err.message}).`, "aviso"); }
  });
  $("arqPlanilha").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) lerPlanilha(f); });
  $("btImportar").addEventListener("click", importar);
  $("btCancelarImport").addEventListener("click", () => { S.imp = null; $("painelImport").hidden = true; });
  $("selGrupo").addEventListener("change", () => { S.grupo = $("selGrupo").value; calcular(); });
  $("vidaAlvo").addEventListener("input", vcAlvo);
  $("btCSV").addEventListener("click", csv); $("btPNG").addEventListener("click", pngs);
  montarVars(); calcular();
  G.quieto = false;
  iniciarEstudo();
}
iniciar();
