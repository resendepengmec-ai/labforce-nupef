// painel_ensaio.js - cartao 3: ensaio de desgaste (paradas, curva VB x vida e fim de vida).
// Liga a medicao (previa.js, pela api) ao registro (ensaio.js) e a gravacao (armazenamento.js).
// api: {tipo(), criterios(), definirTipo(tipo, criterios), travarTipo(bool), medidasParada() ->
//       {medidas} | {erro}, pngBlob() -> Promise<Blob|null>, limparParada()}
import { condCorte, COND_CORTE, medidaDigitada, novoEnsaio, adicionarParada, removerUltimaParada, resumoParada, curva, fimDeVida, validarEnsaio, paraGravar, compararCopias, csvCurva, BASES, NOMES_CRIT } from "./ensaio.js";
import * as A from "./armazenamento.js";
import { painel as painelGraf, novaFigura, serie, hlin, paraPNG, maxF, figuraViva } from "../../comum/js/graficos.js";
import { $, virg, numero } from "../../comum/js/ui.js";
import { baixar } from "../../comum/js/saida.js";

const E = { ens: null, pasta: null, pendente: false, api: null, lista: [] };
const fmt = (v, d = 3) => (Number.isFinite(v) ? virg(v, d) : "–");
const dataBR = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("pt-BR"); };

function msg(txt, tipo = "info") { const el = $("estadoEnsaio"); el.textContent = txt; el.className = tipo; }

// ---- gravacao ---------------------------------------------------------------------
// Incrementa o contador, guarda a copia no navegador e grava na pasta (Chrome/Edge).
// extras: [[nomeArquivo, Blob|texto]] gravados na mesma pasta (imagem da parada, curva).
async function gravar(extras = []) {
  const { ensaio, json } = paraGravar(E.ens); E.ens = ensaio;
  await A.guardarCopia(ensaio);
  if (E.pasta) {
    try {
      if (!(await A.permitir(E.pasta))) throw new Error("permissão de escrita negada");
      const arq = await A.gravarEnsaio(E.pasta, ensaio, json);
      for (const [nome, c] of extras) if (c) await A.gravarArquivo(E.pasta, nome, c);
      E.pendente = false;
      msg(`Gravado em “${E.pasta.name}/${arq}” (gravação ${ensaio.gravacao}, cópia anterior em .bak.json).`, "ok");
    } catch (e) {
      E.pendente = true;
      msg(`Falha ao gravar na pasta (${e.message}). O ensaio está guardado neste navegador: use “Baixar ensaio” para não perder a parada.`, "aviso");
    }
  } else {
    E.pendente = true;
    msg(`Gravação ${ensaio.gravacao} guardada só neste navegador. Este navegador não grava direto na pasta: clique em “Baixar ensaio” e guarde o .json junto com as imagens.`, "aviso");
  }
  render();
}
function baixarEnsaio() {
  if (!E.ens) return;
  baixar(new Blob([JSON.stringify(E.ens, null, 1)], { type: "application/json" }), `${A.nomeArquivo(E.ens.nome)}.desgaste.json`);
  E.pendente = false; msg(`Ensaio baixado (gravação ${E.ens.gravacao}). Para continuar depois, abra este arquivo.`, "ok"); render();
}
const csvBlob = () => new Blob(["\ufeff" + csvCurva(E.ens)], { type: "text/csv" });

