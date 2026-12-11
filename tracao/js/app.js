// app.js - interface do modulo de tracao: material e metodo, colunas, arquivos, faixa util
// e corpo de prova por ensaio, resultados por CP e estatistica da rodada. Mesmo padrao dos
// modulos de forcas e eletrico (Web Worker, gravacao na pasta ou .zip).
import { VERSAO, PADRAO, MATERIAIS, ROT_UN, cabResultados, prepararEnsaio, analisarFaixa, estatisticaCPs, areaInicial, ascii } from "./analise.js";
import { figuraCurva, figuraComparacao } from "./figuras.js";
import { sprintf } from "../../comum/js/formato.js";
import { figuraFaixas, paraPNG, figurasVivas, figuraViva } from "../../comum/js/graficos.js";
import { temPastaDireta, criarDestino, nomeRodada, baixar, painelGravacao } from "../../comum/js/saida.js";
import { criarSelecao } from "../../comum/js/selecao.js";
import { criarTarefa } from "../../comum/js/tarefa.js";
import {
  $, virg, numero, esperar, marcarEtapa, recolher, expandir, mostrar, progresso, ligarArquivos, ligarPasta, tabelaHTML, nomeUnico, gravarTodos,
} from "../../comum/js/ui.js";

const CHAVE = "tracao-config-v1";
const COR_F = "rgb(138,74,18)";
const NOTA_MAT = {
  metal: "ABNT NBR ISO 6892-1: E, Rp (limite convencional), ReH e ReL (escoamento descontínuo), Rm, Ag, Agt, A, At, Z, tenacidade e n e K de Hollomon.",
  polimero: "ISO 527-1 e ISO 527-2: Et pela corda (0,05 a 0,25 %), σy no primeiro máximo, σm, σb e as deformações correspondentes.",
  composito: "ISO 527-4, ISO 527-5 e ASTM D3039: E pela corda (0,1 a 0,3 %), resistência à tração e deformação na falha.",
};
const NOTA_FONTE = {
  travessa: "Sem extensômetro, a deformação inclui a máquina e as garras: E sai aparente (bem menor que o do material). Rp, Rm e alongamentos plásticos continuam válidos. Com o E de referência do material, a rigidez da máquina é descontada.",
  extensometro: "Com extensômetro, use a base do extensômetro como comprimento de base da deformação.",
};
// campos do corpo de prova: [id, rotulo, chave em g, so metal (medida final)]
const CP_INI = {
  circular: [["d0", "d0: diâmetro [mm]"]],
  retangular: [["a0", "a0: espessura [mm]"], ["b0", "b0: largura [mm]"]],
  tubo: [["D0", "D0: diâmetro externo [mm]"], ["a0", "a0: espessura da parede [mm]"]],
  area: [["S0", "S0: área [mm²]"]],
};
const CP_FIM = { circular: [["du", "du: diâmetro na fratura [mm]"]], retangular: [["au", "au: espessura na fratura [mm]"], ["bu", "bu: largura na fratura [mm]"]], tubo: [["Su", "Su: área na fratura [mm²]"]], area: [["Su", "Su: área na fratura [mm²]"]] };

let pasta = null, arquivos = [], cfg = null, rodada = null, ensaio = null, cpSalvo = null;

const tarefa = criarTarefa("tracao", {
  preparar: async (a, log) => prepararEnsaio(new Uint8Array(await a.arquivo.arrayBuffer()), a.nome, a.p, log),
  analisar: (a, log) => analisarFaixa(ensaio.E, a.c1, a.c2, a.rotulo, a.p, a.op, log),
});
async function chamar(tipo, args) {
  try { const { r, log } = await tarefa(tipo, args); rodada.log.push(...log); return r; }
  catch (e) { rodada.log.push(...(e.log || [])); throw e; }
}

function lerSalvo() { try { return JSON.parse(localStorage.getItem(CHAVE)) || {}; } catch { return {}; } }
function salvar(c) { try { localStorage.setItem(CHAVE, JSON.stringify({ ...lerSalvo(), ...c })); } catch { /* sem armazenamento */ } }
const txt = (v) => (v === null || v === undefined || Number.isNaN(v) ? "" : String(v).replace(".", ","));
const radio = (nome) => document.querySelector(`input[name="${nome}"]:checked`).value;
const marcaRadio = (nome, v) => { const r = document.querySelector(`input[name="${nome}"][value="${v}"]`); if (r) r.checked = true; };

