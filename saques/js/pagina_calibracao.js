// pagina_calibracao.js - pagina de calibracao dos sensores (mesmo fluxo da aba Calibracao do SAQUES de mesa)
import { lerCNF } from "./nucleo.js";
import { temCaptura, ehSaques, abrirEntrada, liberar, criarCaptura } from "./aquisicao.js";
import * as CB from "./calibrar.js";

const $ = (id) => document.getElementById(id);
const CHAVE_CNF = "saques-cnf-v1", CAPTURA_S = 2;
const virg = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d).replace(".", ",") : "—");
const coef = (x) => (Number.isFinite(x) ? String(Number(x.toPrecision(6))).replace(".", ",") : "—");

let base = { texto: "", nome: "" }, cal = null, fluxo = null, cap = null, relogio = null, ajuste = null;
const pontos = {}, calibrados = [], registros = [];

const canal = () => `${$("grandeza").value}${$("fonte").value}`;
const g = () => $("grandeza").value;

function usarTexto(texto, nome) {
  const r = lerCNF(texto);
  if (!r.lidas) { $("calAtual").textContent = `${nome}: nenhuma chave de calibração reconhecida.`; return false; }
  base = { texto, nome }; cal = r.v;
  $("calAtual").textContent = `Partindo de: ${nome} (${r.lidas} valores).`;
  preencher(); return true;
}
async function calPadrao() {
  try {
    const r = await fetch(new URL("../calibracao/SAPV4.CNF", import.meta.url));
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    usarTexto(new TextDecoder("windows-1252").decode(await r.arrayBuffer()), "SAPV4.CNF do NUPEF");
  } catch (e) { $("calAtual").textContent = `Calibração do NUPEF indisponível (${e.message}). Carregue o SAPV4.CNF da maleta.`; }
}