// ---- abrir, criar, fechar ---------------------------------------------------------
function ativar(ens, pasta) {
  E.ens = ens; E.pasta = pasta || null; E.pendente = false;
  E.api.definirTipo(ens.tipo, ens.criterios); E.api.travarTipo(true);
  $("formNovo").hidden = true; $("listaEnsaios").hidden = true;
  const ult = ens.paradas[ens.paradas.length - 1];
  if (ult) document.querySelector(`input[name="origemVB"][value="${ult.medidas.every((m) => m.fonte === "digitado") ? "digitado" : "imagem"}"]`).checked = true;
  for (const k of COND_CORTE) $(`cc_${k}`).value = Number.isFinite(ens.condCorte?.[k]) ? String(ens.condCorte[k]).replace(".", ",") : "";
  render();
}
async function carregar(texto, pasta, origem) {
  let obj; try { obj = JSON.parse(texto); } catch { return msg(`${origem}: não é um JSON válido.`, "aviso"); }
  const v = validarEnsaio(obj);
  if (!v.ok) return msg(`${origem}: ${v.erros.join(" ")}`, "aviso");
  let ens = v.ensaio;
  const copia = await A.lerCopia(ens.id), cmp = compararCopias(ens, copia);
  if (cmp.situacao === "arquivo-antigo") {
    const usar = confirm(`O arquivo “${origem}” está na gravação ${cmp.arquivo}, mas este navegador guardou a gravação ${cmp.copia} (${dataBR(cmp.quandoCopia)}).\n\nA pasta indicada pode não ser a da última gravação (outro computador, cópia antiga ou pendrive).\n\nOK: usar a cópia do navegador, mais recente${pasta ? ", e regravá-la na pasta" : ""}.\nCancelar: usar o arquivo como está.`);
    const vc = usar ? validarEnsaio(copia) : null;
    if (vc && vc.ok) {
      ativar(vc.ensaio, pasta);
      if (pasta) return gravar();
      E.pendente = true; render();
      return msg("Cópia do navegador restaurada. Baixe o ensaio para atualizar o arquivo.", "aviso");
    }
  }
  ativar(ens, pasta);
  const quando = `gravação ${ens.gravacao}, ${dataBR(ens.atualizado)}`;
  if (cmp.situacao === "sem-copia") msg(`Ensaio aberto (${quando}). Este navegador não tinha cópia dele: se a última parada foi registrada em outro computador, confira se esta é a pasta com a gravação mais recente.`, "aviso");
  else msg(`Ensaio aberto (${quando}).`, "ok");
}
async function abrirDaPasta(pasta) {
  if (!(await A.permitir(pasta))) return msg("Sem permissão para ler a pasta.", "aviso");
  const lista = await A.listarEnsaios(pasta);
  if (!lista.length) return msg(`A pasta “${pasta.name}” não tem ensaio de desgaste (*.desgaste.json). Indique a pasta onde o ensaio foi gravado pela última vez.`, "aviso");
  if (lista.length === 1) return carregar(lista[0].texto, pasta, lista[0].arquivo);
  E.lista = lista; E.pastaLista = pasta;
  const sel = $("selEnsaio"); sel.replaceChildren(...lista.map((x, i) => { const o = document.createElement("option"); o.value = String(i); o.textContent = x.arquivo; return o; }));
  $("listaEnsaios").hidden = false; msg(`A pasta tem ${lista.length} ensaios: escolha um.`);
}
async function abrir() {
  if (!A.temPasta) return $("arqEnsaio").click();
  if (E.pendente && !confirm("O ensaio aberto tem alterações não gravadas. Abrir outro mesmo assim?")) return;
  let pasta; try { pasta = await A.escolherPasta(); } catch { return; }
  await abrirDaPasta(pasta);
}
async function retomar() {
  const pasta = await A.pastaLembrada(); if (!pasta) return;
  await abrirDaPasta(pasta);
}
async function criar() {
  const nome = $("ensNome").value.trim();
  if (!nome) { $("ensNome").focus(); return msg("Dê um nome ao ensaio (vira o nome do arquivo).", "aviso"); }
  const ferramenta = { designacao: $("ensFerr").value.trim(), classe: $("ensClasse").value.trim(), arestas: $("ensArestas").value.trim() };
  const ens = novoEnsaio({ nome, tipo: E.api.tipo(), base: $("ensBase").value, criterios: E.api.criterios(), ferramenta, condicoes: $("ensCond").value });
  let pasta = null;
  if (A.temPasta) {
    try { pasta = await A.escolherPasta(); } catch { return msg("Pasta não escolhida: o ensaio não foi criado.", "aviso"); }
    if (!(await A.permitir(pasta))) return msg("Sem permissão de escrita na pasta.", "aviso");
    const existe = (await A.listarEnsaios(pasta)).some((x) => x.arquivo === `${A.nomeArquivo(nome)}.desgaste.json`);
    if (existe && !confirm(`A pasta já tem o ensaio “${A.nomeArquivo(nome)}”. Substituir? (a versão atual fica no .bak.json)\n\nPara continuar aquele ensaio, cancele e use “Abrir ensaio”.`)) return;
  }
  ativar(ens, pasta);
  await gravar();
}
function fechar() {
  if (E.pendente && !confirm("O ensaio tem alterações não gravadas em arquivo. Fechar mesmo assim? (a cópia do navegador fica guardada)")) return;
  E.ens = null; E.pasta = null; E.pendente = false; E.api.travarTipo(false); render(); msg("Ensaio fechado.");
}

