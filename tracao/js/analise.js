// analise.js - fluxo de um ensaio de tracao, separado da interface:
//   prepararEnsaio : le o arquivo (bytes), escolhe colunas e unidades, converte para N e mm
//   analisarFaixa  : curva tensao-deformacao da faixa util, resultados, CSV e relatorio
import { lerTabela, adivinharColunas, unidadeForca, unidadeAlong, UN_FORCA, UN_ALONG, analisarCurva, indiceRuptura, areaInicial } from "./nucleo.js";
import { sprintf, nv } from "../../comum/js/formato.js";

export const VERSAO = "web 1.1.0";
export const LE_BYTES = true;
export const ROT_UN = { n: "N", kn: "kN", kgf: "kgf", lbf: "lbf", dan: "daN", mm: "mm", m: "m", um: "µm", "µm": "µm", in: "in", "%": "%", "mm/mm": "mm/mm", "-": "-" };            // trabalho.js entrega os bytes (Windows-1252 ou UTF-8)

export const MATERIAIS = {
  metal: { nome: "Metais", norma: "ABNT NBR ISO 6892-1" },
  polimero: { nome: "Polímeros", norma: "ISO 527-1 e ISO 527-2" },
  composito: { nome: "Compósitos", norma: "ISO 527-4, ISO 527-5 e ASTM D3039" },
};
export const PADRAO = {
  material: "metal", fonte: "travessa", offset: 0.2, folga: true, eMetodo: "auto", sInf: null, sSup: null, Eref: null,
  corda: { polimero: [0.05, 0.25], composito: [0.1, 0.3] },
  colunas: { tempo: "auto", along: "auto", forca: "auto" }, unF: "auto", unA: "auto",
  cp: { forma: "circular", d0: null, a0: null, b0: null, D0: null, S0: null, L0: null, Lb: null },
};

// Grandezas por material: chave, rotulo (tela), rotulo CSV, unidade, casas, fator (valor interno -> exibido)
const PCT = 100, GPA = 1e-3;
export function grandezas(material, R, q) {
  const ap = q.fonte === "travessa" && !R.comRef;
  const off = String(q.offset).replace(".", ",");
  if (material === "metal") return [
    ["E", ap ? "E aparente (máquina + CP)" : R.comRef ? "E de referência" : "E", "E", "GPa", 1, R.E * GPA],
    ["r2", "R² do trecho elástico", "R2_elastico", "-", 4, R.fit.r2],
    ["Rp", `Rp${off}`, `Rp${String(q.offset).replace(".", "_")}`, "MPa", 1, R.Rp ? R.Rp.s : NaN],
    ["ReH", "ReH", "ReH", "MPa", 1, R.ReH ?? NaN], ["ReL", "ReL", "ReL", "MPa", 1, R.ReL ?? NaN],
    ["Rm", "Rm", "Rm", "MPa", 1, R.sm], ["Fm", "Fm", "Fm", "kN", 3, R.Fm / 1000],
    ["Ag", "Ag (plástico em Fm)", "Ag", "%", 2, R.Ag * PCT], ["Agt", "Agt (total em Fm)", "Agt", "%", 2, R.Agt * PCT],
    ["A", "A (Lu − L0)/L0", "A", "%", 1, (R.A ?? NaN) * PCT], ["Ac", "A pela curva (plástico na ruptura)", "A_curva", "%", 2, R.Acurva * PCT],
    ["At", "At (total na ruptura)", "At", "%", 2, R.At * PCT], ["Z", "Z", "Z", "%", 1, (R.Z ?? NaN) * PCT],
    ["U", "Tenacidade (área sob a curva)", "Tenacidade", "MJ/m³", 2, R.U],
    ["n", "n (Hollomon)", "n_Hollomon", "-", 3, R.hollomon?.n ?? NaN], ["K", "K (Hollomon)", "K_Hollomon", "MPa", 0, R.hollomon?.K ?? NaN],
  ];
  const ec = q.corda[material] || [0, 0], cord = `${String(ec[0]).replace(".", ",")} a ${String(ec[1]).replace(".", ",")} %`;
  if (material === "polimero") return [
    ["Et", `Et (corda ${cord})${ap ? ", aparente" : ""}`, "Et", "MPa", 0, R.Ecorda],
    ["sy", "σy (escoamento)", "sigma_y", "MPa", 2, R.sy ?? NaN], ["ey", "εy", "eps_y", "%", 2, (R.ey ?? NaN) * PCT],
    ["sm", "σm (máxima)", "sigma_m", "MPa", 2, R.sm], ["em", "εm", "eps_m", "%", 2, R.em * PCT],
    ["sb", "σb (ruptura)", "sigma_b", "MPa", 2, R.sb], ["eb", "εb", "eps_b", "%", 2, R.eb * PCT],
    ["Fm", "Fm", "Fm", "kN", 3, R.Fm / 1000], ["U", "Tenacidade (área sob a curva)", "Tenacidade", "MJ/m³", 2, R.U],
  ];
  return [
    ["Ec", `E (corda ${cord})${ap ? ", aparente" : ""}`, "E_corda", "GPa", 2, R.Ecorda * GPA],
    ["sm", "Resistência à tração σm", "sigma_m", "MPa", 1, R.sm], ["em", "ε em σm", "eps_m", "%", 2, R.em * PCT],
    ["eb", "ε na falha", "eps_b", "%", 2, R.eb * PCT], ["Fm", "Fm", "Fm", "kN", 3, R.Fm / 1000],
    ["U", "Tenacidade (área sob a curva)", "Tenacidade", "MJ/m³", 2, R.U],
  ];
}
export const cabResultados = (material, q) => "CP;S0[mm2];L_base[mm];" + grandezas(material, { fit: {}, E: NaN, sm: NaN, Fm: NaN, Ag: NaN, Agt: NaN, Acurva: NaN, At: NaN, U: NaN, Ecorda: NaN, em: NaN, eb: NaN, sb: NaN }, q)
  .map((g) => `${g[2]}[${g[3]}]`).join(";");