// ------------------------------------------------------------ USB -----
async function autorizar(deviceId) {
  if (!temCaptura) return;
  $("estadoUsb").textContent = "Aguardando a sua autorização no aviso do navegador…";
  try {
    pararLeitura(); liberar(fluxo); fluxo = null;
    const r = await abrirEntrada(deviceId);
    fluxo = r.fluxo;
    const atual = fluxo.getAudioTracks()[0], s = $("disp");
    s.replaceChildren();
    r.entradas.forEach((d, k) => s.add(new Option(`${ehSaques(d.label) ? "★ " : ""}${d.label || `Entrada ${k + 1}`}`, d.deviceId)));
    s.value = atual.getSettings().deviceId || ""; $("blocoDisp").hidden = false;
    const ok = ehSaques(atual.label);
    $("estadoUsb").textContent = `Acesso autorizado: ${(atual.label || "entrada de áudio").replace(/\.+$/, "")}.` + (ok ? "" : " Esta entrada não parece ser o SAQUES (“IMC ENG. SAPV4.”).");
    $("estadoUsb").className = ok ? "ok" : "aviso";
    $("btLer").disabled = false;
  } catch (e) {
    $("estadoUsb").textContent = e.name === "NotAllowedError" ? "Acesso negado. Permita o microfone para este site no cadeado da barra de endereço e tente de novo."
      : e.name === "NotReadableError" ? "O dispositivo está em uso por outro programa. Feche-o e tente de novo." : `Não foi possível abrir a entrada: ${e.message}`;
    $("estadoUsb").className = "aviso";
  }
}
async function iniciarLeitura() {
  if (!fluxo || cap?.estado.rodando || !cal) return;
  try { cap = await criarCaptura(fluxo, cal, { maxSeg: 3600, manter: 3 * CB.FS * CB.PALAVRAS, aoFim: fimLeitura }); }
  catch (e) { $("estadoUsb").textContent = `Não foi possível iniciar a leitura: ${e.message}`; return; }
  await cap.iniciar();
  $("btLer").disabled = true; $("btPararLer").disabled = false; $("disp").disabled = true;
  relogio = setInterval(atualizarLeitura, 500);
}
function pararLeitura() { cap?.parar("parada pelo usuário"); }
function fimLeitura(motivo) {
  clearInterval(relogio); relogio = null;
  $("btLer").disabled = !fluxo; $("btPararLer").disabled = true; $("disp").disabled = false; $("btConfirmar").disabled = true;
  leitura([["Leitura", `parada${motivo ? ` (${motivo})` : ""}`]]);
}
// Ultimos quadros brutos alinhados (Int16Array n*8) ou null
function quadros(seg) {
  if (!cap?.estado.rodando || !cap.aoVivo(1)) return null;
  const E = cap.estado, w = cap.recentes(seg * CB.FS * CB.PALAVRAS + CB.PALAVRAS), p0 = E.total - w.length;
  const d = ((E.fase - p0) % CB.PALAVRAS + CB.PALAVRAS) % CB.PALAVRAS, n = Math.floor((w.length - d) / CB.PALAVRAS);
  return w.subarray(d, d + n * CB.PALAVRAS);
}
function leitura(linhas) {
  $("leitura").replaceChildren(...linhas.flatMap(([a, b, cls]) => { const dt = document.createElement("dt"), dd = document.createElement("dd"); dt.textContent = a; dd.textContent = b; if (cls) dd.className = cls; return [dt, dd]; }));
}
function atualizarLeitura() {
  const q = quadros(CAPTURA_S);
  const cheio = q && q.length >= CAPTURA_S * CB.FS * CB.PALAVRAS * 0.9;
  $("btConfirmar").disabled = !cheio;
  if (!q || !q.length) { leitura([["Leitura", "procurando o início dos quadros…", "ruim"]]); return; }
  const m = CB.medir(q, canal()), a = cal[`Angular${canal()}`], b = cal[`Linear${canal()}`], un = CB.GRANDEZAS[g()][1];
  const l = [["Média do bruto", virg(m.media, 1)]];
  if (CB.GRANDEZAS[g()][2] === "ca") {
    const f = Number.isFinite(m.freq) && m.freq >= CB.FREQ_CA[0] && m.freq <= CB.FREQ_CA[1];
    l.push(["RMS do bruto", virg(m.rms_ca, 1)], ["Frequência", `${virg(m.freq, 1)} Hz`, f ? "bom" : "ruim"], ["Pela calibração atual", `${virg(Math.abs(a) * m.rms_ca, 1)} ${un} RMS`]);
  } else {
    l.push(["Mín. / máx. do bruto", `${virg(m.minimo, 0)} / ${virg(m.maximo, 0)}`, g() === "Va" && m.maximo >= 255 ? "ruim" : ""], ["Pela calibração atual", `${virg(m.media * a + b, 3)} ${un}`]);
  }
  if (!cheio) l.push(["Dados", "acumulando 2 s…"]);
  leitura(l);
}

// ------------------------------------------------------------ pontos -----
function trocar() {
  const [nome, un, tipo, texto] = CB.GRANDEZAS[g()];
  let extra = tipo === "ca" ? " A referência é o valor eficaz (RMS); a frequência medida aparece na leitura." : " Espere o valor estabilizar antes de confirmar.";
  if (g() === "Vz") extra += " A calibração da vazão é linear (desliga o polinômio do sensor, se houver).";
  if (g() === "Va") extra += " O bruto da velocidade vai de 0 a 255: evite valores no limite.";
  $("instrucao").textContent = `${nome}, entrada ${$("fonte").value}. ${texto} Digite o valor e clique em Confirmar ponto. São precisos pelo menos ${CB.MIN_PONTOS} pontos, bem afastados e cobrindo a faixa de uso.${extra}`;
  $("unidade").textContent = `(${un})`;
  $("blocoInverter").hidden = tipo !== "ca";
  preencher();
}
function confirmar(ev) {
  ev.preventDefault();
  $("erroPonto").textContent = "";
  const ref = Number($("ref").value.trim().replace(",", "."));
  if (!$("ref").value.trim() || !Number.isFinite(ref)) { $("erroPonto").textContent = "Digite o valor de referência medido."; $("ref").focus(); return; }
  const q = quadros(CAPTURA_S);
  if (!q || q.length < CAPTURA_S * CB.FS * CB.PALAVRAS * 0.9) { $("erroPonto").textContent = "Ainda não há 2 s de dados. Aguarde e confirme de novo."; return; }
  const m = CB.medir(q, canal());
  (pontos[canal()] ||= []).push({ ref, media: m.media, rms_ca: m.rms_ca, freq: m.freq, n: m.n });
  $("ref").value = ""; $("ref").focus();
  preencher();
}
function remover(k) { pontos[canal()].splice(k, 1); preencher(); }