function marcar(id, msg) {
  const inp = $(id), e = $("e-" + id);
  if (msg) inp.setAttribute("aria-invalid", "true"); else inp.removeAttribute("aria-invalid");
  if (e) e.textContent = msg || "";
  return msg ? [msg] : [];
}

// ------------------------------------------------------- etapas 1 e 2 -----
function montarConfig() {
  const s = { ...PADRAO, ...lerSalvo() };
  marcaRadio("material", MATERIAIS[s.material] ? s.material : "metal");
  marcaRadio("fonte", s.fonte === "extensometro" ? "extensometro" : "travessa");
  marcaRadio("eMetodo", s.eMetodo === "manual" ? "manual" : "auto");
  $("folga").checked = s.folga !== false;
  $("eref").value = txt(s.Eref); $("sInf").value = txt(s.sInf); $("sSup").value = txt(s.sSup); $("offset").value = txt(s.offset);
  if (s.op) { $("opReal").checked = s.op.real !== false; $("opGraf").checked = s.op.graficos !== false; }
  const corda = { ...PADRAO.corda, ...(s.corda || {}) };
  const aplica = () => {
    const m = radio("material");
    $("notaMaterial").textContent = NOTA_MAT[m];
    $("blocoMetal").hidden = m !== "metal"; $("blocoCorda").hidden = m === "metal";
    $("legE").textContent = m === "metal" ? "Módulo de elasticidade e limite convencional" : "Módulo de elasticidade (corda)";
    if (m !== "metal") { $("e1").value = txt(corda[m][0]); $("e2").value = txt(corda[m][1]); }
    $("blocoManual").hidden = radio("eMetodo") !== "manual";
    $("notaFonte").textContent = NOTA_FONTE[radio("fonte")];
  };
  // trocar o material guarda a corda digitada para o material anterior
  let mAnt = radio("material");
  document.querySelectorAll('input[name="material"]').forEach((r) => r.addEventListener("change", () => {
    if (mAnt !== "metal") { const a = numero($("e1").value), b = numero($("e2").value); if (a >= 0 && b > a) corda[mAnt] = [a, b]; }
    mAnt = radio("material"); aplica();
  }));
  document.querySelectorAll('input[name="fonte"], input[name="eMetodo"]').forEach((r) => r.addEventListener("change", aplica));
  aplica();
  // etapa 2: colunas e unidades
  const opCol = (sel, auto, extra) => {
    sel.add(new Option(auto, "auto"));
    if (extra) sel.add(new Option(extra, "-1"));
    for (let i = 0; i < 8; i++) sel.add(new Option(`Coluna ${i + 1}`, String(i)));
  };
  opCol($("colForca"), "Automático"); opCol($("colAlong"), "Automático"); opCol($("colTempo"), "Automático", "Sem coluna de tempo");
  for (const u of ["n", "kn", "dan", "kgf", "lbf"]) $("unF").add(new Option(ROT_UN[u], u));
  for (const u of ["mm", "m", "um", "in", "%", "mm/mm"]) $("unA").add(new Option(u === "%" ? "% (deformação)" : u === "mm/mm" ? "mm/mm (deformação)" : ROT_UN[u], u));
  $("unF").insertBefore(new Option("Automático (cabeçalho; sem unidade: N)", "auto"), $("unF").firstChild);
  $("unA").insertBefore(new Option("Automático (cabeçalho; sem unidade: mm)", "auto"), $("unA").firstChild);
  const col = s.colunas || PADRAO.colunas;
  $("colForca").value = col.forca; $("colAlong").value = col.along; $("colTempo").value = col.tempo;
  $("unF").value = s.unF || "auto"; $("unA").value = s.unA || "auto";
  for (const id of ["colForca", "colAlong", "colTempo", "unF", "unA"]) if (!$(id).value) $(id).value = "auto";
  cpSalvo = { ...PADRAO.cp, ...(s.cp || {}) };
}

