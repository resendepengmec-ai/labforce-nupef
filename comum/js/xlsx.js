// xlsx.js - leitura dos VALORES de uma planilha .xlsx (Excel 2007+) e de .csv, sem dependencias.
// .xlsx e um ZIP de XML: le o diretorio central, descompacta so as partes necessarias com o
// DecompressionStream("deflate-raw") do navegador (Chrome 103+, Firefox 113+, Safari 16.4+, Node 21+)
// e le as celulas por expressoes regulares. Celulas com formula trazem o valor guardado pelo Excel
// na ultima gravacao. Nao executa nada do arquivo (macros, links externos) e limita os tamanhos
// (arquivo, partes descompactadas, linhas e colunas) contra arquivos malformados.
//
// lerXlsx(ArrayBuffer) -> Promise<{ abas: [{ nome, oculta, celulas: [[valor|null]] }] }>
//   valor: number | string | boolean; celula com erro (#VALUE!, #DIV/0!...) vira a string do erro.
// lerCsv(texto) -> { abas: [{ nome: "csv", celulas }] }  (separador ; , ou tab; virgula decimal)

export const LIMITES = { arquivo: 60e6, parte: 150e6, total: 400e6, linhas: 100000, colunas: 1000 };

const u16 = (d, o) => d[o] | (d[o + 1] << 8);
const u32 = (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;

// diretorio central do ZIP -> Map(nome -> {metodo, tamC, tamU, local})
function diretorio(d) {
  let e = -1;
  for (let i = d.length - 22; i >= Math.max(0, d.length - 65557); i--) if (u32(d, i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error("o arquivo não é um .xlsx válido (ZIP sem diretório central).");
  const n = u16(d, e + 10), ini = u32(d, e + 16);
  if (n === 0xffff || ini === 0xffffffff) throw new Error("planilha grande demais (ZIP64 não suportado).");
  const m = new Map();
  for (let k = 0, o = ini; k < n; k++) {
    if (o + 46 > d.length || u32(d, o) !== 0x02014b50) throw new Error("o arquivo .xlsx está corrompido (diretório central).");
    const nl = u16(d, o + 28), xl = u16(d, o + 30), cl = u16(d, o + 32);
    const nome = new TextDecoder().decode(d.subarray(o + 46, o + 46 + nl));
    m.set(nome, { metodo: u16(d, o + 10), tamC: u32(d, o + 20), tamU: u32(d, o + 24), local: u32(d, o + 42) });
    o += 46 + nl + xl + cl;
  }
  return m;
}
async function extrair(d, ent, uso) {
  const o = ent.local;
  if (o + 30 > d.length || u32(d, o) !== 0x04034b50) throw new Error("o arquivo .xlsx está corrompido (cabeçalho local).");
  const ini = o + 30 + u16(d, o + 26) + u16(d, o + 28), bruto = d.subarray(ini, ini + ent.tamC);
  if (ent.tamU > LIMITES.parte) throw new Error("parte da planilha grande demais.");
  if (ent.metodo === 0) return new TextDecoder().decode(bruto);
  if (ent.metodo !== 8) throw new Error(`compressão ${ent.metodo} não suportada.`);
  if (typeof DecompressionStream === "undefined") throw new Error("este navegador não descompacta .xlsx: atualize o navegador ou salve a planilha como CSV.");
  const leitor = new Blob([bruto]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const partes = []; let n = 0;
  const teto = Math.min(LIMITES.parte, ent.tamU + 1024);      // o tamanho declarado no diretorio limita a descompressao
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    n += value.length; uso.total += value.length;
    if (n > teto || uso.total > LIMITES.total) { await leitor.cancel(); throw new Error("planilha grande demais para ler no navegador."); }
    partes.push(value);
  }
  const tudo = new Uint8Array(n); let p = 0;
  for (const x of partes) { tudo.set(x, p); p += x.length; }
  return new TextDecoder().decode(tudo);
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const xmlTexto = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => (e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()]));
const atributos = (s) => { const a = {}; for (const m of s.matchAll(/([\w:]+)="([^"]*)"/g)) a[m[1]] = xmlTexto(m[2]); return a; };
// texto de um <si> ou <is>: junta os <t> (rich text), sem a fonetica (<rPh>)
const textoRico = (s) => [...s.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => xmlTexto(m[1])).join("");

// "AB12" -> [linha 11, coluna 27] (base 0)
function endereco(r) {
  const m = /^([A-Z]{1,3})(\d+)$/.exec(r || "");
  if (!m) return null;
  let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64;
  return [Number(m[2]) - 1, c - 1];
}
function lerCelulas(xml, comp) {
  const lin = [];
  let maxC = 0;
  for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const a = atributos(m[1]), pos = endereco(a.r), dentro = m[2] || "";
    if (!pos || pos[0] >= LIMITES.linhas || pos[1] >= LIMITES.colunas) continue;
    const v = /<v>([\s\S]*?)<\/v>/.exec(dentro)?.[1];
    let val = null;
    if (a.t === "s") val = v !== undefined ? comp[Number(v)] ?? null : null;
    else if (a.t === "inlineStr") val = textoRico(/<is>([\s\S]*?)<\/is>/.exec(dentro)?.[1] || "");
    else if (a.t === "str" || a.t === "e") val = v !== undefined ? xmlTexto(v) : null;
    else if (a.t === "b") val = v === "1";
    else if (v !== undefined) { const x = Number(v); val = Number.isFinite(x) ? x : null; }
    if (val === null || val === "") continue;
    (lin[pos[0]] ||= [])[pos[1]] = val;
    if (pos[1] + 1 > maxC) maxC = pos[1] + 1;
  }
  const celulas = [];
  for (let i = 0; i < lin.length; i++) { const r = new Array(maxC).fill(null); if (lin[i]) lin[i].forEach((v, j) => { if (v !== undefined) r[j] = v; }); celulas.push(r); }
  return celulas;
}

export async function lerXlsx(buf) {
  const d = new Uint8Array(buf);
  if (d.length > LIMITES.arquivo) throw new Error(`arquivo grande demais (${(d.length / 1e6).toFixed(0)} MB; até ${LIMITES.arquivo / 1e6} MB).`);
  if (d.length < 22 || u32(d, 0) !== 0x04034b50) throw new Error("o arquivo não é um .xlsx (Excel 2007 ou mais novo). Planilhas .xls antigas: salve como .xlsx ou .csv.");
  const dir = diretorio(d), uso = { total: 0 };
  const parte = async (nome) => { const e = dir.get(nome); return e ? extrair(d, e, uso) : null; };
  const wb = await parte("xl/workbook.xml"), rels = await parte("xl/_rels/workbook.xml.rels");
  if (!wb || !rels) throw new Error("o arquivo não tem a estrutura de uma pasta de trabalho do Excel.");
  const alvo = {};
  for (const m of rels.matchAll(/<Relationship\b([^>]*)\/?>/g)) { const a = atributos(m[1]); alvo[a.Id] = a.Target; }
  const ss = await parte("xl/sharedStrings.xml");
  const comp = ss ? [...ss.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textoRico(m[1])) : [];
  const abas = [];
  for (const m of wb.matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const a = atributos(m[1]), t = alvo[a["r:id"]];
    if (!t) continue;
    const caminho = t.startsWith("/") ? t.slice(1) : `xl/${t.replace(/^\.\//, "")}`;
    const xml = await parte(caminho);
    if (xml === null) continue;     // aba de grafico ou parte ausente
    abas.push({ nome: a.name || caminho, oculta: a.state === "hidden" || a.state === "veryHidden", celulas: lerCelulas(xml, comp) });
  }
  if (!abas.length) throw new Error("a planilha não tem abas de dados.");
  return { abas };
}

// CSV: detecta o separador pela primeira linha util; numeros com virgula decimal viram number.
export function lerCsv(texto) {
  const t = String(texto).replace(/^\ufeff/, ""), primeira = t.split(/\r?\n/).find((l) => l.trim()) || "";
  const sep = [";", "\t", ","].map((s) => [s, primeira.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const linhas = [];
  let cel = "", lin = [], aspas = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (aspas) { if (ch === '"') { if (t[i + 1] === '"') { cel += '"'; i++; } else aspas = false; } else cel += ch; continue; }
    if (ch === '"') aspas = true;
    else if (ch === sep) { lin.push(cel); cel = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && t[i + 1] === "\n") i++; lin.push(cel); linhas.push(lin); lin = []; cel = ""; if (linhas.length >= LIMITES.linhas) break; }
    else cel += ch;
  }
  if (cel || lin.length) { lin.push(cel); linhas.push(lin); }
  const num = (s) => {
    const x = s.trim(); if (!x) return null;
    const n = sep !== "," && x.includes(",") ? x.replace(/\./g, "").replace(",", ".") : x;   // 1.234,5 -> 1234.5; 0.15 fica 0.15
    return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(n) ? Number(n) : x;
  };
  return { abas: [{ nome: "csv", oculta: false, celulas: linhas.map((l) => l.slice(0, LIMITES.colunas).map(num)) }] };
}