function preencher() {
  if (!cal) return;
  const c = canal(), lst = pontos[c] || [], un = CB.GRANDEZAS[g()][1];
  let erro = ""; ajuste = null;
  if (lst.length >= CB.MIN_PONTOS) {
    try { ajuste = CB.ajustar(c, lst, cal[`Angular${c}`] * ($("inverter").checked ? -1 : 1)); } catch (e) { erro = e.message; }
  }
  const t = $("tabPontos"); t.replaceChildren();
  if (lst.length) {
    const cab = t.createTHead().insertRow();
    for (const h of ["Ponto", `Referência [${un}]`, "Média do bruto", "RMS do bruto", "Freq. [Hz]", `Calculado [${un}]`, `Resíduo [${un}]`, ""]) { const th = document.createElement("th"); th.textContent = h; cab.appendChild(th); }
    const corpo = t.createTBody();
    lst.forEach((p, k) => {
      const r = ajuste ? ajuste.residuos[k] : NaN, tr = corpo.insertRow();
      for (const v of [String(k + 1), virg(p.ref, 3), virg(p.media, 1), virg(p.rms_ca, 1), virg(p.freq, 1), virg(p.ref + r, 3), virg(r, 3)]) tr.insertCell().textContent = v;
      const bt = document.createElement("button"); bt.type = "button"; bt.className = "sec"; bt.textContent = "Remover";
      bt.setAttribute("aria-label", `Remover o ponto ${k + 1}`); bt.addEventListener("click", () => remover(k)); tr.insertCell().appendChild(bt);
    });
  }
  const res = $("resultado"); res.replaceChildren();
  const p = document.createElement("p"), a0 = cal[`Angular${c}`], b0 = cal[`Linear${c}`];
  if (ajuste) {
    p.textContent = `Ajuste de ${c}: Angular ${coef(a0)} → ${coef(ajuste.angular)}; Linear ${coef(b0)} → ${coef(ajuste.linear)}; R² ${virg(ajuste.r2, 6)}; resíduo máximo ${virg(CB.residuoMax(ajuste), 3)} ${un}.`;
    p.className = "ok"; res.appendChild(p);
    for (const a of [...ajuste.avisos, ...CB.coeficientes(c, ajuste, cal).avisos]) { const x = document.createElement("p"); x.className = "aviso"; x.textContent = a; res.appendChild(x); }
  } else {
    p.textContent = erro || `Atual: Angular${c} = ${coef(a0)}, Linear${c} = ${coef(b0)}. ${lst.length} de ${CB.MIN_PONTOS} pontos confirmados.`;
    p.className = erro ? "erro" : "nota"; res.appendChild(p);
  }
  $("btAplicar").disabled = !ajuste;
}

