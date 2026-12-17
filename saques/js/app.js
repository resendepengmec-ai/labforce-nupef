// app.js - interface do modulo SAQUES: parametros, dados (exemplos, arquivo ou aquisicao pela
// USB com a autorizacao do usuario), faixa util e resultados por fonte. Mesmo padrao dos outros
// modulos (Web Worker, selecao de faixa, figuras vivas, resultados em .zip).
import { VERSAO, RELEASE, NOTAS, PADRAO, GRANDEZAS, cabResultados, prepararEnsaio, analisarFaixa, ascii } from "./analise.js";
import { FS, lerCNF, CAL_PADRAO, gravarAQI, tensaoBateria } from "./nucleo.js";
import { temCaptura, ehSaques, abrirEntrada, liberar, criarCaptura } from "./aquisicao.js";
import { figuraInstantaneos, figuraForma, figuraUxI, figuraHistogramas, figuraMedias, desenharAoVivo, COR_FONTE } from "./figuras.js";
import { figuraFaixas, paraPNG, figurasVivas } from "../../comum/js/graficos.js";
import { NOMES as NOMES_MODO, LIMITES as LIMITES_TRANSF, nomeModo } from "./transferencia.js";
import { criarDestino, nomeRodada, baixar } from "../../comum/js/saida.js";
import { criarSelecao } from "../../comum/js/selecao.js";
import { criarTarefa } from "../../comum/js/tarefa.js";
import { $, virg, numero, esperar, marcarEtapa, recolher, expandir, mostrar, progresso, tabelaHTML } from "../../comum/js/ui.js";

const CHAVE = "saques-config-v1", CHAVE_CNF = "saques-cnf-v1";
// Ensaios de exemplo (pasta exemplos/), gravados com o SAP V4
const EXEMPLOS = [
  ["CCI309.aqi", "Curto-circuito", "Fonte 1, 18 s. Transferência por curto-circuito, T ≈ 18 ms."],
  ["CCC_raiz.aqi", "Curto-circuito, passe de raiz", "Fonte 2, 13 s. T ≈ 10 ms."],
  ["SST.aqi", "Ensaio SST", "Fonte 1, 19 s. Curto-circuito, T ≈ 9 ms."],
  ["cc1.aqi", "Curto-circuito cc1", "Fonte 1, 4 s (as médias deste ensaio estão em cc1.aqm)."],
  ["cc1.aqm", "Médias cc1 (.aqm)", "Médias de 1 s, formato antigo de 19 vetores."],
  ["PulsadoER70.aqi", "Pulsado, arame ER70S", "Fonte 1, 10 s. Corrente pulsada."],
  ["t4.aqi", "Ensaio t4", "Fonte 1, 21 s, com velocidade do arame e vazão de gás medidas."],
  ["Duplo_Arame.aqi", "Duplo arame", "Fontes 1 e 2, 9 s."],
  ["plasma_mig3ok.aqi", "Plasma-MIG", "Fontes 1 e 2, 19 s."],
  ["MIG_AC_AL.aqi", "MIG em corrente alternada, alumínio", "Fonte 1, 22 s."],
  ["MIG_AC_INCONEL.aqi", "MIG em corrente alternada, Inconel", "Fonte 1, 16 s."],
];

let cfg = null, ensaio = null, rodada = null, aquisicao = null;
let cal = { v: { ...CAL_PADRAO }, nome: "padrões internos", texto: "" };
let fluxo = null, cap = null, relogio = 0;

const tarefa = criarTarefa("saques", {
  preparar: async (a, log) => prepararEnsaio(new Uint8Array(await a.arquivo.arrayBuffer()), a.nome, a.p, log),
  analisar: (a, log) => analisarFaixa(ensaio.E, a.c1, a.c2, a.rotulo, a.p, a.op, log),
});
async function chamar(tipo, args, log) {
  try { const { r, log: l } = await tarefa(tipo, args); log.push(...l); return r; }
  catch (e) { log.push(...(e.log || [])); throw e; }
}

function lerSalvo(k = CHAVE) { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } }
function salvar(c, k = CHAVE) { try { localStorage.setItem(k, JSON.stringify(c)); } catch { /* sem armazenamento */ } }
const txt = (v) => (v === null || v === undefined || Number.isNaN(v) ? "" : String(v).replace(".", ","));
const radio = (nome) => document.querySelector(`input[name="${nome}"]:checked`).value;
function marcar(id, msg) {
  const inp = $(id), e = $("e-" + id);
  if (msg) inp.setAttribute("aria-invalid", "true"); else inp.removeAttribute("aria-invalid");
  if (e) e.textContent = msg || "";
  return msg ? [msg] : [];
}
function aviso(el, texto, cls = "aviso") { const p = document.createElement("p"); p.className = cls; p.textContent = texto; el.appendChild(p); }

