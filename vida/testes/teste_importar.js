// teste_importar.js - leitor de .xlsx/.csv (comum/js/xlsx.js) e importador de planilhas de vida
// (vida/js/importar.js) com a planilha SINTETICA dados/planilha_teste.xlsx (gerar_planilha_teste.py).
// Vidas esperadas calculadas a mao (interpolacao linear no criterio).
import { readFileSync } from "node:fs";
import { lerXlsx, lerCsv } from "../../comum/js/xlsx.js";
import { detectarTabelas, ensaiosDaTabela } from "../js/importar.js";
import { vidaEnsaio } from "../js/taylor.js";

let nOK = 0; const falhas = [];
const ok = (c, m) => (c ? nOK++ : falhas.push(m));
const perto = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const vida = (e, crit) => vidaEnsaio(e.curva.map((p) => ({ base: p.base, v: p.c1 })), crit, "interp");

const b = readFileSync(new URL("./dados/planilha_teste.xlsx", import.meta.url));
const { abas } = await lerXlsx(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
ok(abas.map((a) => a.nome).join() === "vida ap0.2,Vida", "xlsx: nomes das abas");
ok(abas[1].celulas[2][10] === "D0 (µm)" && abas[1].celulas[6][7] === "#VALUE!" && abas[0].celulas[2][5] === 0.1, "xlsx: texto compartilhado, erro e numero");

const T = detectarTabelas(abas);
ok(T.length === 2 && T[0].linhas.length === 4 && T[1].linhas.length === 4, `tabelas detectadas: ${T.map((t) => t.linhas.length)} (bloco auxiliar e lixo fora)`);
ok(T[0].unVB === "mm" && T[1].unVB === "um" && T[0].processo === "torneamento" && T[1].processo === "fresamento", "unidade do VB e processo pelo cabecalho");

// leiaute 1, base comprimento, criterio 0,3 mm
const L1 = ensaiosDaTabela(T[0], abas, { arquivo: "t.xlsx", base: "original" }).ensaios;
const v1 = L1.map((e) => vida(e, 0.3).T);
ok(perto(v1[0], 65) && perto(v1[1], 25) && perto(v1[2], 37.5) && perto(v1[3], 30 * 0.3 / 0.33), `leiaute 1: vidas ${v1}`);
ok(L1[0].cond.ap === 0.2 && L1[3].cond.f === 0.15 && L1[0].grupo === "Seco" && L1[0].base === "comprimento", "leiaute 1: ap do nome da aba, f em centesimos corrigido, grupo");
ok(/descartado/.test(L1[2].avisos.join()) && /avaria/.test(L1[1].avisos.join()) && /centésimos/.test(L1[3].avisos.join()) && /origem/.test(L1[3].avisos.join()), "leiaute 1: avisos (VB 21,9, lascou, centesimos, uma parada)");
// em tempo: t = L / (f · n), n = 1000·vc / (π·D)
const t1 = vida(ensaiosDaTabela(T[0], abas, { base: "tempo" }).ensaios[0], 0.3).T;
ok(perto(t1, 65 / (0.1 * 1000 * 150 / (Math.PI * 100))), `leiaute 1: tempo ${t1} min`);

// leiaute 2, VB em µm, criterio 0,5 mm, tempo = L / vf
const L2 = ensaiosDaTabela(T[1], abas, { arquivo: "t.xlsx" }).ensaios;
const v2 = L2.map((e) => vida(e, 0.5).T);
ok(perto(v2[0], 1125 / 40) && perto(v2[1], (500 + 500 * 0.1 / 0.24) / 60) && perto(v2[2], 200 * 0.5 / 0.7 / 80) && perto(v2[3], (100 + 100 * 0.2 / 0.26) / 120), `leiaute 2: vidas ${v2}`);
ok(L2.every((e) => e.base === "tempo") && L2[0].cond.fz === 0.1 && L2[0].cond.ae === 20 && !L2[2].usar && L2[0].usar, "leiaute 2: tempo, fz e ae; linha 'Errado' fora do ajuste");
ok(/fora de ordem/.test(L2[1].avisos.join()) && /diminui/.test(L2[3].avisos.join()), "leiaute 2: pares fora de ordem e VB que diminui");
ok(new Set(L2.map((e) => e.id)).size === 4 && L2[0].id === ensaiosDaTabela(T[1], abas, { arquivo: "t.xlsx" }).ensaios[0].id, "ids estaveis (reimportar atualiza o mesmo ensaio)");

// CSV com ; e virgula decimal
const csv = lerCsv("Meio;Vc (m/min);f;Comp 1;Desgaste;Comp 2;Desgaste 2\r\nSeco;150;0,1;20;0,12;40;0,36\r\n\"Refri;gerado\";200;0,1;10;0,1;30;0,5\r\n");
const Tc = detectarTabelas(csv.abas), Lc = ensaiosDaTabela(Tc[0], csv.abas, { base: "original" }).ensaios;
ok(Lc.length === 2 && perto(vida(Lc[0], 0.3).T, 35) && Lc[1].grupo === "Refri;gerado" && csv.abas[0].celulas[1][2] === 0.1, "csv: separador ;, virgula decimal e aspas");

// arquivos que nao sao xlsx
let msg = ""; try { await lerXlsx(new TextEncoder().encode("não é zip").buffer); } catch (e) { msg = e.message; }
ok(/não é um \.xlsx/.test(msg), "arquivo que nao e .xlsx recusado");

// exemplos reais publicados (vida/exemplos): vidas recalculadas pelos pontos medidos, base em comprimento.
// Valores conferidos contra as planilhas originais (onde as formulas delas estao certas) e o recalculo no LibreOffice.
const real = async (arq) => { const r = readFileSync(new URL(`../exemplos/${arq}`, import.meta.url)); const A = (await lerXlsx(r.buffer.slice(r.byteOffset, r.byteOffset + r.length))).abas;
  return detectarTabelas(A).flatMap((t) => ensaiosDaTabela(t, A, { arquivo: arq, base: "original" }).ensaios); };
const linha = (L, n) => L.find((e) => e.nome.endsWith(`(L${n})`));
const Ed = await real("vida_dissertacao_torneamento.xlsx"), Et = await real("vida_tese_fresamento.xlsx"), Ep = await real("vida_posdoc_fresamento.xlsx");
ok(Ed.length === 34 && Et.length === 66 && Ep.length === 72, `exemplos: ensaios ${Ed.length}, ${Et.length}, ${Ep.length}`);
ok(perto(vida(linha(Et, 76), 0.6).T, 4383.535, 1e-6) && perto(vida(linha(Et, 77), 0.6).T, 3337.313, 1e-6) && perto(vida(linha(Et, 82), 0.6).T, 631.833, 1e-6), "exemplo tese: vidas das linhas 76, 77 e 82");
ok(!linha(Et, 103).usar && Number.isNaN(vida(linha(Et, 103), 0.6).T) && perto(vida(linha(Ep, 88), 0.5).T, 654.496, 1e-6), "exemplo tese L103 fora do ajuste; pos-doc L88 com pares reordenados");
ok(perto(vida(linha(Ed, 32), 0.3).T, 46.674, 1e-4) && /descartado/.test(linha(Ed, 32).avisos.join()), "exemplo dissertacao: L32 com VB 21,9 descartado");

if (falhas.length) { console.log("FALHAS:\n  " + falhas.join("\n  ")); process.exit(1); }
console.log(`teste_importar: ${nOK} verificacoes OK`);