// Aplica o ajuste ao texto do CNF (em memoria); o arquivo sai por download
function aplicar() {
  if (!ajuste) return;
  const c = canal(), lst = pontos[c], agora = new Date(), { novos } = CB.coeficientes(c, ajuste, cal);
  const anterior = [cal[`Angular${c}`], cal[`Linear${c}`]];
  const texto = CB.gravarCNF(base.texto, novos, CB.comentario(c, lst, ajuste, agora));
  registros.push({ nome: `calibracao_${c}_${carimbo(agora)}.csv`, texto: CB.registroCSV(c, lst, ajuste, anterior, agora) });
  if (!calibrados.includes(c)) calibrados.push(c);
  pontos[c] = [];
  usarTexto(texto, `${base.nome.replace(/ \(calibrado.*$/, "")} (calibrado: ${calibrados.join(", ")})`);
  $("estadoArq").textContent = `Canais calibrados nesta sessão: ${calibrados.join(", ")}. Baixe o arquivo antes de fechar a página.`;
  $("btBaixarCnf").disabled = false; $("btUsarCnf").disabled = false;
  const reg = $("registro"); reg.replaceChildren(document.createTextNode("Registro dos pontos: "));
  registros.forEach((r, k) => { const a = document.createElement("a"); a.href = "#"; a.textContent = r.nome; a.addEventListener("click", (e) => { e.preventDefault(); baixar(r.nome, latin1(r.texto), "text/csv"); }); if (k) reg.append(", "); reg.appendChild(a); });
  const ok = document.createElement("p"); ok.className = "ok"; ok.textContent = `${c} aplicado ao SAPV4.CNF.`;
  $("resultado").replaceChildren(ok);
}
const z = (n) => String(n).padStart(2, "0");
const carimbo = (d) => `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
function latin1(t) { const b = new Uint8Array(t.length); for (let k = 0; k < t.length; k++) { const c = t.charCodeAt(k); b[k] = c < 256 ? c : 63; } return b; }
function baixar(nome, bytes, tipo) {
  const url = URL.createObjectURL(new Blob([bytes], { type: tipo })), a = document.createElement("a");
  a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function usarNaAnalise() {
  try {
    localStorage.setItem(CHAVE_CNF, JSON.stringify({ texto: base.texto, nome: `SAPV4.CNF calibrado em ${new Date().toLocaleDateString("pt-BR")}` }));
    $("estadoArq").textContent = `Canais calibrados: ${calibrados.join(", ")}. A análise deste navegador passa a usar este arquivo (aba Aquisição pela USB).`;
  } catch { $("estadoArq").textContent = "Este navegador não deixou guardar a calibração: baixe o arquivo e carregue-o na análise."; }
}

// ------------------------------------------------------------ inicio -----
function iniciar() {
  if (!temCaptura) {
    $("semUsb").textContent = globalThis.isSecureContext === false ? "A leitura pela USB só funciona em página segura (https ou localhost)."
      : "Este navegador não oferece a captura necessária. Use o Chrome ou o Edge no computador.";
    $("semUsb").hidden = false; $("btAutorizar").disabled = true;
  }
  let salvo = {}; try { salvo = JSON.parse(localStorage.getItem(CHAVE_CNF)) || {}; } catch { /* sem armazenamento */ }
  if (salvo.texto) usarTexto(salvo.texto, salvo.nome || "SAPV4.CNF guardado neste navegador"); else calPadrao();
  $("arqCnf").addEventListener("change", async () => {
    const f = $("arqCnf").files[0]; if (!f) return;
    usarTexto(new TextDecoder("windows-1252").decode(new Uint8Array(await f.arrayBuffer())), f.name); $("arqCnf").value = "";
  });
  $("btCalPadrao").addEventListener("click", calPadrao);
  $("btAutorizar").addEventListener("click", () => autorizar());
  $("disp").addEventListener("change", () => autorizar($("disp").value));
  $("btLer").addEventListener("click", iniciarLeitura);
  $("btPararLer").addEventListener("click", pararLeitura);
  $("grandeza").addEventListener("change", trocar);
  $("fonte").addEventListener("change", trocar);
  $("inverter").addEventListener("change", preencher);
  $("formPonto").addEventListener("submit", confirmar);
  $("btLimpar").addEventListener("click", () => { pontos[canal()] = []; preencher(); });
  $("btAplicar").addEventListener("click", aplicar);
  $("btBaixarCnf").addEventListener("click", () => baixar("SAPV4.CNF", latin1(base.texto), "text/plain"));
  $("btUsarCnf").addEventListener("click", usarNaAnalise);
  window.addEventListener("beforeunload", (e) => { if (calibrados.length) e.preventDefault(); });
  trocar();
}
iniciar();
