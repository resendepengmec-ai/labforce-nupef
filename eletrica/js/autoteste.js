// autoteste.js - verificacao do modulo eletrico com sinais sinteticos de resposta
// conhecida (porte de teste_funcoes.sce + FFT, formatos e zip). Roda no navegador
// (manual, secao 6) e no Node (testes/teste_unidades.js).
import { fft, limparCacheFFT, planosGuardados } from "../../comum/js/fft.js";
import { sprintf } from "../../comum/js/formato.js";
import {
  valorRMS, grandezasEletricas, espectroFFT, espectroParFFT, difFase, mediaMovelCiclos,
  percentil, ciclosSincronos, arredondaFs, detectaFs, lerArquivoESP32, rnd, definirAviso,
} from "./nucleo.js";
import { limitesCorrenteIEEE519, limitesTensaoIEEE519, analiseIEEE519 } from "./ieee519.js";
import { analiseIEEE1459 } from "./ieee1459.js";
import { criarZip } from "../../comum/js/saida.js";
import { prepararEnsaio, analisarFaixa, PADRAO, perdaEntreRaias } from "./analise.js";
import { CAB_DIST } from "../../comum/js/distribuicao.js";

export async function autoteste() {
let nOK = 0;
const falhas = [];
const ok = (c, msg) => { if (c) nOK++; else falhas.push(msg); };
const perto = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol * Math.max(Math.abs(b), 1e-300), `${msg}: ${a} != ${b}`);
definirAviso(() => {});

// FFT contra DFT direta (N potencia de 2, primo, composto)
for (const N of [8, 64, 97, 250, 333, 1200]) {
  const x = Float64Array.from({ length: N }, (_, i) => Math.sin(i * 0.37) + 0.3 * Math.cos(i * 1.9) + (i % 7) / 10);
  const X = fft(x);
  let err = 0;
  for (let k = 0; k < N; k++) {
    let r = 0, im = 0;
    for (let n = 0; n < N; n++) { const a = -2 * Math.PI * k * n / N; r += x[n] * Math.cos(a); im += x[n] * Math.sin(a); }
    err = Math.max(err, Math.hypot(X.re[k] - r, X.im[k] - im));
  }
  ok(err < 1e-9 * N, `FFT N=${N} erro ${err}`);
}

// formatos (msprintf)
ok(sprintf("%.6g", 333.3333333) === "333.333", "%g");
ok(sprintf("%.6g", 250) === "250", "%g inteiro");
ok(sprintf("%5.2f|%6.1f|%04d", 3.14159, -2.25, 7) === " 3.14|  -2.2|0007" || sprintf("%5.2f|%6.1f|%04d", 3.14159, -2.25, 7) === " 3.14|  -2.3|0007", "largura");
ok(sprintf("%g", 10) === "10" && sprintf("%g", 1e-5) === "1e-05", "%g exp");
ok(sprintf("%d %%", 2.5) === "3 %", "%d arredonda");

// valorRMS
perto(valorRMS([3, 4, NaN]), Math.sqrt(12.5), 1e-12, "valorRMS"); ok(Number.isNaN(valorRMS([5])), "valorRMS 1 amostra");

// grandezas: trifasico equilibrado, 311 V pico, 10 A pico, 60 graus
const fs = 250, N = 7500, w = 2 * Math.PI * 60, fi = Math.PI / 3;
const sinal = (A, ph, f = (a) => Math.sin(a)) => Float64Array.from({ length: N }, (_, i) => A * f(w * i / fs + ph));
const V = [0, 1, 2].map((k) => sinal(311, -2 * Math.PI * k / 3)), I = [0, 1, 2].map((k) => sinal(10, -2 * Math.PI * k / 3 - fi));
const g = grandezasEletricas(...V, ...I);
perto(g.Pt, 3 * 311 * 10 / 2 * Math.cos(fi), 1e-3, "Pt"); perto(g.FP, 0.5, 1e-3, "FP"); perto(g.Fi, 60, 1e-3, "Fi");

// espectroFFT: frequencia fora da raia, amplitude, defasagem
const x = Float64Array.from({ length: N }, (_, i) => 311 * Math.sin(2 * Math.PI * 60.023 * i / fs));
const y = Float64Array.from({ length: N }, (_, i) => 10 * Math.sin(2 * Math.PI * 60.023 * i / fs - fi));
const ev = espectroFFT(x, fs, 60), ei = espectroFFT(y, fs, 60, ev.k);
perto(ev.f1, 60.023, 1e-5, "f1"); perto(ev.A1, 311, 1e-3, "A1"); perto(difFase(ev.ph1, ei.ph1), 60, 1e-3, "fase");
// V e I numa FFT so: mesmo resultado das duas FFTs separadas
{
  const [pv, pi] = espectroParFFT(x, y, fs, 60);
  let dA = 0; for (let i = 0; i < pv.A.length; i++) dA = Math.max(dA, Math.abs(pv.A[i] - ev.A[i]) / 311, Math.abs(pi.A[i] - ei.A[i]) / 10);
  ok(dA < 1e-12 && pv.k === ev.k && pi.k === ei.k && Math.abs(pi.ph1 - ei.ph1) < 1e-9 && Math.abs(pi.A1 - ei.A1) < 1e-9, `espectroParFFT = espectroFFT (dif ${dA})`);
}