// ---- leitura ----
export function prepararEnsaio(conteudo, nome, p, log) {
  const T = lerTabela(conteudo);
  if (T.N < 10) throw new Error("arquivo com menos de 10 linhas numéricas.");
  const aut = adivinharColunas(T.nomes), col = (k) => (p.colunas[k] === "auto" ? aut[k] : Number(p.colunas[k]));
  const iF = col("forca"), iA = col("along"), iT = col("tempo");
  if (!(iF >= 0 && iF < T.cols.length) || !(iA >= 0 && iA < T.cols.length) || iF === iA) throw new Error(`colunas de força e de alongamento não encontradas (o arquivo tem ${T.cols.length} colunas: ${T.nomes.join(", ")}).`);
  const uF = p.unF === "auto" ? (unidadeForca(T.unidades[iF]) || "n") : p.unF;
  const uA = p.unA === "auto" ? (unidadeAlong(T.unidades[iA]) || "mm") : p.unA;
  const kF = UN_FORCA[uF], A = UN_ALONG[uA];
  const F = Float64Array.from(T.cols[iF], (v) => v * kF), x = Float64Array.from(T.cols[iA], (v) => v * A.k);
  let t, semTempo = false;
  if (iT >= 0 && iT < T.cols.length && iT !== iF && iT !== iA) t = T.cols[iT];
  else { t = Float64Array.from({ length: T.N }, (_, i) => i); semTempo = true; }
  let crescente = true; for (let i = 1; i < T.N; i++) if (!(t[i] >= t[i - 1])) { crescente = false; break; }
  if (!crescente) { t = Float64Array.from({ length: T.N }, (_, i) => i); semTempo = true; }
  const rup = indiceRuptura(F, 0, T.N - 1);
  log.push("");
  log.push(sprintf("%s: %d linhas | separador %s | decimal %s | colunas: %s", nome, T.N, T.sep === "\t" ? "tabulacao" : T.sep === " " ? "espaco" : `"${T.sep}"`, T.decVirg ? "virgula" : "ponto", ascii(T.nomes.join(" | "))));
  log.push(sprintf("  forca: coluna %d (%s, x %g -> N) | alongamento: coluna %d (%s%s) | tempo: %s", iF + 1, ROT_UN[uF] || uF, kF, iA + 1, uA, A.def ? ", ja e deformacao" : " -> mm",
    semTempo ? "sem coluna de tempo (eixo = numero da amostra)" : `coluna ${iT + 1}`));
  if (T.ignoradas) log.push(`  ${T.ignoradas} linha(s) de texto no meio dos dados ignorada(s).`);
  if (F[0] > 0.02 * F[rup.im]) log.push(sprintf("  forca inicial %.1f N (%.1f %% de Fm): pre-carga. A curva comeca nela; a folga compensada leva a origem para a reta elastica.", F[0], 100 * F[0] / F[rup.im]));
  return { nome, N: T.N, t, F, x, def: A.def, semTempo, nomes: T.nomes, colunas: { forca: iF, along: iA, tempo: semTempo ? -1 : iT }, unF: uF, unA: uA,
    sugestao: [0, rup.i], ruptura: rup };          // barra final sugerida no ultimo ponto antes da queda
}