function validarMetodo() {
  const erros = [], m = radio("material"), metodo = radio("eMetodo");
  const vz = (id) => $(id).value.trim() === "";
  const Eref = vz("eref") ? null : numero($("eref").value);
  erros.push(...marcar("eref", Eref === null || Eref > 0 ? "" : "Digite o E em GPa (ex.: 200) ou deixe vazio."));
  let offset = numero($("offset").value), sInf = null, sSup = null;
  if (m === "metal") {
    erros.push(...marcar("offset", offset > 0 && offset <= 5 ? "" : "Digite um valor entre 0 e 5 % (usual: 0,2)."));
    if (metodo === "manual") {
      sInf = numero($("sInf").value); sSup = numero($("sSup").value);
      erros.push(...marcar("sInf", sInf >= 0 ? "" : "Digite uma tensão de 0 ou mais."));
      erros.push(...marcar("sSup", sSup > sInf ? "" : "A tensão superior deve ser maior que a inferior."));
    } else { marcar("sInf", ""); marcar("sSup", ""); }
  } else { marcar("offset", ""); if (!(offset > 0)) offset = PADRAO.offset; }
  const corda = { ...PADRAO.corda, ...(lerSalvo().corda || {}) };
  if (m !== "metal") {
    const a = numero($("e1").value), b = numero($("e2").value);
    erros.push(...marcar("e1", a >= 0 ? "" : "Digite uma deformação de 0 % ou mais."));
    erros.push(...marcar("e2", b > a && b <= 5 ? "" : "ε2 deve ser maior que ε1 (e até 5 %)."));
    corda[m] = [a, b];
  }
  $("erroMetodo").textContent = erros.length ? `Corrija ${erros.length} campo(s) marcado(s) em vermelho.` : "";
  if (erros.length) { document.querySelector("#secMetodo [aria-invalid]")?.focus(); return null; }
  const op = { real: $("opReal").checked, graficos: $("opGraf").checked };
  const p = { material: m, fonte: radio("fonte"), folga: $("folga").checked, Eref, eMetodo: m === "metal" ? metodo : "auto", sInf, sSup, offset, corda };
  salvar({ ...p, op });
  return { p, op };
}

function validarColunas() {
  const colunas = { forca: $("colForca").value, along: $("colAlong").value, tempo: $("colTempo").value };
  const fixas = [colunas.forca, colunas.along, colunas.tempo].filter((v) => v !== "auto" && v !== "-1");
  const ok = new Set(fixas).size === fixas.length;
  for (const id of ["colForca", "colAlong", "colTempo"]) if (ok) $(id).removeAttribute("aria-invalid"); else $(id).setAttribute("aria-invalid", "true");
  $("erroConfig").textContent = ok ? "" : "Força, alongamento e tempo precisam estar em colunas diferentes.";
  if (!ok) return null;
  const r = { colunas, unF: $("unF").value, unA: $("unA").value };
  salvar(r);
  return r;
}

const NOME_FONTE = { travessa: "travessa (sem extensômetro)", extensometro: "extensômetro" };
function resumoMetodo(c) {
  const p = c.p, partes = [MATERIAIS[p.material].nome, NOME_FONTE[p.fonte]];
  if (p.material === "metal") partes.push(`Rp${txt(p.offset)}`, p.eMetodo === "manual" ? `E entre ${txt(p.sInf)} e ${txt(p.sSup)} MPa` : "E automático");
  else partes.push(`corda ${txt(p.corda[p.material][0])} a ${txt(p.corda[p.material][1])} %`);
  if (p.Eref) partes.push(`E ref. ${txt(p.Eref)} GPa`);
  if (p.folga) partes.push("folga compensada");
  return partes.join("; ");
}
function resumoColunas(c) {
  const t = (v) => (v === "auto" ? "auto" : v === "-1" ? "sem" : `col. ${Number(v) + 1}`);
  return `força ${t(c.colunas.forca)} (${c.unF === "auto" ? "unidade auto" : ROT_UN[c.unF]}); alongamento ${t(c.colunas.along)} (${c.unA === "auto" ? "unidade auto" : ROT_UN[c.unA]}); tempo ${t(c.colunas.tempo)}`;
}

function atualizarIniciar() {
  const falta = [];
  if (!arquivos.length) falta.push("escolha os arquivos");
  if (temPastaDireta && !pasta) falta.push("escolha a pasta de resultados");
  $("btIniciar").disabled = falta.length > 0;
  $("faltaIniciar").textContent = falta.length ? `Para iniciar: ${falta.join(" e ")}.` : "";
}