// media movel de 30 ciclos anula o ripple de 120 Hz
const p = Float64Array.from({ length: N }, (_, i) => 500 + 300 * Math.cos(2 * w * i / fs));
const pm = mediaMovelCiclos(p, fs, 60, 6);
ok(pm.slice(100, N - 100).every((v) => Math.abs(v - 500) < 1e-9), "media movel");

// indices, percentil, limites
perto(percentil(Array.from({ length: 100 }, (_, i) => i + 1), 99), 99.01, 1e-9, "percentil");
const L = limitesCorrenteIEEE519([2, 5, 8, 11, 23, 35], 10);
ok(L.limI.join() === "2,4,4,2,0.6,0.3" && L.limTDD === 5, "limites corrente");
ok(limitesTensaoIEEE519(380).limVh === 5 && limitesTensaoIEEE519(380).limTHD === 8, "limites tensao");

// taxas: janelas sincronas e arredondamento
ok(ciclosSincronos(250, 60, 12).Nw === 50 && ciclosSincronos(1e6 / 3000, 60, 12).m === 9, "ciclosSincronos");
for (const [b, fsE] of [[250.4, 250], [799.1, 800], [1002, 1000], [333.1, 1e6 / 3000], [1005.2, 1005], [6401, 6400]]) {
  perto(arredondaFs(b, 0.003).fs, fsE, 1e-9, `arredondaFs ${b}`);
}
// deteccao em sinal sintetico a 800 Hz, rede 60,02 Hz
const s800 = Float64Array.from({ length: 800 * 30 }, (_, i) => Math.sin(2 * Math.PI * 60.02 * i / 800));
const d8 = detectaFs(s800, 60); ok(d8.fs === 800 && d8.varFs < 0.5, "detectaFs 800");

// IEEE 519 a 7680 Hz: uma ordem por grupo, decisao direta
const fs2 = 7680, N2 = 6 * fs2, a2 = (i) => 2 * Math.PI * 60 * i / fs2;
const V2 = [0, 1, 2].map(() => Float64Array.from({ length: N2 }, (_, i) => 311 * Math.sin(a2(i))));
const I2 = [0, 1, 2].map(() => Float64Array.from({ length: N2 }, (_, i) => 2 * Math.SQRT2 * (Math.sin(a2(i)) + 0.04 * Math.sin(5 * a2(i)) + 0.05 * Math.sin(13 * a2(i)))));
const q2 = analiseIEEE519(V2, I2, fs2, 60, 60, 10, NaN);
ok(q2.grupos.length === 49 && q2.stI[3] === "ATENDE" && q2.stI[11] === "EXCEDE", "IEEE 519 7680 Hz");

// IEEE 1459: carga equilibrada, PF = 0,5 e In = 0
const r = analiseIEEE1459(V, I, fs, 60, 60);
perto(r.tot.P, 3 * 311 * 10 / 2 * 0.5, 1e-6, "1459 P"); perto(r.tot.PF, 0.5, 1e-6, "1459 PF");
ok(r.tot.In < 1e-6 && r.tot.FDv < 1e-6, "1459 In e V-/V+");

// leitura: cabecalho de texto, tab, ponto e virgula
const m = lerArquivoESP32("ESP32 ensaio\nVa Vb Vc Ia Ib Ic\n1\t2\t3\t4\t5\t6\r\n7;8;9;10;11;12\n");
ok(m.cols[0].length === 2 && m.cols[5][1] === 12 && m.ignoradas === 2, "leitura");
// virgula decimal com tab; separador no inicio da linha nao desloca os canais; CSV com virgula
const m2 = lerArquivoESP32("2046,5\t1781,5\t2311\t2025\t2103\t2177\n;1;2;3;4;5;6\n1,2,3,4,5,6\n");
ok(m2.cols[0].length === 3 && m2.cols[0][0] === 2046.5 && m2.cols[1][0] === 1781.5 && m2.cols[5][0] === 2177, "leitura: virgula decimal com tab");
ok(m2.cols[0][1] === 1 && m2.cols[5][1] === 6 && m2.cols[5][2] === 6, "leitura: ';' no inicio e CSV com virgula");
// ultima linha sem quebra de linha (gravacao interrompida) e descartada
const m3 = lerArquivoESP32("1\t2\t3\t4\t5\t6\n7\t8\t9\t10\t11\t2043\n7\t8\t9\t10\t11\t20");
ok(m3.cols[5].length === 2 && m3.cols[5][1] === 2043 && m3.cortada && !m2.cortada, "leitura: ultima linha cortada descartada");