// ------------------------------------------------------------ etapa 1 -----
function montarParam() {
  const s = { ...PADRAO, ...lerSalvo() };
  $("dArame").value = txt(s.dArame); $("densidade").value = txt(s.densidade); $("vSold").value = txt(s.vSold);
  $("iArco").value = txt(s.iArco); $("dt").value = String(s.dt === 0.1 ? 0.1 : 1);
  const manual = s.uLim !== null || s.iLim !== null;
  document.querySelector(`input[name="limiar"][value="${manual ? "manual" : "auto"}"]`).checked = true;
  $("uLim").value = txt(s.uLim); $("iLim").value = txt(s.iLim);
  $("opGraf").checked = s.graficos !== false; $("opTxt").checked = !!s.txt;
  $("proc1").value = s.proc1 === "outro" ? "outro" : "mig"; $("proc2").value = s.proc2 === "outro" ? "outro" : "mig"; $("xDp").value = txt(s.xDp);
  const sinc = () => { $("blocoLimiar").hidden = radio("limiar") !== "manual"; };
  document.querySelectorAll('input[name="limiar"]').forEach((r) => r.addEventListener("change", sinc)); sinc();
}
function validarParam() {
  const erros = [], vz = (id) => $(id).value.trim() === "", n = (id) => numero($(id).value);
  const dArame = n("dArame"), densidade = n("densidade"), iArco = n("iArco"), vSold = vz("vSold") ? null : n("vSold");
  erros.push(...marcar("dArame", dArame > 0 && dArame < 10 ? "" : "Digite o diâmetro em mm (ex.: 1,2)."));
  erros.push(...marcar("densidade", densidade > 0 ? "" : "Digite a massa linear em g/m (ex.: 8,88)."));
  erros.push(...marcar("iArco", iArco >= 0 ? "" : "Digite uma corrente de 0 A ou mais (usual: 20)."));
  erros.push(...marcar("vSold", vSold === null || vSold > 0 ? "" : "Digite a velocidade em cm/min ou deixe vazio."));
  let uLim = null, iLim = null;
  if (radio("limiar") === "manual") {
    uLim = vz("uLim") ? null : n("uLim"); iLim = vz("iLim") ? null : n("iLim");
    erros.push(...marcar("uLim", uLim === null || uLim > 0 ? "" : "Digite a tensão em V ou deixe vazio (automático)."));
    erros.push(...marcar("iLim", iLim === null || iLim > 0 ? "" : "Digite a corrente em A ou deixe vazio (automático)."));
  } else { marcar("uLim", ""); marcar("iLim", ""); }
  const xDp = vz("xDp") ? null : n("xDp");
  erros.push(...marcar("xDp", xDp === null || (xDp > 0 && xDp < 1000) ? "" : "Digite X em % (ex.: 10) ou deixe vazio (não calibrado)."));
  $("erroParam").textContent = erros.length ? `Corrija ${erros.length} campo(s) marcado(s) em vermelho.` : "";
  if (erros.length) { document.querySelector("#secParam [aria-invalid]")?.focus(); return null; }
  const p = { dArame, densidade, iArco, vSold, dt: Number($("dt").value), uLim, iLim, proc1: $("proc1").value, proc2: $("proc2").value, xDp };
  const op = { graficos: $("opGraf").checked, txt: $("opTxt").checked };
  salvar({ ...p, ...op });
  return { p, op };
}
function resumoParam(c) {
  const p = c.p, partes = [`arame ${txt(p.dArame)} mm, ${txt(p.densidade)} g/m`, `arco ≥ ${txt(p.iArco)} A`, `médias de ${txt(p.dt)} s`];
  if (p.vSold) partes.push(`${txt(p.vSold)} cm/min`);
  partes.push(p.uLim !== null || p.iLim !== null ? "limiares informados" : "limiares automáticos");
  partes.push(p.xDp ? `X = ${txt(p.xDp)} %` : "X não calibrado");
  for (const f of [1, 2]) if (p["proc" + f] === "outro") partes.push(`fonte ${f} sem classificação de transferência`);
  return partes.join("; ");
}