// ------------------------------------------------ corpo de prova (etapa 4) -----
function campo(id, rot, valor, opcional) {
  const l = document.createElement("label"); l.className = "lin" + (opcional ? " opc" : "");
  l.append(rot);
  const inp = document.createElement("input"); inp.id = "cp_" + id; inp.inputMode = "decimal"; inp.autocomplete = "off"; inp.value = txt(valor);
  if (opcional) inp.placeholder = "opcional";
  inp.addEventListener("input", mostrarArea);
  l.appendChild(inp); return l;
}
function montarCP() {
  const forma = $("cpForma").value, g = cpSalvo, metal = cfg.p.material === "metal", ext = cfg.p.fonte === "extensometro";
  const els = CP_INI[forma].map(([k, r]) => campo(k, r, g[k]));
  els.push(campo("L0", metal ? "L0: comprimento de medida inicial [mm]" : "L0: distância entre marcas ou garras [mm]", g.L0));
  els.push(campo("Lb", ext ? "Le: base do extensômetro [mm]" : "Lc: base da deformação (comprimento paralelo) [mm]", g.Lb, true));
  if (metal) {
    els.push(campo("Lu", "Lu: comprimento final [mm]", g.Lu, true));
    for (const [k, r] of CP_FIM[forma]) els.push(campo(k, r, g[k], true));
  }
  $("cpCampos").replaceChildren(...els);
  mostrarArea();
}
function lerCP() {
  const forma = $("cpForma").value, g = { forma }, v = (k) => { const el = $("cp_" + k); return el && el.value.trim() !== "" ? numero(el.value) : null; };
  for (const k of ["d0", "a0", "b0", "D0", "S0", "L0", "Lb", "Lu", "du", "au", "bu", "Su"]) g[k] = v(k);
  return g;
}
function mostrarArea() {
  const S0 = areaInicial(lerCP());
  $("cpArea").textContent = S0 > 0 ? `S0 = ${virg(S0, 3)} mm²` : "";
}
function validarCP() {
  const g = lerCP(), erros = [];
  const pos = (k) => { const el = $("cp_" + k); if (!el) return; const ok = g[k] > 0; if (ok) el.removeAttribute("aria-invalid"); else { el.setAttribute("aria-invalid", "true"); erros.push(k); } };
  const opc = (k) => { const el = $("cp_" + k); if (!el) return; const ok = g[k] === null || g[k] > 0; if (ok) el.removeAttribute("aria-invalid"); else { el.setAttribute("aria-invalid", "true"); erros.push(k); } };
  for (const [k] of CP_INI[g.forma]) pos(k);
  if (!ensaio.E.def) { if (g.Lb > 0) opc("L0"); else pos("L0"); } else opc("L0");
  for (const k of ["Lb", "Lu", "du", "au", "bu", "Su"]) opc(k);
  let msg = erros.length ? "Preencha as medidas marcadas com valores maiores que zero (em mm)." : "";
  if (!msg && g.forma === "tubo" && !(g.D0 > 2 * g.a0)) { msg = "A espessura da parede deve ser menor que o raio externo."; $("cp_a0").setAttribute("aria-invalid", "true"); }
  if (!msg && !(areaInicial(g) > 0)) msg = "Área inicial inválida.";
  $("e-cp").textContent = msg;
  if (msg) { $("cpCampos").querySelector("[aria-invalid]")?.focus(); return null; }
  return g;
}

// ------------------------------------------------------------- rodada -----
async function iniciarRodada() {
  $("btIniciar").disabled = true;
  const nome = nomeRodada();
  let destino;
  try { destino = await criarDestino(pasta, nome); }
  catch (e) { $("erroArq").textContent = "Não foi possível criar a pasta de resultados: " + e.message; atualizarIniciar(); return; }
  const c = cfg, p = c.p, log = [];
  log.push(sprintf("Ensaio de tracao (LabForce NUPEF) %s | %d arquivo(s) | resultados em %s", VERSAO, arquivos.length,
    destino.modo === "pasta" ? `${pasta.name}/${nome}` : `${nome}.zip`));
  log.push(ascii(`Material: ${MATERIAIS[p.material].nome} (${MATERIAIS[p.material].norma}) | deformacao: ${NOME_FONTE[p.fonte]}`));
  log.push(ascii(`Metodo: ${resumoMetodo(c)}`));
  log.push(ascii(`Colunas: ${resumoColunas(c.col)}`));
  rodada = { destino, log, i: 0, linhas: [], lista: [], nomes: [], usados: new Set(), salvoZip: false, cab: "ID;" + cabResultados(p.material, p) };
  const naPasta = destino.modo === "pasta";
  rodada.painel = naPasta ? painelGravacao($("statusGravacao"), destino, `${pasta.name}/${nome}`) : null;
  if (!naPasta) $("statusGravacao").hidden = true;
  $("btZip").hidden = naPasta; $("destinoInfo").hidden = naPasta;
  $("resFaixas").replaceChildren(); $("resResumo").hidden = true; $("figResumo").replaceChildren(); $("btNova").hidden = true;
  $("destinoInfo").textContent = naPasta
    ? `Gravando em ${pasta.name}/${nome}. Cada ensaio é gravado assim que termina.`
    : `Os arquivos vão para ${nome}.zip, baixado no fim. Não feche esta aba antes disso.`;
  mostrarLog();
  recolher($("secMetodo"), resumoMetodo(c)); recolher($("secConfig"), resumoColunas(c.col));
  recolher($("secArquivos"), `${arquivos.length} arquivo(s) → ${naPasta ? pasta.name : ".zip"}`);
  $("secResultados").hidden = false;
  await proximoEnsaio();
}

