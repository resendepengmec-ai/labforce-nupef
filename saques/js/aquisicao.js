// aquisicao.js - aquisicao do hardware SAQUES pela USB, no navegador.
// O hardware e visto pelo sistema como uma entrada de audio USB ("IMC ENG. SAPV4."). O navegador
// so entrega essa entrada depois que o usuario autoriza o acesso (pedido de permissao do
// microfone). WebUSB nao serve: o Chrome bloqueia interfaces de audio USB.
// Cuidados para nao corromper os quadros: sem cancelamento de eco, supressao de ruido e
// controle de ganho; AudioContext na mesma taxa da entrada (sem reamostragem); so o canal 0.
import { PALAVRAS, alinhamento, decodificar, CANAIS, FS } from "./nucleo.js";

export const temCaptura = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia
  && typeof AudioWorkletNode !== "undefined" && globalThis.isSecureContext !== false;
export const ehSaques = (rotulo) => /imc\s*eng|sap\s*v?4|saques/i.test(rotulo || "");

const RESTRICOES = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 } };

// Pede a autorizacao (ou abre o dispositivo escolhido). Devolve o fluxo e a lista de entradas.
export async function abrirEntrada(deviceId) {
  const audio = { ...RESTRICOES, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) };
  let fluxo = await navigator.mediaDevices.getUserMedia({ audio, video: false });
  const entradas = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
  // sem escolha: se a entrada aberta nao e o SAQUES e ele aparece na lista, troca por ele
  if (!deviceId) {
    const atual = fluxo.getAudioTracks()[0]?.getSettings().deviceId, alvo = entradas.find((d) => ehSaques(d.label));
    if (alvo && alvo.deviceId !== atual) {
      fluxo.getTracks().forEach((t) => t.stop());
      fluxo = await navigator.mediaDevices.getUserMedia({ audio: { ...RESTRICOES, deviceId: { exact: alvo.deviceId } }, video: false });
    }
  }
  return { fluxo, entradas };
}

export function liberar(fluxo) { fluxo?.getTracks().forEach((t) => t.stop()); }