// ------------------------------------------------------------ etapa 2 -----
function montarAbas() {
  const abas = [["tabEx", "pnEx"], ["tabArq", "pnArq"], ["tabUsb", "pnUsb"]];
  const ativar = (j, foco) => abas.forEach(([t, p], k) => {
    $(t).setAttribute("aria-selected", String(k === j)); $(t).tabIndex = k === j ? 0 : -1; $(p).hidden = k !== j;
    if (k === j && foco) $(t).focus();
  });
  abas.forEach(([t], j) => {
    $(t).addEventListener("click", () => ativar(j));
    $(t).addEventListener("keydown", (e) => {
      const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (d) { e.preventDefault(); ativar((j + d + abas.length) % abas.length, true); }
    });
  });
  ativar(0);
  for (const [arq, titulo, desc] of EXEMPLOS) {
    const li = document.createElement("li"), b = document.createElement("button");
    b.type = "button";
    const s = document.createElement("strong"); s.textContent = titulo;
    const d = document.createElement("span"); d.textContent = desc;
    const c = document.createElement("code"); c.textContent = arq;
    b.append(s, d, c);
    b.addEventListener("click", () => abrirExemplo(arq));
    li.appendChild(b); $("listaEx").appendChild(li);
  }
  const inp = $("arquivo"), zona = $("soltar");
  inp.addEventListener("change", () => { if (inp.files[0]) carregar(inp.files[0], "arquivo"); });
  zona.addEventListener("dragover", (e) => { e.preventDefault(); zona.classList.add("sobre"); });
  zona.addEventListener("dragleave", () => zona.classList.remove("sobre"));
  zona.addEventListener("drop", (e) => { e.preventDefault(); zona.classList.remove("sobre"); if (e.dataTransfer.files[0]) carregar(e.dataTransfer.files[0], "arquivo"); });
}

async function abrirExemplo(arq) {
  $("erroDados").textContent = "";
  progresso($("progDados"), `Baixando o exemplo ${arq}…`);
  try {
    const r = await fetch(new URL(`../exemplos/${arq}`, import.meta.url));
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    await carregar(new File([await r.arrayBuffer()], arq), "exemplo");
  } catch (e) { progresso($("progDados")); $("erroDados").textContent = `Não foi possível abrir o exemplo ${arq}: ${e.message}`; }
}

// Le o ensaio (Worker) e passa para a faixa util
async function carregar(arquivo, origem, extra = null) {
  if (!cfg) { $("erroDados").textContent = "Confirme os parâmetros da etapa 1."; return; }
  $("erroDados").textContent = "";
  progresso($("progDados"), `Lendo ${arquivo.name}…`); await esperar();
  const log = [];
  try {
    const E = await chamar("preparar", { arquivo, nome: arquivo.name, p: { ...cfg.p, cnf: cal.texto } }, log);
    ensaio = { E, nome: arquivo.name.replace(/\.[^.]*$/, ""), arquivo: arquivo.name, origem, log };
    aquisicao = origem === "usb" ? extra : null;
  } catch (e) {
    progresso($("progDados")); $("erroDados").textContent = `${arquivo.name}: ${e.message}`; return;
  }
  progresso($("progDados"));
  recolher($("secDados"), `${ensaio.arquivo} (${{ exemplo: "exemplo", arquivo: "arquivo", usb: "aquisição USB" }[origem]})`, () => { marcarEtapa(2); $("secFaixa").hidden = true; $("secResultados").hidden = true; });
  prepararFaixa();
}

// ------------------------------------------------------------ etapa 3 -----
const sel = criarSelecao({
  canvas: $("cvSel"), leitura: $("leitura"), instrucao: $("instrucao"), tabela: $("tabFaixas"),
  btDesfazer: $("btDesfazer"), btReiniciar: $("btReiniciar"), aoMudar: (pronto) => { $("btAnalisar").disabled = !pronto || ocupado; },
});
let ocupado = false;

function prepararFaixa() {
  const E = ensaio.E;
  if (sel.estado) sel.encerrar();
  marcarEtapa(3); $("secResultados").hidden = true; mostrar($("secFaixa"));
  const dur = E.t[E.N - 1] - E.t[0];
  $("infoEnsaio").textContent = E.tipo === "aqm"
    ? `${ensaio.arquivo}: médias, ${E.N} amostras de ${virg(E.dt, 1)} s (${virg(dur, 1)} s).`
    : `${ensaio.arquivo}: ${E.N.toLocaleString("pt-BR")} quadros a ${FS} Hz (${virg(dur, 2)} s). Fontes em uso: ${E.fontes.filter((f) => f.ativa).map((f) => f.f).join(" e ") || "nenhuma detectada"}.`;
  $("avisosEnsaio").replaceChildren();
  for (const l of ensaio.log) if (/AVISO|confianca 0[.,][0-2]/i.test(l)) aviso($("avisosEnsaio"), l);
  const caixa = $("selFontes"); caixa.replaceChildren();
  const ativas = E.fontes.filter((f) => f.ativa).map((f) => f.f), marcadas = ativas.length ? ativas : [1];
  for (const F of E.fontes) {
    const l = document.createElement("label"); l.className = "chk";
    const i = document.createElement("input"); i.type = "checkbox"; i.value = F.f; i.checked = marcadas.includes(F.f);
    l.append(i, ` Fonte ${F.f} (|U| médio ${virg(F.um, 1)} V, |I| médio ${virg(F.im, 1)} A)${F.ativa ? "" : ": sem arco detectado"}`);
    caixa.appendChild(l);
  }
  const series = marcadas.map((f) => ({ y: E.tipo === "aqm" ? E.medias[f].Im : E.sig["I" + f], cor: COR_FONTE[f], rotulo: `I${f}` }));
  sel.iniciar({ t: E.t, fs: E.tipo === "aqm" ? 1 / E.dt : FS, nome: ensaio.nome, n: 1, zoom: false, zoomPorFaixa: false, durMin: 0,
    rotY: E.tipo === "aqm" ? "corrente média [A]" : "corrente [A]", unidade: "A", botao: "Analisar", series });
  sel.sugerir(0, E.t[E.sugestao[0]], E.t[E.sugestao[1]]);
  $("cvSel").focus({ preventScroll: true });
}

