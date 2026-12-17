// captura.js - AudioWorklet do SAQUES: copia as amostras da entrada USB (canal 0) em blocos
// de 8192 e envia para a pagina. Nao processa nada: o fluxo nao e audio, e qualquer
// ganho, mistura ou reamostragem destruiria os quadros.
class CapturaSaques extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(8192); this.n = 0; }
  process(entradas) {
    const ch = entradas[0] && entradas[0][0];
    if (ch) {
      let i = 0;
      while (i < ch.length) {
        const k = Math.min(ch.length - i, this.buf.length - this.n);
        this.buf.set(ch.subarray(i, i + k), this.n); this.n += k; i += k;
        if (this.n === this.buf.length) { this.port.postMessage(this.buf, [this.buf.buffer]); this.buf = new Float32Array(8192); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor("saques-captura", CapturaSaques);