// ---- paradas ------------------------------------------------------------------------
async function registrarParada() {
  if (!E.ens) return;
  if (E.pasta) await A.permitir(E.pasta).catch(() => false);     // pede a permissao ainda dentro do clique
  const dig = digitado();
  let r;
  if (dig) {
    const k = $("vbDigUn").value === "um" ? 1e-3 : 1, v1 = numero($("vbDig1").value) * k, t2 = $("vbDig2").value.trim(), v2 = t2 ? numero(t2) * k : "";
    try { r = { medidas: [medidaDigitada(E.ens.tipo, v1, v2, Math.max(1, Math.round(numero($("vbDigDente").value)) || 1))] }; }
    catch (e) { $("vbDig1").focus(); return msg(e.message, "aviso"); }
  } else r = E.api.medidasParada();
  if (r.erro) return msg(r.erro, "aviso");
  let novo;
  try { novo = adicionarParada(E.ens, numero($("baseParada").value), r.medidas, $("obsParada").value); }
  catch (e) { $("baseParada").focus(); return msg(e.message, "aviso"); }
  E.ens = { ...novo, criterios: E.api.criterios() };
  const n = E.ens.paradas.length, b = A.nomeArquivo(E.ens.nome), png = dig ? null : await E.api.pngBlob();
  if (dig) { $("vbDig1").value = ""; $("vbDig2").value = ""; } else E.api.limparParada();
  $("baseParada").value = ""; $("obsParada").value = "";
  render();
  await gravar([[`${b}_parada${String(n).padStart(2, "0")}.png`, png], [`${b}_curva.csv`, csvBlob()], [`${b}_curva.png`, await paraPNG(figura())]]);
}
async function desfazerParada() {
  if (!E.ens || !E.ens.paradas.length) return;
  const p = E.ens.paradas[E.ens.paradas.length - 1];
  if (!confirm(`Excluir a parada ${p.n} (${virg(p.base, 3)} ${BASES[E.ens.base].un})? A imagem PNG dela fica na pasta.`)) return;
  E.ens = removerUltimaParada(E.ens); await gravar([[`${A.nomeArquivo(E.ens.nome)}_curva.csv`, csvBlob()]]);
}

const digitado = () => document.querySelector('input[name="origemVB"]:checked')?.value === "digitado";
function mostrarOrigem() {
  const dig = digitado(), multi = E.ens?.tipo === "multi";
  $("vbDigitado").hidden = !dig; $("linDente").hidden = !multi;
  $("rotVb1").textContent = multi ? "VB uniforme (média dos dentes)" : "VBB (média da zona B)";
  $("rotVb2").textContent = multi ? "VB máximo (pior dente, opcional)" : "VBBmax (opcional)";
  if (E.ens) $("dicaParada").textContent = dig ? "A parada leva os valores digitados acima (sem imagem). Use a mesma unidade em todas as paradas; o arquivo guarda em mm."
    : E.ens.tipo === "multi" ? "A parada leva todos os dentes registrados no painel de desgaste (Registrar este dente)." : "A parada leva o VB medido agora (zonas C, B e N) na imagem aberta.";
}

