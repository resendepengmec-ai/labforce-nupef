// importar.js - ensaios de desgaste a partir de planilhas (.xlsx ou .csv) no formato "largo":
// uma linha por ensaio, com as condicoes de corte e pares de colunas (base de vida, VB) por parada.
// Reconhece pelo cabecalho, sem modelo fixo. Exemplos que o modulo le:
//   "Comp 1 | Desgaste | Comp 2 | Desgaste 2 ..."        (VB em mm)
//   "C0 (mm) | D0 (µm) | C1 (mm) | D1 (µm) ..."          (VB em µm)
// Sem DOM: testavel no Node.
//
// detectarTabelas(abas) -> [tabela]; tabela = {aba, linha (0-base, do cabecalho), col: {vc, f, fz, ...},
//   pares: [{base, vb}], unVB: "mm"|"um", unBase: "mm"|"min"|"s", linhas: [indices], processo}
// ensaiosDaTabela(tab, abas, {arquivo, base: "tempo"|"original"}) -> {ensaios, avisos}

export const VB_MAX = 5;                 // mm: acima disso e erro de digitacao (ex.: comprimento na coluna do VB)
const FALHA = /lasc|quebr|avari|trinc|fratur|soltou/i;

const norm = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const ehNum = (v) => typeof v === "number" && Number.isFinite(v);

// colunas da base de vida (comprimento, tempo) e do VB, pelo cabecalho
function tipoBase(h) {
  const n = norm(h);
  if (/^(c|comp|comprimento|l|lc)\s?\d+\b/.test(n) || /^(comp|comprimento)( usinado)?\s?\d*$/.test(n) && /\d/.test(n)) return /\((min)\)/.test(n) ? "min" : /\((s)\)/.test(n) ? "s" : "mm";
  if (/^(t|tempo|tc)\s?\d+\b/.test(n)) return /\(s\)/.test(n) ? "s" : "min";
  return null;
}
function tipoVB(h) {
  const n = norm(h), bruto = String(h ?? "");
  if (!/^(d\s?\d+|desgaste|desg\b|vb)/.test(n)) return null;
  return /µm|μm|\(um\)|micr/i.test(bruto) || /\(um\)/.test(n) ? "um" : "mm";
}
// colunas de condicao (so a esquerda dos pares: a direita costumam ficar tabelas-resumo)
const COLUNAS = [
  ["vc", (n) => /^(vc|v c|velocidade)( de corte)?( \(m\/min\))?$/.test(n) || /^vc\b/.test(n)],
  ["fz", (n) => /mm\/dente|mm\/z\b|^fz\b/.test(n)],
  ["vf", (n) => /mm\/min/.test(n) && /avan|vf/.test(n)],
  ["f", (n) => /^f( \(mm(\/rot)?\))?$/.test(n) || /^(av|avanco)\.? \(mm\/(rot|v)\)/.test(n) || /^avanco$/.test(n)],
  ["ap", (n) => /^ap\b/.test(n)],
  ["ae", (n) => /^ae\b/.test(n)],
  ["D", (n) => /^(diametro|d0|dia)\b/.test(n)],
  ["rpm", (n) => /rotac|rpm/.test(n)],
  ["meio", (n) => /^(meio|fluido|lubri|refrig)/.test(n)],
  ["rep", (n) => /^(repeti|replica|rep\b)/.test(n)],
  ["cond", (n) => /^(condicao|teste|ensaio)$/.test(n)],
  ["ferr", (n) => /^ferramenta/.test(n)],
  ["aresta", (n) => /^aresta/.test(n)],
];

// pares (base, VB) adjacentes numa linha de cabecalho
function paresDaLinha(lin) {
  const pares = [];
  for (let j = 0; j < lin.length - 1; j++) {
    const ub = tipoBase(lin[j]), uv = ub && tipoVB(lin[j + 1]);
    if (uv) { pares.push({ base: j, vb: j + 1, unBase: ub, unVB: uv }); j++; }
  }
  return pares;
}