async function proximoEnsaio() {
  const R = rodada;
  if (R.i >= arquivos.length) return finalizarRodada();
  const f = arquivos[R.i], nome = nomeUnico(f.name, R.usados, R.log);
  marcarEtapa(4);
  mostrar($("secEnsaio"));
  $("tituloEnsaio").textContent = `4 Faixa útil · ensaio ${R.i + 1} de ${arquivos.length}: ${nome}`;
  $("infoEnsaio").textContent = ""; $("avisosEnsaio").replaceChildren(); $("e-cp").textContent = "";
  progresso($("progEnsaio"), "Lendo o arquivo…"); await esperar();
  let E;
  try {
    const n0 = R.log.length;
    E = await chamar("preparar", { arquivo: f, nome, p: { ...cfg.p, ...cfg.col } });
    for (const l of R.log.slice(n0)) if (/AVISO/.test(l)) aviso($("avisosEnsaio"), l.trim());
    const Fm = E.F[E.ruptura.im];
    if (E.F[0] > 0.02 * Fm) aviso($("avisosEnsaio"), `O registro começa com ${virg(E.F[0], 0)} N (${virg(100 * E.F[0] / Fm, 1)} % de Fm): pré-carga. Com a folga compensada, a origem da deformação passa para a reta elástica.`, "nota");
  } catch (e) {
    R.log.push(`ERRO ${nome}: ${e.message} Ensaio ignorado.`);
    aviso($("resFaixas"), `${nome}: ${e.message} O ensaio foi ignorado.`);
    mostrarLog(); progresso($("progEnsaio"));
    R.i++; return proximoEnsaio();
  }
  progresso($("progEnsaio")); mostrarLog();
  const un = E.def ? "deformação" : "alongamento [mm]";
  const dur = E.t[E.N - 1] - E.t[0];
  $("infoEnsaio").textContent = `${E.N.toLocaleString("pt-BR")} amostras · força: ${E.nomes[E.colunas.forca] || "coluna " + (E.colunas.forca + 1)} · ${un}: ${E.nomes[E.colunas.along] || "coluna " + (E.colunas.along + 1)}`
    + (E.semTempo ? " · sem tempo: eixo = número da amostra" : ` · ${virg(E.t[0], 2)} s a ${virg(E.t[E.N - 1], 2)} s`)
    + ` · Fm = ${virg(E.F[E.ruptura.im] / 1000, 3)} kN`;
  ensaio = { E, nome };
  $("cpId").value = nome;
  montarCP();
  sel.iniciar({ t: E.t, fs: (E.N - 1) / (dur || 1), nome, n: 1, zoom: false, zoomPorFaixa: false, durMin: 0, rotY: "força [N]", unidade: "N",
    botao: "Analisar", series: [{ y: E.F, cor: COR_F, rotulo: "F" }] });
  // sugestao: do inicio do registro ao ultimo ponto antes da queda brusca; o operador ajusta as barras
  sel.sugerir(0, E.t[E.sugestao[0]], E.t[E.sugestao[1]]);
  $("cvSel").focus({ preventScroll: true });
}