// cache da FFT: planos grandes nao se acumulam (cada faixa tem um N diferente)
limparCacheFFT();
for (const n of [70001, 70002, 70003]) fft(new Float64Array(n));
ok(planosGuardados() === 1,`cache da FFT limitado: ${planosGuardados()} planos`);
{ const X = fft(Float64Array.from({ length: 70001 }, (_, i) => Math.cos(2 * Math.PI * 7 * i / 70001)));
  perto(X.re[7], 70001 / 2, 1e-9, "FFT grande correta apos troca de plano"); }
ok(rnd(-2.5) === -3 && rnd(2.5) === 3, "round do Scilab");

// zip (fallback): assinatura e diretorio central
const z = await criarZip([{ nome: "a/b.txt", dados: new TextEncoder().encode("abc") }]);
const zb = new Uint8Array(await z.arrayBuffer());
ok(zb[0] === 0x50 && zb[1] === 0x4b && zb.length > 100, "zip");

// ensaio completo sintetico (contagens do ADC, como o ESP32): 800 Hz, 40 s,
// 220 V e 5 A rms por fase, 60 graus, 4 % de 5o harmonico na corrente -> P = 1650 W
{
  const fs8 = 800, n8 = fs8 * 40, cV = (3.3 / 4096) * 996, cI = (3.3 / 4096) * 78.1;
  const lin = [];
  for (let i = 0; i < n8; i++) {
    const a = 2 * Math.PI * 60.02 * i / fs8, c = [];
    for (let k = 0; k < 3; k++) c.push(Math.round(Math.SQRT2 * 220 * Math.sin(a - 2 * Math.PI * k / 3) / (cV * PADRAO.kV[k]) + 2048));
    for (let k = 0; k < 3; k++) { const b = a - 2 * Math.PI * k / 3 - Math.PI / 3;
      c.push(Math.round(Math.SQRT2 * 5 * (Math.sin(b) + 0.04 * Math.sin(5 * b)) / (cI * PADRAO.kI[k]) + 2100)); }
    lin.push(c.join("\t"));
  }
  const log = [], E = prepararEnsaio(lin.join("\n"), "S800", PADRAO, log);
  ok(E.fs === 800 && E.varFs < 0.5, "ensaio sintetico: fs detectada = 800 Hz");
  const r = analisarFaixa(E, 4000, 28000, "S800", PADRAO, { fft: true, ieee519: true, ieee1459: true }, log);
  perto(r.g.Pt, 1650, 0.01, "ensaio sintetico: Pt = 1650 W");
  perto(r.g.FP, 0.5, 0.01, "ensaio sintetico: FP = 0,5");
  perto(r.f1, 60.02, 1e-3, "ensaio sintetico: f1 = 60,02 Hz");
  perto(r.r59.tot.PF, 0.5, 0.01, "ensaio sintetico: PF (IEEE 1459) = 0,5");
  ok(r.q.stTDD === "ATENDE", "ensaio sintetico: TDD atende");
  ok(Math.abs(r.Pciclo.length - 1800) <= 1, `potencia por ciclo: 1800 ciclos em 30 s (${r.Pciclo.length})`);
  perto(r.Pciclo.reduce((a, v) => a + v, 0) / r.Pciclo.length, r.g.Pt, 1e-3, "potencia por ciclo: media = Pt");
  ok(r.dist?.recomendada && r.linhaDist.split(";").length === CAB_DIST.split(";").length, "distribuicao da potencia: linha completa no CSV");
  ok(log.some((l) => /distribuicao da potencia ativa por ciclo/.test(l)), "distribuicao da potencia no relatorio");
  ok(!log.some((l) => /entre raias|atraso entre canais/.test(l)), "ensaio sintetico: sem avisos de raia nem de atraso");
  const log2 = [];
  analisarFaixa(E, 4000, 12000, "S800b", { ...PADRAO, atrasoCanal: [0, 0, 0, 2e-4, 2e-4, 2e-4] }, { ieee1459: true }, log2);
  ok(log2.some((l) => /atraso entre canais/.test(l)), "aviso do atraso entre canais");
}

// perda entre raias (metodo v5.3.3): 25a ordem -36 % a 60,1 Hz; abaixo de 10 % a 60,02 Hz
{
  const a = perdaEntreRaias(60.1, 60, 0.2), b = perdaEntreRaias(60.02, 60, 0.2);
  perto(a.perda, 1 - 2 / Math.PI, 1e-9, "perda entre raias a 60,1 Hz"); ok(a.h === 25, "ordem da maior perda a 60,1 Hz");
  ok(b.perda < 0.1 && perdaEntreRaias(60, 60, 0.2).perda === 0, "sem aviso a 60,02 Hz e a 60 Hz");
}

return { nOK, falhas };
}