// ---- grafico VB x vida -------------------------------------------------------------------
function figura() {
  const ens = E.ens, c = curva(ens), b = BASES[ens.base], [n1, n2] = NOMES_CRIT[ens.tipo], { VBB, VBBmax } = ens.criterios;
  const x = c.map((p) => p.base), f = fimDeVida(ens);
  const xmax = Math.max(1e-6, ...x, f ? f.base : 0) * 1.08, ymax = maxF(c.map((p) => p.c1), c.map((p) => p.c2), VBB, VBBmax) * 1.15;
  const series = [serie(x, c.map((p) => p.c1), 0, n1), serie(x, c.map((p) => p.c2), 2, n2)];
  if (VBB > 0) series.push(hlin(0, xmax, VBB, "rgb(0,0,205)", "--", `critério ${n1.split(" ")[0]} ${virg(VBB, 2)} mm`));
  if (VBBmax > 0) series.push(hlin(0, xmax, VBBmax, "rgb(220,0,0)", "--", `critério ${n2.split(" ")[0]} ${virg(VBBmax, 2)} mm`));
  if (f) series.push({ x: [f.base, f.base], y: [0, ymax], cor: "#000", traco: ":", largura: 1.5, rotulo: `fim de vida ${virg(f.base, 2)} ${b.un}` });
  const { c: cv, ctx } = novaFigura(900, 420);
  painelGraf(ctx, { x: 0, y: 0, w: 900, h: 420 }, { xlim: [0, xmax], ylim: [0, ymax], series, legenda: "nw", titulo: `Desgaste de flanco: ${ens.nome}`, xlabel: `${b.rot} [${b.un}]`, ylabel: "VB [mm]" });
  cv.setAttribute("role", "img"); cv.setAttribute("aria-label", `Curva de desgaste VB por ${b.rot}, ${ens.paradas.length} paradas${f ? `, fim de vida em ${virg(f.base, 2)} ${b.un}` : ""}.`);
  return cv;
}

// ---- tela ---------------------------------------------------------------------------------
function render() {
  const ens = E.ens;
  $("ensaioAtivo").hidden = !ens; $("btFecharEnsaio").hidden = !ens; $("btBaixarEnsaio").hidden = !ens;
  $("btNovoEnsaio").hidden = !!ens; $("btAbrirEnsaio").hidden = !!ens; $("btRetomar").hidden = true;
  $("btBaixarEnsaio").classList.toggle("destaque", E.pendente);
  if (!ens) { $("grafEnsaio").replaceChildren(); A.pastaLembrada().then((p) => { if (p && !E.ens) { $("btRetomar").hidden = false; $("btRetomar").textContent = `Retomar da pasta “${p.name}”`; } }); return; }
  const b = BASES[ens.base], [n1, n2] = NOMES_CRIT[ens.tipo];
  $("infoEnsaio").textContent = `${ens.nome} · ${ens.tipo === "multi" ? "multicortante" : "monocortante"} · ${b.rot} [${b.un}] · critérios ${n1.split(" ")[0]} ${fmt(ens.criterios.VBB, 2)} mm e ${n2.split(" ")[0]} ${fmt(ens.criterios.VBBmax, 2)} mm · `
    + (E.pasta ? `pasta “${E.pasta.name}”` : "sem pasta: baixe o arquivo") + ` · gravação ${ens.gravacao}${E.pendente ? " (não gravada em arquivo)" : ""}`;
  $("rotBase").textContent = `${b.rot[0].toUpperCase()}${b.rot.slice(1)} acumulado [${b.un}]`;
  mostrarOrigem();
  const tb = $("tabParadas"); tb.replaceChildren();
  const cab = tb.createTHead().insertRow();
  for (const h of ["Parada", `${b.rot} [${b.un}]`, `${n1} [mm]`, `${n2} [mm]`, ens.tipo === "multi" ? "Dentes" : "Arestas", "Obs."]) { const th = document.createElement("th"); th.textContent = h; cab.appendChild(th); }
  const corpo = tb.createTBody(), K = [ens.criterios.VBB, ens.criterios.VBBmax];
  for (const p of ens.paradas) {
    const r = resumoParada(ens, p), tr = corpo.insertRow();
    [String(p.n), virg(p.base, 3), fmt(r.c1), fmt(r.c2), `${r.arestas}${ens.tipo === "multi" && r.pior ? ` (pior: ${r.pior})` : ""}${p.medidas.every((m) => m.fonte === "digitado") ? " · digitado" : ""}`, p.obs].forEach((t, i) => {
      const td = tr.insertCell(); td.textContent = t;
      if ((i === 2 && K[0] > 0 && r.c1 >= K[0]) || (i === 3 && K[1] > 0 && r.c2 >= K[1])) td.className = "atingido";
    });
  }
  if (!ens.paradas.length) { const td = corpo.insertRow().insertCell(); td.colSpan = 6; td.className = "vazio-lista"; td.textContent = "Nenhuma parada registrada."; }
  $("btDesfazerParada").disabled = !ens.paradas.length; $("btCSVCurva").disabled = !ens.paradas.length;
  const f = fimDeVida(ens), fv = $("fimVida"); fv.replaceChildren();
  if (ens.paradas.length) {
    const d = document.createElement("div"), a = document.createElement("span"), s = document.createElement("strong");
    d.className = "criterio " + (f ? "fim" : "ok");
    a.textContent = f ? `Critério ${NOMES_CRIT[ens.tipo][f.criterio]} atingido; vida interpolada entre as paradas ${f.entre[0]} e ${f.entre[1]}` : "Nenhum critério atingido até a última parada";
    s.textContent = f ? `${virg(f.base, 3)} ${b.un}` : "em curso"; d.append(a, s); fv.appendChild(d);
    $("grafEnsaio").replaceChildren(figuraViva(figura));
  } else $("grafEnsaio").replaceChildren();
}