export function detectarTabelas(abas) {
  const tabs = [];
  for (const [ia, aba] of abas.entries()) {
    const C = aba.celulas;
    for (let i = 0; i < C.length; i++) {
      const lin = C[i] || [], pares = paresDaLinha(lin);
      if (pares.length < 2) continue;
      const col = {}, lim = pares[0].base;
      for (let j = 0; j < lim; j++) {
        const n = norm(lin[j]); if (!n) continue;
        for (const [k, teste] of COLUNAS) if (col[k] === undefined && teste(n)) { col[k] = j; break; }
      }
      if (col.vc === undefined) continue;                       // sem velocidade de corte nao serve para Taylor
      // linhas de dados: ate a primeira linha vazia (nas colunas ate o ultimo par) ou outro cabecalho
      const fim = pares[pares.length - 1].vb, linhas = [];
      for (let r = i + 1; r < C.length; r++) {
        const L = C[r] || [];
        if (!L.slice(0, fim + 1).some((v) => v !== null && v !== undefined)) break;
        if (paresDaLinha(L).length >= 2) break;
        if (ehNum(L[col.vc]) && pares.some((p) => ehNum(L[p.base]) && ehNum(L[p.vb]))) linhas.push(r);
      }
      if (!linhas.length) continue;
      const processo = col.fz !== undefined ? "fresamento" : "torneamento";
      tabs.push({ id: `${ia}:${i}`, ia, aba: aba.nome, linha: i, col, pares, unVB: pares[0].unVB, unBase: pares[0].unBase, linhas, processo });
    }
  }
  return tabs;
}

// ap no nome da aba (ex.: "vida ap0.15") quando a tabela nao tem a coluna
const apDoNome = (nome) => { const m = /ap\s*=?\s*(\d+(?:[.,]\d+)?)/i.exec(nome); return m ? Number(m[1].replace(",", ".")) : NaN; };
const fmt = (v) => String(+v.toPrecision(4)).replace(".", ",");