// Nota abaixo da tabela: onde esta a faixa marcada em relacao a Fm e a ruptura detectada.
// As contas usam so os pontos entre as barras; a nota avisa antes de analisar.
function notaFaixa() {
  const el = $("notaFaixa"), st = sel.estado, f = st && st.faixas[0];
  if (!ensaio || !f) { el.textContent = ""; el.className = "nota"; return; }
  const E = ensaio.E, r = E.ruptura, t = (i) => virg(E.t[i], 2) + (E.semTempo ? "" : " s");
  const partes = [`As contas usam os ${(f.c2 - f.c1 + 1).toLocaleString("pt-BR")} pontos entre as barras (${t(f.c1)} a ${t(f.c2)}); o último ponto é tratado como a ruptura.`];
  let alerta = false;
  if (f.c2 < r.im) { partes.push(`A barra final está antes da força máxima do registro (${virg(E.F[r.im] / 1000, 3)} kN em ${t(r.im)}): Rm e os alongamentos serão os do trecho marcado.`); alerta = true; }
  else if (r.brusca && f.c2 > r.i) { partes.push(`A barra final está ${f.c2 - r.i} ponto(s) depois da ruptura detectada (${t(r.i)}, queda brusca da força): esses pontos entram nas contas.`); alerta = true; }
  else if (r.brusca && f.c2 < r.i) partes.push(`Ruptura detectada em ${t(r.i)}, depois da barra final.`);
  else if (r.brusca) partes.push("A barra final está na ruptura detectada (último ponto antes da queda brusca da força).");
  if (f.c1 > r.im) { partes.push("A barra inicial está depois da força máxima."); alerta = true; }
  el.textContent = partes.join(" ");
  el.className = alerta ? "aviso" : "nota";
}

let ocupado = false;

async function analisarEnsaio() {
  if (ocupado || !ensaio) return;
  const g = validarCP(); if (!g) return;
  ocupado = true;
  const R = rodada, { E, nome } = ensaio, D = R.destino, c = cfg;
  const id = $("cpId").value.trim().replace(/[;\r\n]/g, " ").slice(0, 60) || nome;
  cpSalvo = { ...g }; salvar({ cp: { ...g } });
  const f = sel.estado.faixas.find((x) => !x.curta);
  $("btAnalisar").disabled = true;
  progresso($("progEnsaio"), "Analisando…"); await esperar();
  try {
    if (!f) throw new Error("marque a faixa útil (início e fim) antes de analisar.");
    const p = { ...c.p, cp: g };
    const r = await chamar("analisar", { c1: f.c1, c2: f.c2, rotulo: nome, p, op: c.op });
    R.log.push(`  CP: ${ascii(id)} | secao ${g.forma}`);
    for (const [arq, linhas] of Object.entries(r.arquivos)) await D.gravar(arq, linhas);
    const qf = { offset: c.p.offset, corda: c.p.corda, fonte: c.p.fonte, folga: c.p.folga };
    const [fig] = await figurasVivas([[c.op.graficos ? `${nome}_curva.png` : null, () => figuraCurva(r, qf, c.op.real)]], D);
    if (c.op.graficos) {
      await D.gravar(`${nome}_faixa.png`, await paraPNG(figuraFaixas(E.t, [{ y: E.F, cor: COR_F, rotulo: "F [N]" }], [f], `${nome} - faixa util`, "força [N]")));
    }
    r.id = id;
    R.linhas.push(`${id};${r.linha}`);
    R.lista.push(leve(r)); R.nomes.push(nome);
    mostrarCP(r, fig);
    await gravarResumos();
  } catch (e) {
    R.log.push(`ERRO ${nome}: ${ascii(e.message)}`);
    aviso($("resFaixas"), `${nome}: erro na análise (${e.message}).`);
    console.error(e);
  }
  progresso($("progEnsaio")); mostrarLog();
  sel.encerrar(); ensaio = null; R.i++; ocupado = false;
  await proximoEnsaio();
}

// so o necessario para a comparacao e a estatistica (a curva medida e a real ficam de fora)
function leve(r) { return { rotulo: r.id, tab: r.tab, sm: r.sm, curva: r.curva }; }

async function gravarResumos() {
  const R = rodada, arqs = [];
  if (R.linhas.length) arqs.push(["resultados.csv", [R.cab, ...R.linhas]]);
  if (R.lista.length > 1) arqs.push(["estatistica.csv", linhasEstatistica(estatisticaCPs(R.lista))]);
  await gravarTodos(R, [...arqs, ["relatorio.txt", R.log]]);
}
function linhasEstatistica(st) {
  const f = (v, d) => (Number.isFinite(v) ? sprintf(`%.${d}f`, v) : "");
  return ["grandeza;unidade;n;media;DP;CV[%]", ...st.map((x) => `${x.csv};${ascii(x.un)};${x.n};${f(x.media, x.d + 1)};${f(x.dp, x.d + 1)};${f(x.cv, 2)}`)];
}