async function analisar() {
  if (ocupado || !ensaio) return;
  const f = sel.estado?.faixas.find((x) => !x.curta);
  const fontes = [...$("selFontes").querySelectorAll("input:checked")].map((i) => Number(i.value));
  if (!f) { $("instrucao").textContent = "Marque a faixa útil (início e fim) antes de analisar."; return; }
  if (!fontes.length) { $("instrucao").textContent = "Marque pelo menos uma fonte."; return; }
  ocupado = true; $("btAnalisar").disabled = true;
  progresso($("progFaixa"), "Analisando…"); await esperar();
  const nome = nomeRodada(), D = await criarDestino(null, nome), E = ensaio.E, log = [];
  log.push(`SAQUES - Sistema de Aquisicao de Energia de Soldagem (LabForce NUPEF) ${VERSAO} | ${new Date().toLocaleString("pt-BR")}`,
    ascii(`Parametros: ${resumoParam(cfg)}`), ...ensaio.log.map(ascii));
  if (aquisicao) log.push(...aquisicao.log.map(ascii));
  try {
    const p = { ...cfg.p, fontes };
    const r = await chamar("analisar", { c1: f.c1, c2: f.c2, rotulo: ensaio.nome, p, op: cfg.op }, log);
    rodada = { r, D, nome, log, f };
    await D.gravar("resultados.csv", [cabResultados(), ...r.linhas]);
    for (const [arq, linhas] of Object.entries(r.arquivos)) await D.gravar(arq, linhas);
    if (aquisicao) { await D.gravar(aquisicao.nome, aquisicao.bytes); }
    if (cfg.op.graficos) {
      const series = fontes.map((x) => ({ y: E.tipo === "aqm" ? E.medias[x].Im : E.sig["I" + x], cor: COR_FONTE[x], rotulo: `I${x} [A]` }));
      await D.gravar("faixa.png", await paraPNG(figuraFaixas(E.t, series, [{ ...f, num: 1 }], `${ensaio.nome} - faixa util`, "corrente [A]")));
    }
    await mostrarResultados(r);
    await D.gravar("relatorio.txt", log);
  } catch (e) {
    log.push(`ERRO: ${ascii(e.message)}`);
    aviso($("resFontes"), `Erro na análise: ${e.message}`);
    console.error(e);
  }
  $("log").textContent = log.join("\n");
  progresso($("progFaixa")); ocupado = false; $("btAnalisar").disabled = !sel.estado?.pronto;
}