// ---- analise da faixa util ----
// p: configuracao (material, fonte, offset [%], folga, eMetodo, sInf, sSup, Eref [GPa], corda); p.cp: geometria do CP
export function analisarFaixa(E, c1, c2, rotulo, p, op, log) {
  const g = p.cp, material = p.material;
  const base = E.def ? 1 : (g.Lb > 0 ? g.Lb : g.L0);
  if (!E.def && !(base > 0)) throw new Error("informe o comprimento de base da deformação (L0 ou Lb).");
  const corda = p.corda[material] || [0.05, 0.25];
  const q = { material, def: E.def, base, offset: p.offset / 100, folga: p.folga, eMetodo: p.eMetodo, sInf: p.sInf, sSup: p.sSup,
    Eref: p.Eref > 0 ? p.Eref * 1000 : null, e1: corda[0] / 100, e2: corda[1] / 100 };
  const R = analisarCurva(E.F, E.x, c1, c2, g, q);
  const qq = { ...p, fonte: p.fonte };
  R.rotulo = rotulo; R.material = material; R.base = base; R.t0 = E.t[c1]; R.t1 = E.t[c2];
  R.tab = grandezas(material, R, qq);
  const f = (v, d) => (Number.isFinite(v) ? sprintf(`%.${d}f`, v) : "-");
  log.push("");
  const iR = E.ruptura.i, obsR = E.ruptura.brusca ? (c2 === iR ? "; fim na ruptura detectada" : sprintf("; ruptura detectada em %s (%s)", f(E.t[iR], 3), c2 > iR ? "fim da faixa depois dela" : "fim da faixa antes dela")) : "; sem queda brusca no registro";
  log.push(sprintf("%s | %s | faixa util marcada %s a %s (%d pontos, todos nas contas%s) | S0 = %.3f mm2 | base da deformacao %s",
    rotulo, MATERIAIS[material].nome.normalize("NFD").replace(/[̀-ͯ]/g, ""), f(E.t[c1], 3), f(E.t[c2], 3), R.n, obsR,
    R.S0, E.def ? "(coluna ja e deformacao)" : sprintf("%.3f mm", base)));
  log.push(sprintf("  trecho elastico: %s, sigma de %.1f a %.1f MPa (%d pontos), R2 = %.5f | inclinacao %.1f GPa%s",
    R.fit.manual ? "escolhido" : "automatico (maior inclinacao)", R.curva.s.length ? R.fit.lo * R.sm : 0, R.fit.hi * R.sm, R.fit.n, R.fit.r2, R.Eap / 1000,
    p.folga ? sprintf(" | folga compensada: origem deslocada %.5f (mm/mm)", R.e0) : ""));
  if (R.comRef) log.push(sprintf("  rigidez da maquina corrigida com E de referencia = %.1f GPa (inclinacao medida %.1f GPa)", R.E / 1000, R.Eap / 1000));
  for (const [, rot, , un, d, v] of R.tab) log.push(sprintf("  %-34s %12s %s", ascii(rot), f(v, d), ascii(un)));
  for (const a of R.avisos) log.push("  AVISO: " + ascii(a));
  // linha do CSV de resultados e arquivo da curva
  R.linha = [rotulo, nv(R.S0, "%.4f"), E.def ? "" : nv(base, "%.3f"), ...R.tab.map(([, , , , d, v]) => (Number.isFinite(v) ? nv(v, `%.${d + 1}f`) : ""))].join(";");
  const L = ["deformacao[mm/mm];tensao[MPa];deformacao_real[-];tensao_real[MPa]"], c = R.curva, rl = R.real;
  for (let k = 0; k < c.e.length; k++) L.push([nv(c.e[k], "%.6g"), nv(c.s[k], "%.6g"), k < rl.e.length ? nv(rl.e[k], "%.6g") : "", k < rl.s.length ? nv(rl.s[k], "%.6g") : ""].join(";"));
  R.arquivos = { [`${rotulo}_curva.csv`]: L };
  R.op = op;
  return R;
}
export const ascii = (t) => String(t).replace(/σ(?=[a-z])/g, "sigma_").replace(/ε(?=[a-z])/g, "eps_").replace(/σ/g, "sigma").replace(/ε/g, "eps")
  .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/²/g, "2").replace(/³/g, "3")
  .replace(/−/g, "-").replace(/[^\x20-\x7e]/g, "");

// Estatistica dos CPs da rodada (media, DP amostral, CV)
export function estatisticaCPs(lista) {
  if (!lista.length) return [];
  return lista[0].tab.map((g, j) => {
    const v = lista.map((R) => R.tab[j][5]).filter(Number.isFinite), n = v.length;
    const m = n ? v.reduce((a, b) => a + b, 0) / n : NaN, dp = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1)) : NaN;
    return { chave: g[0], rot: g[1], csv: g[2], un: g[3], d: g[4], n, media: m, dp, cv: m ? 100 * dp / Math.abs(m) : NaN };
  });
}
export { areaInicial };