async function finalizarRodada() {
  const R = rodada;
  $("secEnsaio").hidden = true;
  R.log.push("", sprintf("Corpos de prova analisados: %d (de %d arquivo(s)). Resultados em:", R.nomes.length, arquivos.length),
    "  " + (R.destino.modo === "pasta" ? `${pasta.name}/${R.destino.nome}` : `${R.destino.nome}.zip`), ...R.nomes.map((n) => "  " + n));
  if (R.lista.length) {
    const st = estatisticaCPs(R.lista);
    if (R.lista.length > 1) {
      R.log.push("", "Estatistica dos CPs (media, DP amostral, CV):");
      for (const x of st) if (x.n) R.log.push(sprintf("  %-34s %12s %s | DP %s | CV %s %% (n = %d)", ascii(x.rot), virg(x.media, x.d).replace(",", "."), ascii(x.un), Number.isFinite(x.dp) ? x.dp.toFixed(x.d) : "-", Number.isFinite(x.cv) ? x.cv.toFixed(1) : "-", x.n));
    }
    mostrarResumo(st);
    const lista = R.lista, titulo = `Curvas tensão-deformação da rodada (${lista.length} CP)`, D = R.destino, grava = cfg.op.graficos;
    const cv = figuraViva(() => figuraComparacao(lista, titulo), grava ? async (nova) => D.gravar("comparacao.png", await paraPNG(nova)) : null);
    cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "Curvas tensão-deformação de todos os corpos de prova da rodada");
    $("figResumo").replaceChildren(cv);
    if (cfg.op.graficos) { try { await R.destino.gravar("comparacao.png", await paraPNG(cv)); } catch (e) { R.log.push(`ERRO comparacao.png: ${e.message}`); } }
  }
  await gravarResumos(); mostrarLog();
  if (R.destino.modo === "zip") { baixar(await R.destino.zip(), R.destino.nome + ".zip"); R.salvoZip = true; }
  $("destinoInfo").textContent = R.destino.modo === "pasta"
    ? `Concluído: ${R.destino.arquivos.size} arquivo(s) gravado(s) em ${pasta.name}/${R.destino.nome}.`
    : `Concluído: ${R.destino.arquivos.size} arquivo(s) em ${R.destino.nome}.zip (baixado).`;
  if (R.painel) R.painel.concluir();
  $("btNova").hidden = false;
  marcarEtapa(6); mostrar($("secResultados"));
}

// tabela dos CPs (uma linha por CP) com media, DP e CV no fim
function mostrarResumo(st) {
  const R = rodada, tab = R.lista[0].tab;
  const cab = ["CP", ...tab.map((g) => `${g[1]} [${g[3]}]`)];
  const linhas = R.lista.map((r) => [r.rotulo, ...r.tab.map((g) => virg(g[5], g[4]))]);
  if (R.lista.length > 1) {
    linhas.push(["Média", ...st.map((x) => virg(x.media, x.d))], ["DP", ...st.map((x) => virg(x.dp, x.d))], ["CV [%]", ...st.map((x) => virg(x.cv, 1))]);
  }
  tabelaHTML($("tabResumo"), cab, linhas);
  $("resResumo").hidden = false;
}

function mostrarLog() { $("log").textContent = rodada.log.join("\n"); $("log").scrollTop = $("log").scrollHeight; }
function aviso(el, texto, cls = "aviso") { const p = document.createElement("p"); p.className = cls; p.textContent = texto; el.appendChild(p); }

// principais resultados do CP: quadro, avisos, tabela completa e a figura
const DESTAQUE = { metal: ["E", "Rp", "ReH", "Rm", "Agt", "A", "Z"], polimero: ["Et", "sy", "sm", "eb"], composito: ["Ec", "sm", "eb"] };
function mostrarCP(r, fig) {
  const d = document.createElement("div"); d.className = "faixa";
  const h = document.createElement("h3");
  h.textContent = `${r.id}: S0 = ${virg(r.S0, 3)} mm² · faixa ${virg(r.t0, 2)} a ${virg(r.t1, 2)}${ensaio.E.semTempo ? " (nº da amostra)" : " s"} (${r.n.toLocaleString("pt-BR")} pontos)`;
  d.appendChild(h);
  const box = document.createElement("div"); box.className = "comparacao";
  for (const g of r.tab) {
    if (!DESTAQUE[r.material].includes(g[0]) || !Number.isFinite(g[5])) continue;
    const c = document.createElement("div"), s = document.createElement("span"), b = document.createElement("strong");
    s.textContent = `${g[1]} [${g[3]}]`; b.textContent = virg(g[5], g[4]); c.append(s, b); box.appendChild(c);
  }
  d.appendChild(box);
  if (r.avisos.length) {
    const ul = document.createElement("ul"); ul.className = "avisos-faixa";
    for (const a of r.avisos) { const li = document.createElement("li"); li.textContent = a; ul.appendChild(li); }
    d.appendChild(ul);
  }
  const tw = document.createElement("div"); tw.className = "tabela-rolar";
  const tab = document.createElement("table"); tab.className = "tabela";
  tabelaHTML(tab, ["Grandeza", "Valor", "Unidade"], r.tab.map((g) => [g[1], virg(g[5], g[4]), g[3]]));
  tw.appendChild(tab); d.appendChild(tw);
  const fg = document.createElement("div"); fg.className = "figuras";
  fig.setAttribute("role", "img"); fig.setAttribute("aria-label", `Curva tensão-deformação de ${r.id}`);
  fg.appendChild(fig); d.appendChild(fg);
  $("resFaixas").appendChild(d);
}