export function iniciarEnsaio(api) {
  E.api = api;
  $("btNovoEnsaio").addEventListener("click", () => { $("formNovo").hidden = false; $("listaEnsaios").hidden = true; $("ensNome").focus(); });
  $("btCancelarNovo").addEventListener("click", () => { $("formNovo").hidden = true; });
  $("btCriarEnsaio").addEventListener("click", criar);
  $("btAbrirEnsaio").addEventListener("click", abrir);
  $("btRetomar").addEventListener("click", retomar);
  $("btAbrirSel").addEventListener("click", () => { const x = E.lista[Number($("selEnsaio").value)]; if (x) carregar(x.texto, E.pastaLista, x.arquivo); });
  $("arqEnsaio").addEventListener("change", async (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) carregar(await f.text(), null, f.name); });
  $("btFecharEnsaio").addEventListener("click", fechar);
  $("btBaixarEnsaio").addEventListener("click", baixarEnsaio);
  $("btRegistrarParada").addEventListener("click", registrarParada);
  document.querySelectorAll('input[name="origemVB"]').forEach((r) => r.addEventListener("change", mostrarOrigem));
  $("btDesfazerParada").addEventListener("click", desfazerParada);
  $("btCSVCurva").addEventListener("click", () => E.ens && baixar(csvBlob(), `${A.nomeArquivo(E.ens.nome)}_curva.csv`));
  // condicoes de corte: gravadas ao sair do campo
  for (const k of COND_CORTE) $(`cc_${k}`).addEventListener("change", async () => {
    if (!E.ens) return;
    const el = $(`cc_${k}`), txt = el.value.trim();
    E.ens = { ...E.ens, condCorte: condCorte(Object.fromEntries(COND_CORTE.map((c) => [c, numero($(`cc_${c}`).value)]))) };
    const ruim = txt && !(k in E.ens.condCorte);
    if (ruim) el.value = "";
    await gravar();
    if (ruim) msg(`Valor “${txt}” de ${k} não aceito (use um número maior que zero): o campo ficou vazio.`, "aviso");
  });
  // criterios editados no cartao 1 valem para o ensaio aberto (gravados na proxima parada)
  for (const id of ["critVBB", "critVBBmax"]) $(id).addEventListener("input", () => { if (!E.ens) return; E.ens = { ...E.ens, criterios: api.criterios() }; E.pendente = true; A.guardarCopia(E.ens); render(); });
  window.addEventListener("beforeunload", (e) => { if (E.pendente) { e.preventDefault(); e.returnValue = ""; } });
  $("notaGravacao").textContent = A.temPasta
    ? "Cada parada grava o ensaio (.desgaste.json, com a versão anterior em .bak.json), a imagem medida e a curva na pasta escolhida. Uma cópia fica neste navegador para avisar se a pasta aberta tiver um arquivo mais antigo."
    : "Este navegador não grava direto na pasta (só Chrome e Edge gravam). Após cada parada, use “Baixar ensaio” e a imagem medida; para continuar, abra o .json. Uma cópia fica neste navegador e a página avisa antes de fechar com parada não baixada.";
  render();
}