// ------------------------------------------------------------ etapa 4 -----
const DESTAQUE = ["Um", "Im", "P", "E", "tsa", "Va", "Hl"];
async function mostrarResultados(r) {
  const R = rodada, D = R.D, E = ensaio.E, base = $("resFontes"), t0 = r.t0;
  base.replaceChildren();
  $("destinoInfo").textContent = `${ensaio.arquivo}: faixa de ${virg(r.t0, 3)} s a ${virg(r.t1, 3)} s (${r.n.toLocaleString("pt-BR")} ${E.tipo === "aqm" ? "médias" : "quadros"}). Os arquivos vão para ${R.nome}.zip.`;
  for (const F of r.fontes) {
    const d = document.createElement("div"); d.className = "faixa";
    const h = document.createElement("h3"); h.textContent = `Fonte ${F.f}`; h.style.color = COR_FONTE[F.f]; d.appendChild(h);
    const box = document.createElement("div"); box.className = "destaque";
    for (const [k, rot, un, dec] of GRANDEZAS) {
      if (!DESTAQUE.includes(k) || !Number.isFinite(F.res[k])) continue;
      const c = document.createElement("div"), s = document.createElement("span"), b = document.createElement("strong");
      s.textContent = `${rot} [${un}]`; b.textContent = virg(F.res[k], dec); c.append(s, b); box.appendChild(c);
    }
    d.appendChild(box);
    d.appendChild(blocoTransferencia(F));
    const duas = document.createElement("div"); duas.className = "duas";
    const t1 = document.createElement("table"); t1.className = "tabela";
    tabelaHTML(t1, ["Grandeza", "Valor", "Unidade"], GRANDEZAS.filter(([k]) => Number.isFinite(F.res[k])).map(([k, rot, un, dec]) => [rot, virg(F.res[k], dec), un]));
    duas.appendChild(envolver(t1));
    if (F.hist) {
      const t2 = document.createElement("table"); t2.className = "tabela";
      tabelaHTML(t2, ["Transferência", "n", "Média", "DP", "CV [%]"], Object.entries(F.hist).map(([, v]) => [`${v.nome} [${v.un}]`, v.n, virg(v.media, 2), virg(v.dp, 2), virg(v.cv, 1)]));
      const w = envolver(t2), nota = document.createElement("p"); nota.className = "nota";
      nota.textContent = `Limiares: U = ${virg(F.res.uLim, 2)} V (curto × arco), ${virg(F.res.uAlto, 2)} V (picos); I = ${virg(F.res.iLim, 1)} A.`;
      w.appendChild(nota);
      if (F.transf && ["pulsado", "ca", "sem_curto"].includes(F.transf.predominante)) {
        aviso(w, `Atenção: em ${nomeModo(F.transf.predominante).toLowerCase()}, T, Tc e Ta não representam transferências de metal (o limiar de tensão cruza a forma de onda da fonte).`);
      }
      duas.appendChild(w);
    }
    d.appendChild(duas);
    if (F.cord.length) {
      const t3 = document.createElement("table"); t3.className = "tabela";
      tabelaHTML(t3, ["Cordão", "Início [s]", "Amostras", "Um [V]", "Im [A]", "P [kW]", "tsa [s]", "Arame [m]", "E [kJ]"],
        F.cord.map((c) => [c.n, virg(c.t0, 1), c.amostras, virg(c.Um, 2), virg(c.Im, 1), virg(c.P, 3), virg(c.tsa, 2), virg(c.Qm, 3), virg(c.E_kJ, 2)]));
      const h4 = document.createElement("h4"); h4.textContent = "Cordões (médias)"; d.append(h4, envolver(t3));
    }
    const nm = (s) => (cfg.op.graficos ? `fonte${F.f}_${s}.png` : null), tit = `${ensaio.nome} - fonte ${F.f}`;
    const lista = [[nm("medias"), () => figuraMedias(F, `${tit}: médias`)]];
    if (F.inst) lista.unshift([nm("sinais"), () => figuraInstantaneos(F, t0, `${tit}: sinais da faixa`)],
      [nm("forma_de_onda"), () => figuraForma(F, t0, `${tit}: forma de onda (0,2 s no meio da faixa)`)],
      [nm("histogramas"), () => figuraHistogramas(F, `${tit}: transferência metálica`)],
      [nm("UxI"), () => figuraUxI(F, `${tit}: U × I (0,4 s)`)]);
    const figs = await figurasVivas(lista, D);
    const fg = document.createElement("div"); fg.className = "figuras";
    figs.forEach((cv, j) => { cv.setAttribute("role", "img"); cv.setAttribute("aria-label", `${tit}: figura ${j + 1}`); fg.appendChild(cv); });
    d.appendChild(fg); base.appendChild(d);
  }
  $("btAqi").hidden = $("btRaw").hidden = !aquisicao;
  marcarEtapa(4); mostrar($("secResultados"));
}
// modo de transferência de uma fonte: rótulo, motivo, linha do tempo, tabela por janela e limites
function blocoTransferencia(F) {
  const sec = document.createElement("section"); sec.className = "transf";
  const h = document.createElement("h4"); h.textContent = "Modo de transferência (caracterização automática)"; sec.appendChild(h);
  const T = F.transf;
  if (!T) {
    aviso(sec, T === undefined ? "Arquivo de médias (.aqm): sem sinais instantâneos, não há classificação." : "Fonte marcada como outro processo: não classificada (o classificador só vale para MIG/MAG).", "nota");
    return sec;
  }
  const rot = document.createElement("p"); rot.className = "transf-rotulo";
  const pct = T.percentual[T.predominante];
  rot.textContent = T.janelas.length ? `${nomeModo(T.predominante)}${pct !== undefined ? ` — ${virg(pct, 0)}% das ${T.com_arco} janelas com arco` : ""}` : "Faixa menor que uma janela de 1 s: não classificada";
  sec.appendChild(rot);
  if (!T.janelas.length) return sec;
  const ex = T.janelas.find((j) => j.modo === T.predominante) || T.janelas[0];
  const mot = document.createElement("p"); mot.textContent = `Exemplo (janela de ${virg(ex.t0, 1)} s): ${ex.motivo}`; sec.appendChild(mot);
  // linha do tempo: janelas iguais seguidas viram um trecho
  const lt = document.createElement("ul"); lt.className = "transf-linha"; lt.setAttribute("aria-label", "Linha do tempo dos modos");
  let ini = 0;
  T.janelas.forEach((j, k) => {
    const prox = T.janelas[k + 1];
    if (prox && prox.modo === j.modo) return;
    const li = document.createElement("li"), n = k - ini + 1;
    li.textContent = `${virg(T.janelas[ini].t0, 1)}–${virg(j.t1, 1)} s: ${NOMES_MODO[j.modo]} (${n} ${n === 1 ? "janela" : "janelas"})`;
    lt.appendChild(li); ini = k + 1;
  });
  sec.appendChild(lt);
  const det = document.createElement("details"), sm = document.createElement("summary");
  sm.textContent = `Medidas por janela (${T.janelas.length})`; det.appendChild(sm);
  const t = document.createElement("table"); t.className = "tabela";
  const pc = (x) => (Number.isFinite(x) ? `${virg(100 * x, 0)}%` : "—"), v = (x, d = 1) => (Number.isFinite(x) ? virg(x, d) : "—");
  tabelaHTML(t, ["Início [s]", "Modo", "Fcc [%]", "Curtos/s", "DP I [%]", "P95/P10", "Pulsos/s", "Var. período [%]", "Ligados a curto", "IVcc"],
    T.janelas.map((j) => { const m = j.medidas; return [virg(j.t0, 1), NOMES_MODO[j.modo], v(m.fcc), v(m.f_curto), v(m.dp_i), v(m.razao_i, 2), v(m.f_pulso), v(m.reg_pulso), pc(m.assoc), v(m.ivcc, 2)]; }));
  det.appendChild(envolver(t)); sec.appendChild(det);
  if (T.predominante !== "curto_circuito") aviso(sec, "Volume e diâmetro da gota (Vm, Dm): não aplicável — só valem em curto-circuito.", "nota");
  const lim = document.createElement("ul"); lim.className = "nota transf-lim";
  for (const l of LIMITES_TRANSF) { const li = document.createElement("li"); li.textContent = l; lim.appendChild(li); }
  sec.appendChild(lim);
  return sec;
}
function envolver(t) { const w = document.createElement("div"); w.className = "tabela-rolar"; w.appendChild(t); return w; }