const sel = criarSelecao({
  canvas: $("cvSel"), leitura: $("leitura"), instrucao: $("instrucao"), tabela: $("tabFaixas"),
  btDesfazer: $("btDesfazer"), btReiniciar: $("btReiniciar"), aoMudar: (pronto) => { $("btAnalisar").disabled = !pronto || ocupado; notaFaixa(); },
});

function iniciar() {
  $("versao").textContent = `Versão ${VERSAO}.`;
  if (!temPastaDireta) {
    $("avisoNavegador").textContent = "Este navegador não grava direto em pasta: os resultados serão baixados em .zip. Chrome ou Edge no computador gravam direto na pasta escolhida.";
    $("avisoNavegador").hidden = false;
  }
  marcarEtapa(1);
  montarConfig();
  ligarArquivos($("soltar"), $("arquivos"), $("listaArq"), (a) => { arquivos = a; atualizarIniciar(); });
  ligarPasta({ chave: "pasta-tracao", blocoDireto: $("pastaDireta"), blocoZip: $("pastaZip"), btEscolher: $("btPasta"),
    btLembrada: $("btPastaLembrada"), rotulo: $("pastaAtual"), erro: $("erroArq"), aoDefinir: (h) => { pasta = h; atualizarIniciar(); } });
  atualizarIniciar();
  $("btMetodo").addEventListener("click", () => {
    const m = validarMetodo(); if (!m) return;
    cfg = { ...(cfg || {}), ...m };
    recolher($("secMetodo"), resumoMetodo(cfg), () => marcarEtapa(1));
    marcarEtapa(2); mostrar($("secConfig"));
  });
  $("btConfig").addEventListener("click", () => {
    const col = validarColunas(); if (!col) return;
    cfg = { ...cfg, col };
    recolher($("secConfig"), resumoColunas(col), () => marcarEtapa(2));
    marcarEtapa(3); mostrar($("secArquivos"));
  });
  $("btIniciar").addEventListener("click", () => {
    if (!$("secMetodo").classList.contains("concluido") || !$("secConfig").classList.contains("concluido")) { $("erroArq").textContent = "Confirme as etapas 1 e 2 antes de iniciar."; return; }
    iniciarRodada();
  });
  $("cpForma").value = cpSalvo.forma in CP_INI ? cpSalvo.forma : "circular";
  $("cpForma").addEventListener("change", () => { cpSalvo = { ...cpSalvo, ...lerCP(), forma: $("cpForma").value }; montarCP(); });
  $("btAnalisar").addEventListener("click", analisarEnsaio);
  $("btPular").addEventListener("click", () => {
    if (!ensaio || ocupado) return;
    rodada.log.push("", `${ensaio.nome}: ensaio pulado pelo usuario.`); mostrarLog();
    sel.encerrar(); ensaio = null; rodada.i++; proximoEnsaio();
  });
  $("btZip").addEventListener("click", async () => { if (rodada) { baixar(await rodada.destino.zip(), rodada.destino.nome + ".zip"); rodada.salvoZip = true; } });
  $("btNova").addEventListener("click", () => {
    rodada = null; arquivos = []; $("listaArq").replaceChildren(); $("arquivos").value = "";
    $("secResultados").hidden = true;
    expandir($("secArquivos"));
    marcarEtapa(3); atualizarIniciar(); mostrar($("secArquivos"));
  });
  window.addEventListener("beforeunload", (e) => {
    if (rodada && rodada.destino.modo === "zip" && !rodada.salvoZip && rodada.destino.arquivos.size) { e.preventDefault(); e.returnValue = ""; }
  });
}

iniciar();
