// teste_saques.js - roda o autoteste do modulo SAQUES e compara o nucleo JS com as referencias
// do pacote Python (testes/referencias.json) nos ensaios de exemplo.
import { readFileSync } from "node:fs";
import { autoteste } from "../js/autoteste.js";
import { lerAQI, lerAQM, lerCNF, decodificar, alinhamento, histogramas, mediasJanela, cordoes } from "../js/nucleo.js";
import * as CB from "../js/calibrar.js";
import { prepararEnsaio, analisarFaixa, PADRAO } from "../js/analise.js";

const aqui = (p) => new URL(p, import.meta.url);
const r = await autoteste();
const R = JSON.parse(readFileSync(aqui("referencias.json"), "utf8"));
let nOK = r.nOK;
const falhas = [...r.falhas], ok = (c, msg) => { if (c) nOK++; else falhas.push(msg); };
const perto = (a, b, tol, msg) => { if (b === null) return; ok(Math.abs(a - b) <= tol * Math.max(Math.abs(b), 1e-6), `${msg}: ${a} != ${b}`); };
const TOL = 1e-9;

for (const [nome, ref] of Object.entries(R.aqi)) {
  const A = lerAQI(readFileSync(aqui(`../exemplos/${nome}`)));
  ok(A.N === ref.N, `${nome}: N`);
  ok(JSON.stringify(A.info.fonte1) === JSON.stringify(ref.info.fonte1), `${nome}: informacoes`);
  for (const [c, v] of Object.entries(ref.amostras)) perto(A.sig[c][A.N - 1], v[3], 1e-7, `${nome}: ultima amostra de ${c}`);
  for (const [f, F] of Object.entries(ref.fontes)) {
    const h = histogramas(A.sig["U" + f], A.sig["I" + f]), tag = `${nome} fonte ${f}`;
    for (const [k, kr] of [["Um", "Um"], ["Ue", "Ue"], ["Im", "Im"], ["Ie", "Ie"], ["P", "P"], ["uLim", "u_thr"], ["uAlto", "u_high"], ["iLim", "i_thr"]]) perto(h.geral[k], F.geral[kr], TOL, `${tag}: ${k}`);
    for (const [k, v] of Object.entries(F.hist)) { ok(h[k].n === v.n, `${tag}: n de ${k} (${h[k].n} != ${v.n})`); perto(h[k].media, v.media, TOL, `${tag}: media de ${k}`); perto(h[k].dp, v.dp, 1e-7, `${tag}: DP de ${k}`); }
    const m = mediasJanela(A.sig, Number(f), 1, 20);
    ok(m.t.length === F.nMedias, `${tag}: numero de medias`);
    for (const [k, v] of Object.entries(F.medias1s)) v.forEach((x, j) => perto(m[k][j], x, TOL, `${tag}: ${k}[${j}]`));
    cordoes(m, 20).slice(0, F.cordoes.length).forEach((c, j) => { for (const k of ["Im", "Um", "P", "tsa", "Qm", "E_kJ"]) perto(c[k], F.cordoes[j][k], TOL, `${tag}: cordao ${j + 1} ${k}`); });
  }
}
for (const [nome, ref] of Object.entries(R.aqm)) {
  const M = lerAQM(readFileSync(aqui(`../exemplos/${nome}`)));
  ok(M.N === ref.N && M.dt === ref.dt, `${nome}: N e intervalo`);
  for (const [k, v] of Object.entries(ref.fonte1)) v.forEach((x, j) => perto(M.medias[1][k][j], x, TOL, `${nome}: ${k}[${j}]`));
}
const cal = lerCNF(readFileSync(aqui("../calibracao/SAPV4.CNF"), "latin1")).v;
for (const [k, v] of Object.entries(R.cnf)) perto(cal[k], v, 1e-12, `CNF ${k}`);
const w = Int16Array.from(R.codec.palavras), d = decodificar(w, cal);
for (const [k, v] of Object.entries(R.codec.dec)) v.forEach((x, j) => perto(d.sig[k][j], x, 1e-6, `decodificacao ${k}[${j}]`));
R.alinhamento.forEach(([o, c], k) => {
  const ww = new Int16Array(w.length * 4); for (let j = 0; j < ww.length; j++) ww[j] = w[(j + k) % w.length];
  const a = alinhamento(ww, cal); ok(a.desloc === o && Math.abs(a.conf - c) < 1e-9, `alinhamento ${k}`);
});
// fluxo completo num exemplo real (o mesmo caminho da pagina)
const E = prepararEnsaio(readFileSync(aqui("../exemplos/Duplo_Arame.aqi")), "Duplo_Arame.aqi", { ...PADRAO }, []);
const res = analisarFaixa(E, E.sugestao[0], E.sugestao[1], "Duplo_Arame", { ...PADRAO, fontes: [1, 2] }, { graficos: false }, []);
ok(E.fontes.every((f) => f.ativa) && res.fontes.length === 2 && res.linhas.length === 2, "Duplo_Arame: duas fontes analisadas");