// ------------------------------------------------------- aquisicao USB -----
async function montarCalibracao() {
  const s = lerSalvo(CHAVE_CNF);
  if (s.texto) usarCNF(s.texto, s.nome, false);
  else await calPadrao(false);
  $("arqCnf").addEventListener("change", async () => {
    const f = $("arqCnf").files[0]; if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    usarCNF(new TextDecoder("windows-1252").decode(bytes), f.name, true);
    $("arqCnf").value = "";
  });
  $("btCalPadrao").addEventListener("click", () => calPadrao(true));
}
async function calPadrao(lembrar) {
  try {
    const r = await fetch(new URL("../calibracao/SAPV4.CNF", import.meta.url));
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    usarCNF(new TextDecoder("windows-1252").decode(await r.arrayBuffer()), "SAPV4.CNF do NUPEF", false);
    if (lembrar) try { localStorage.removeItem(CHAVE_CNF); } catch { /* sem armazenamento */ }
  } catch (e) { $("calAtual").textContent = `Calibração do NUPEF indisponível (${e.message}): usando os padrões internos.`; }
}
function usarCNF(texto, nome, lembrar) {
  const r = lerCNF(texto);
  if (!r.lidas) { $("calAtual").textContent = `${nome}: nenhuma chave de calibração reconhecida. A calibração anterior continua.`; return; }
  cal = { v: r.v, nome, texto };
  $("calAtual").textContent = `Calibração: ${nome} (${r.lidas} valores; arco ≥ ${virg(r.v.IarcoMin, 0)} A; bateria mínima ${virg(r.v.UbatMin, 1)} V).`;
  if (lembrar) salvar({ texto, nome }, CHAVE_CNF);
}

async function autorizar(deviceId) {
  $("erroDados").textContent = "";
  if (!temCaptura) { $("semUsb").hidden = false; return; }
  $("estadoUsb").textContent = "Aguardando a sua autorização no aviso do navegador…";
  try {
    liberar(fluxo); fluxo = null;
    const r = await abrirEntrada(deviceId);
    fluxo = r.fluxo;
    const atual = fluxo.getAudioTracks()[0], aj = atual.getSettings(), s = $("disp");
    s.replaceChildren();
    r.entradas.forEach((d, k) => s.add(new Option(`${ehSaques(d.label) ? "★ " : ""}${d.label || `Entrada ${k + 1}`}`, d.deviceId)));
    s.value = aj.deviceId || ""; $("blocoDisp").hidden = false; $("btLiberar").hidden = false; $("blocoCaptura").hidden = false;
    const ok = ehSaques(atual.label);
    $("estadoUsb").textContent = `Acesso autorizado: ${atual.label || "entrada de áudio"}${aj.sampleRate ? `, ${aj.sampleRate} Hz` : ""}.`
      + (ok ? "" : " Esta entrada não parece ser o SAQUES (nome esperado: “IMC ENG. SAPV4.”). Escolha o dispositivo marcado com ★ ou confira a conexão USB.");
    $("estadoUsb").className = ok ? "ok" : "aviso";
  } catch (e) {
    const msg = e.name === "NotAllowedError" ? "Acesso negado. Para autorizar, clique no cadeado da barra de endereço, permita o microfone para este site e tente de novo."
      : e.name === "NotFoundError" ? "Nenhuma entrada USB de áudio encontrada. Conecte o SAQUES e tente de novo."
        : e.name === "NotReadableError" ? "O dispositivo está em uso por outro programa (por exemplo, o SAQUES de mesa). Feche o outro programa e tente de novo."
          : `Não foi possível abrir a entrada: ${e.message}`;
    $("estadoUsb").textContent = msg; $("estadoUsb").className = "aviso";
  }
}