export function ensaiosDaTabela(tab, abas, opc = {}) {
  const C = abas[tab.ia].celulas, cab = C[tab.linha], ensaios = [], avisos = [];
  const apNome = apDoNome(tab.aba), arq = opc.arquivo || "planilha", querTempo = opc.base !== "original";
  const kVB = tab.unVB === "um" ? 1e-3 : 1;
  let fCorrigido = 0;
  const comoTempo = new Set();
  for (const r of tab.linhas) {
    const L = C[r], av = [], cel = (k) => (tab.col[k] !== undefined ? L[tab.col[k]] : null);
    const lug = `${tab.aba}, linha ${r + 1}`;
    const cond = {};
    for (const k of ["vc", "f", "fz", "ap", "ae"]) { const v = cel(k); if (ehNum(v) && v > 0) cond[k] = v; }
    // avanco digitado em centesimos (10 = 0,10 mm): corrige e avisa
    for (const k of ["f", "fz"]) if (cond[k] >= 2) { cond[k] /= 100; fCorrigido++; av.push(`${k} = ${fmt(cond[k] * 100)} lido como ${fmt(cond[k])} mm (centésimos).`); }
    if (!cond.ap && apNome > 0) { cond.ap = apNome; av.push(`ap = ${fmt(apNome)} mm tirado do nome da aba.`); }
    // pontos da curva
    const pts = [], textos = [];
    let foraOrdem = false, ant = -Infinity;
    for (const p of tab.pares) {
      const b = L[p.base], v = L[p.vb];
      for (const x of [b, v]) if (typeof x === "string" && x.trim()) textos.push(x.trim());
      if (!ehNum(b) || !ehNum(v)) continue;
      const base = p.unBase === "s" ? b / 60 : b, vb = v * kVB;
      if (vb > VB_MAX) { av.push(`ponto (${fmt(b)}; ${fmt(v)}) descartado: VB acima de ${VB_MAX} mm (comprimento na coluna do VB?).`); continue; }
      if (base < ant) foraOrdem = true;
      ant = Math.max(ant, base);
      pts.push({ base, vb });
    }
    const jObs = tab.pares[tab.pares.length - 1].vb + 1;      // coluna logo depois do ultimo par: observacao
    if (typeof L[jObs] === "string" && L[jObs].trim() && tab.col.meio !== undefined && L[jObs] !== L[tab.col.meio]) textos.push(L[jObs].trim());
    if (foraOrdem) av.push("pares fora de ordem na planilha: ordenados pela base de vida.");
    pts.sort((a, b) => a.base - b.base || a.vb - b.vb);
    const curva = [];
    for (const p of pts) {
      const u = curva[curva.length - 1];
      if (u && u.base === p.base) { if (u.c1 !== p.vb) av.push(`dois VB na base ${fmt(p.base)} (${fmt(u.c1)} e ${fmt(p.vb)} mm): fica o maior.`); u.c1 = u.c2 = Math.max(u.c1, p.vb); continue; }
      curva.push({ base: p.base, c1: p.vb, c2: p.vb });
    }
    for (let k = 1; k < curva.length; k++) if (curva[k].c1 < curva[k - 1].c1 * 0.9) { av.push(`VB diminui de ${fmt(curva[k - 1].c1)} para ${fmt(curva[k].c1)} mm entre ${fmt(curva[k - 1].base)} e ${fmt(curva[k].base)}: confira a medição.`); break; }
    if (!curva.length) continue;
    if (curva[0].base > 0) curva.unshift({ base: 0, c1: 0, c2: 0 });
    if (curva.length < 3) av.push("só uma parada medida: a vida sai da reta que passa pela origem.");
    const falha = textos.filter((t) => FALHA.test(t));
    if (falha.length) av.push(`anotação de avaria (“${falha[0]}”): a vida pode ter terminado por lascamento, não por desgaste.`);
    else if (textos.length) av.push(`anotação na planilha: “${textos[0]}”.`);
    // base de vida: tempo de corte calculado quando possivel (Taylor usa tempo)
    let fator = NaN, como = "";
    const vf = cel("vf"), D = cel("D"), rpm = cel("rpm");
    if (tab.unBase === "mm") {
      if (ehNum(vf) && vf > 0) { fator = 1 / vf; como = "t = L / vf"; }
      else if (cond.f > 0 && ehNum(D) && D > 0 && cond.vc > 0) { fator = 1 / (cond.f * 1000 * cond.vc / (Math.PI * D)); como = "t = L / (f · n), n = 1000·vc / (π·D)"; }
      else if (cond.f > 0 && ehNum(rpm) && rpm > 0) { fator = 1 / (cond.f * rpm); como = "t = L / (f · n)"; }
    }
    const meio = typeof cel("meio") === "string" ? cel("meio").trim() : "";
    const tx = (k, p) => { const x = cel(k); return x !== null && x !== undefined && String(x).trim() ? `${p}${String(x).trim()}` : ""; };
    const nome = [meio, `vc${fmt(cond.vc || 0)}`, cond.fz ? `fz${fmt(cond.fz)}` : cond.f ? `f${fmt(cond.f)}` : "", tx("cond", "C"), tx("rep", "rep "), `(L${r + 1})`].filter(Boolean).join(" ");
    // linha marcada na propria planilha como problema (ex.: "Errado 1", "A-prob"): entra fora do ajuste
    const marca = [cel("rep"), cel("cond")].find((x) => typeof x === "string" && /errad|prob|descart|invalid|refazer/i.test(x));
    if (marca) av.unshift(`marcado “${marca.trim()}” na planilha: importado fora do ajuste (marque Usar para incluir).`);
    const e = {
      id: `imp-${hashCurto(`${arq}|${tab.aba}|${r}`)}`, nome: nome.slice(0, 80), origem: "desgaste", tipo: "mono",
      arquivo: `${arq} · ${lug}`, condicoes: Object.entries(cond).map(([k, v]) => `${k} ${fmt(v)}`).join("; "),
      criteriosOrig: { VBB: NaN, VBBmax: NaN }, cond, grupo: meio.slice(0, 40), usar: !marca, avisos: av.slice(0, 10),
    };
    if (querTempo && fator > 0) { e.base = "tempo"; e.curva = curva.map((p) => ({ ...p, base: p.base * fator })); comoTempo.add(como); }
    else if (tab.unBase === "mm") { e.base = "comprimento"; e.curva = curva; if (querTempo) e.avisos.push("sem vf, rotação ou diâmetro para calcular o tempo: base em comprimento usinado."); }
    else { e.base = "tempo"; e.curva = curva; }
    ensaios.push(e);
  }
  // bases diferentes na mesma tabela (parte em tempo, parte em comprimento): usa comprimento em todas
  if (new Set(ensaios.map((e) => e.base)).size > 1) avisos.push(`${tab.aba}: alguns ensaios não têm dados para calcular o tempo; os que têm ficaram em tempo e os outros em comprimento. Retire uns ou outros do ajuste.`);
  if (comoTempo.size) avisos.push(`${tab.aba}: tempo de corte calculado do comprimento usinado (${[...comoTempo].join("; ")}).`);
  if (fCorrigido) avisos.push(`${tab.aba}: ${fCorrigido} avanço(s) digitado(s) em centésimos foram corrigidos (confira).`);
  return { ensaios, avisos };
}

// resumo legivel de uma tabela detectada
export function resumoTabela(tab, abas) {
  const C = abas[tab.ia].celulas, meios = new Set();
  if (tab.col.meio !== undefined) for (const r of tab.linhas) { const m = C[r][tab.col.meio]; if (typeof m === "string" && m.trim()) meios.add(m.trim()); }
  const vars = ["vc", "f", "fz", "ap", "ae"].filter((k) => tab.col[k] !== undefined);
  return `aba “${tab.aba}”, cabeçalho na linha ${tab.linha + 1}: ${tab.linhas.length} ensaio(s), ${tab.pares.length} paradas no máximo, VB em ${tab.unVB === "um" ? "µm" : "mm"}, base em ${tab.unBase}; ${tab.processo} (${vars.join(", ")})${meios.size ? `; meios: ${[...meios].join(", ")}` : ""}`;
}

function hashCurto(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