// calibracao: medidas, ajustes, CNF e registro identicos ao Python
const cnfTexto = readFileSync(aqui("../calibracao/SAPV4.CNF"), "latin1"), quando = new Date(2026, 11, 18, 9, 5, 7);
for (const C of R.calibracao) {
  const col = { U1: 0, I1: 1, Vz1: 2, Va1: 3, U2: 4, I2: 5, Vz2: 6, Va2: 3 }[C.canal];
  const pontos = C.colunas.map((c, k) => {
    const q = new Int16Array(c.length * 8); c.forEach((v, j) => { q[j * 8 + col] = v; });
    const m = CB.medir(q, C.canal), M = C.medidas[k];
    perto(m.media, M.media, 1e-12, `calibracao ${C.canal}: media ${k}`); perto(m.rms_ca, M.rms_ca, 1e-10, `calibracao ${C.canal}: rms ${k}`);
    ok(m.n === M.n && (M.freq === null ? Number.isNaN(m.freq) : Math.abs(m.freq - M.freq) < 1e-9), `calibracao ${C.canal}: frequencia ${k} (${m.freq} != ${M.freq})`);
    return { ref: C.refs[k], media: m.media, rms_ca: m.rms_ca, freq: m.freq, n: m.n };
  });
  const aj = CB.ajustar(C.canal, pontos, cal[`Angular${C.canal}`]);
  perto(aj.angular, C.ajuste.angular, 1e-10, `calibracao ${C.canal}: Angular`); perto(aj.linear, C.ajuste.linear, 1e-9, `calibracao ${C.canal}: Linear`);
  perto(aj.r2, C.ajuste.r2, 1e-10, `calibracao ${C.canal}: R2`);
  ok(JSON.stringify(aj.avisos) === JSON.stringify(C.ajuste.avisos), `calibracao ${C.canal}: avisos ${JSON.stringify(aj.avisos)}`);
  const { novos } = CB.coeficientes(C.canal, aj, C.canal === "Vz1" ? { TipoSensorVazao: 1 } : cal);
  const txt = CB.gravarCNF(cnfTexto, novos, CB.comentario(C.canal, pontos, aj, quando));
  ok(txt === C.cnf, `calibracao ${C.canal}: SAPV4.CNF gravado difere do Python`);
  ok(CB.registroCSV(C.canal, pontos, aj, [cal[`Angular${C.canal}`], cal[`Linear${C.canal}`]], quando) === C.csv, `calibracao ${C.canal}: registro CSV difere do Python`);
}
for (const [x, t] of R.num_cnf) ok(CB.numCNF(x) === t, `numCNF(${x}) = ${CB.numCNF(x)} != ${t}`);

if (falhas.length) { console.log("FALHAS:\n  " + falhas.join("\n  ")); process.exit(1); }
console.log(`teste_saques: ${nOK} verificacoes OK`);