async function iniciarCaptura() {
  if (!fluxo || cap?.estado.rodando) return;
  $("erroDados").textContent = "";
  try { cap = await criarCaptura(fluxo, cal.v, { maxSeg: Number($("durMax").value), aoFim: finalizarCaptura }); }
  catch (e) { $("erroDados").textContent = `Não foi possível iniciar a aquisição: ${e.message}`; return; }
  const E = cap.estado;
  if (E.taxaEntrada && E.taxaContexto !== E.taxaEntrada) aviso($("pnUsb"), `O navegador reamostra a entrada (${E.taxaEntrada} Hz para ${E.taxaContexto} Hz): os quadros ficam corrompidos. Use o Chrome ou o Edge atualizado.`);
  await cap.iniciar();
  $("btIniciarCap").disabled = true; $("btPararCap").disabled = false; $("disp").disabled = true;
  relogio = setInterval(atualizarVivo, 250);
}
function atualizarVivo() {
  if (!cap) return;
  const E = cap.estado, d = cap.aoVivo(1000), taxa = cap.taxa(), seg = E.total / 8 / FS;
  const linhas = [["Tempo", `${virg((performance.now() - E.t0) / 1000, 1)} s`], ["Quadros recebidos", `${virg(seg, 1)} s de sinal`],
    ["Taxa medida", `${Math.round(taxa)} quadros/s`, Math.abs(taxa / FS - 1) < 0.05 ? "bom" : "ruim"]];
  if (d) {
    const um = (k) => { const a = d.sig[k]; let s = 0; for (const v of a) s += v; return a.length ? s / a.length : NaN; };
    const ub = tensaoBateria(d.bat, cal.v);
    linhas.push(["Alinhamento", `fase ${E.fase}, confiança ${virg(E.conf, 2)}`, E.conf >= 0.5 ? "bom" : "ruim"],
      ["Integridade dos quadros", `${virg(100 * d.integridade, 1)} %`, d.integridade > 0.99 ? "bom" : "ruim"],
      ["Bateria", `${virg(ub, 2)} V`, ub >= cal.v.UbatMin ? "bom" : "ruim"],
      ["U1 / I1", `${virg(um("U1"), 1)} V / ${virg(um("I1"), 0)} A`], ["U2 / I2", `${virg(um("U2"), 1)} V / ${virg(um("I2"), 0)} A`],
      ["Va1 / Vz1", `${virg(um("Va1"), 1)} m/min / ${virg(um("Vz1"), 1)} l/min`], ["Realinhamentos", String(E.realinhamentos)]);
    const fontes = [1, 2].filter((f) => Math.abs(um("I" + f)) >= 5 || Math.abs(um("U" + f)) >= 2);
    desenharAoVivo($("cvVivo"), d.sig, fontes.length ? fontes : [1]);
  } else linhas.push(["Alinhamento", "procurando o início dos quadros…", "ruim"]);
  $("painelVivo").replaceChildren(...linhas.flatMap(([a, b, cls]) => { const dt = document.createElement("dt"), dd = document.createElement("dd"); dt.textContent = a; dd.textContent = b; if (cls) dd.className = cls; return [dt, dd]; }));
}
async function finalizarCaptura(motivo) {
  clearInterval(relogio);
  $("btIniciarCap").disabled = false; $("btPararCap").disabled = true; $("disp").disabled = false;
  const E = cap.estado, res = cap.resultado(), taxa = cap.taxa();
  if (res.n < FS / 10) { $("erroDados").textContent = `Aquisição curta demais (${res.n} quadros). Motivo: ${motivo || "finalizada"}.`; return; }
  const agora = new Date(), z = (n) => String(n).padStart(2, "0");
  const nome = `saques_${agora.getFullYear()}${z(agora.getMonth() + 1)}${z(agora.getDate())}_${z(agora.getHours())}${z(agora.getMinutes())}${z(agora.getSeconds())}`;
  const ub = tensaoBateria(res.bat, cal.v), p = cfg.p;
  const obs = `Aquisicao SAQUES (LabForce NUPEF) ${agora.toLocaleString("pt-BR")}; ${Math.round(taxa)} quadros/s; bateria ${ub.toFixed(2)} V; calibracao ${ascii(cal.nome)}`;
  const info = { obs: [obs, ""], fonte1: { cabecalho: "Fonte 1", "Diâmetro do arame (mm)": txt(p.dArame), "Densidade do arame (g/m)": txt(p.densidade) }, fonte2: { cabecalho: "Fonte 2" } };
  const bytes = gravarAQI(res.sig, info);
  const log = [`Aquisicao USB: ${ascii(E.rotulo || "entrada")} | ${res.n} quadros | taxa medida ${Math.round(taxa)} quadros/s (esperado ${FS})`,
    `  entrada ${E.taxaEntrada || "?"} Hz, contexto ${E.taxaContexto} Hz | bateria ${ub.toFixed(2)} V | realinhamentos ${E.realinhamentos} | fim: ${ascii(motivo || "finalizada")}`];
  if (Math.abs(taxa / FS - 1) >= 0.05) log.push(`AVISO: a taxa medida difere de ${FS} quadros/s; o eixo do tempo usa ${FS} Hz.`);
  if (ub < cal.v.UbatMin) log.push(`AVISO: bateria abaixo de ${cal.v.UbatMin} V.`);
  await carregar(new File([bytes], nome + ".aqi"), "usb", { nome: nome + ".aqi", bytes, palavras: res.palavras, raw: nome + ".saqraw", log });
}