// Captura de um fluxo ja autorizado. cal: calibracao; maxSeg: limite de duracao.
// eventos: [{p, fase}] - a partir da palavra p, os quadros comecam em palavras com p % 8 == fase.
// manter: guarda so as ultimas `manter` palavras (calibracao: leitura longa sem acumular memoria)
export async function criarCaptura(fluxo, cal, { maxSeg = 60, aoFim, manter = 0 } = {}) {
  const trilha = fluxo.getAudioTracks()[0], ajustes = trilha.getSettings();
  let ctx;
  try { ctx = new AudioContext(ajustes.sampleRate ? { sampleRate: ajustes.sampleRate } : {}); }
  catch { ctx = new AudioContext(); }
  await ctx.audioWorklet.addModule(new URL("./captura.js", import.meta.url));
  const fonte = ctx.createMediaStreamSource(fluxo);
  const no = new AudioWorkletNode(ctx, "saques-captura", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
  const mudo = ctx.createGain(); mudo.gain.value = 0;
  const blocos = [], limite = Math.round(maxSeg * FS * PALAVRAS * 1.3);   // folga: a taxa real pode passar de 5000 quadros/s
  const E = {
    total: 0, t0: 0, rodando: false, eventos: [], fase: null, conf: 0, realinhamentos: 0, fim: "",
    taxaEntrada: ajustes.sampleRate || null, taxaContexto: ctx.sampleRate, rotulo: trilha.label,
  };
  let ultimo = new Int16Array(0);
  no.port.onmessage = ({ data }) => {
    if (!E.rodando) return;
    const w = new Int16Array(data.length);
    for (let k = 0; k < data.length; k++) { const v = Math.round(data[k] * 32768); w[k] = v > 32767 ? 32767 : v < -32768 ? -32768 : v; }
    blocos.push(w); E.total += w.length; ultimo = w;
    if (manter) { let k = 0; for (const b of blocos) k += b.length; while (blocos.length > 1 && k - blocos[0].length >= manter) k -= blocos.shift().length; }
    if (E.total >= limite) parar(`limite de ${maxSeg} s atingido`);
  };
  trilha.onended = () => parar("o dispositivo foi desconectado ou a permissão foi retirada");

  // palavras mais recentes (ate n), para o alinhamento e a tela ao vivo
  function recentes(n) {
    const out = new Int16Array(Math.min(n, E.total)); let k = out.length;
    for (let j = blocos.length - 1; j >= 0 && k > 0; j--) { const b = blocos[j], m = Math.min(k, b.length); out.set(b.subarray(b.length - m), k - m); k -= m; }
    return out;
  }
  // Confere o alinhamento nas ultimas 8000 palavras (0,2 s): uma palavra perdida desloca os quadros
  function conferir() {
    const w = recentes(8000);
    if (w.length < 1600) return null;
    const a = alinhamento(w, cal), p0 = E.total - w.length, fase = (p0 + a.desloc) % PALAVRAS;
    E.conf = a.conf;
    if (a.conf >= 0.3 && fase !== E.fase) {
      if (E.fase !== null) E.realinhamentos++;
      E.eventos.push({ p: E.fase === null ? 0 : p0, fase }); E.fase = fase;
    }
    return { w, p0 };
  }
  // Ultimos quadros decodificados (tela ao vivo) e bateria
  function aoVivo(nQuadros = 1000) {
    const r = conferir();
    if (!r || E.fase === null) return null;
    const { w, p0 } = r, ini = Math.max(0, w.length - nQuadros * PALAVRAS - PALAVRAS), desloc = ((E.fase - (p0 + ini)) % PALAVRAS + PALAVRAS) % PALAVRAS;
    const d = decodificar(w, cal, desloc, ini);
    let baixos = 0; for (let q = 0; q < d.n; q++) if (w[ini + desloc + q * PALAVRAS + 7] & 0x3f) baixos++;
    return { ...d, integridade: d.n ? 1 - baixos / d.n : 0 };
  }
  const iniciar = async () => {
    await ctx.resume();
    fonte.connect(no).connect(mudo).connect(ctx.destination);
    E.rodando = true; E.t0 = performance.now();
  };
  function parar(motivo = "") {
    if (!E.rodando) return;
    E.rodando = false; E.fim = motivo; E.dur = (performance.now() - E.t0) / 1000;
    try { fonte.disconnect(); no.disconnect(); } catch { /* ja desconectado */ }
    ctx.close();
    if (aoFim) aoFim(motivo);
  }
  // Palavras de toda a captura e sinais decodificados por trechos (cada trecho com a sua fase)
  function resultado() {
    const w = new Int16Array(E.total); let k = 0;
    for (const b of blocos) { w.set(b, k); k += b.length; }
    if (E.fase === null) { const a = alinhamento(w, cal, 0, Math.min(w.length, 80000)); E.eventos = [{ p: 0, fase: a.desloc }]; E.conf = a.conf; }
    const partes = E.eventos.map((ev, j) => {
      const fim = j + 1 < E.eventos.length ? E.eventos[j + 1].p : w.length, desloc = ((ev.fase - ev.p) % PALAVRAS + PALAVRAS) % PALAVRAS;
      return decodificar(w, cal, desloc, ev.p, fim);
    });
    const n = partes.reduce((s, d) => s + d.n, 0), sig = {}, bat = new Uint8Array(n);
    for (const c of CANAIS) sig[c] = new Float32Array(n);
    let o = 0; for (const d of partes) { for (const c of CANAIS) sig[c].set(d.sig[c], o); bat.set(d.bat, o); o += d.n; }
    return { palavras: w, sig, bat, n };
  }
  const taxa = () => (E.rodando ? E.total / PALAVRAS / ((performance.now() - E.t0) / 1000) : E.total / PALAVRAS / (E.dur || 1));
  return { estado: E, iniciar, parar, aoVivo, resultado, taxa, recentes, get ultimo() { return ultimo; } };
}