// ------------------------------------------------------------ inicio -----
function iniciar() {
  $("versao").textContent = `Versão ${VERSAO}.`;
  $("lnkSetup").href = RELEASE + "SAQUES-Setup-win64.exe";
  $("lnkPortatil").href = RELEASE + "SAQUES-portatil-win64.zip";
  $("lnkNotas").href = NOTAS;
  $("lnkSetup").textContent = `Baixar instalador ${VERSAO} (.exe)`;
  marcarEtapa(1); montarParam(); montarAbas(); montarCalibracao();
  if (!temCaptura) {
    $("semUsb").textContent = globalThis.isSecureContext === false
      ? "A aquisição pela USB só funciona em página segura (https ou localhost)."
      : "Este navegador não oferece a captura necessária (getUserMedia e AudioWorklet). Use o Chrome ou o Edge no computador.";
    $("semUsb").hidden = false; $("btAutorizar").disabled = true;
  }
  $("btParam").addEventListener("click", () => {
    const c = validarParam(); if (!c) return;
    cfg = c;
    recolher($("secParam"), resumoParam(cfg), () => marcarEtapa(1));
    if (!ensaio) { marcarEtapa(2); mostrar($("secDados")); } else marcarEtapa(3);
  });
  $("btAutorizar").addEventListener("click", () => autorizar());
  $("disp").addEventListener("change", () => autorizar($("disp").value));
  $("btLiberar").addEventListener("click", () => {
    if (cap?.estado.rodando) cap.parar("porta liberada pelo usuário");
    liberar(fluxo); fluxo = null;
    $("blocoCaptura").hidden = $("blocoDisp").hidden = $("btLiberar").hidden = true;
    $("estadoUsb").textContent = "Porta liberada. O navegador não lê mais o dispositivo."; $("estadoUsb").className = "nota";
  });
  $("btIniciarCap").addEventListener("click", iniciarCaptura);
  $("btPararCap").addEventListener("click", () => cap?.parar("finalizada pelo usuário"));
  $("btAnalisar").addEventListener("click", analisar);
  $("btTudo").addEventListener("click", () => { if (ensaio) sel.sugerir(0, ensaio.E.t[0], ensaio.E.t[ensaio.E.N - 1]); });
  $("btZip").addEventListener("click", async () => { if (rodada) baixar(await rodada.D.zip(), rodada.nome + ".zip"); });
  $("btAqi").addEventListener("click", () => { if (aquisicao) baixar(new Blob([aquisicao.bytes]), aquisicao.nome); });
  $("btRaw").addEventListener("click", () => { if (aquisicao) baixar(new Blob([aquisicao.palavras.buffer]), aquisicao.raw); });
  $("btOutraFaixa").addEventListener("click", () => { $("secResultados").hidden = true; marcarEtapa(3); mostrar($("secFaixa")); });
  $("btNova").addEventListener("click", () => {
    $("secResultados").hidden = true; $("secFaixa").hidden = true; sel.encerrar(); ensaio = null;
    expandir($("secDados")); marcarEtapa(2); mostrar($("secDados"));
  });
  window.addEventListener("beforeunload", (e) => { if (cap?.estado.rodando) { e.preventDefault(); e.returnValue = ""; } });
}

iniciar();
