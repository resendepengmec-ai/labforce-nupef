// ensaio.js - registro de um ensaio de desgaste (sem DOM, testavel no Node).
// Um ensaio = uma ferramenta (aresta ou fresa), criterios de fim de vida e paradas. Em cada
// parada o usuario mede o VB de uma ou mais arestas (dentes) e informa a base de vida acumulada
// (tempo de corte, comprimento usinado ou volume removido).
// O arquivo JSON e o formato de troca com o modulo de vida da ferramenta (Taylor).
//
// Fim de vida: interpolacao linear entre as duas paradas que cruzam o criterio
//   L = L(i-1) + (L(i) - L(i-1)) · (crit - VB(i-1)) / (VB(i) - VB(i-1))
// (Barbosa et al., 2025, eq. 1; ISO 8688-2:1989, 9.5 e 10).

export const FORMATO = "labforce-desgaste", VERSAO_FORMATO = 1;
export const BASES = {
  tempo: { rot: "tempo de corte", un: "min" },
  comprimento: { rot: "comprimento usinado", un: "mm" },
  volume: { rot: "volume removido", un: "cm³" },
};

const agora = () => new Date().toISOString();
const id = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
const texto = (v, max = 200) => String(v ?? "").slice(0, max);

// dados: {nome, tipo: "mono"|"multi", base, criterios: {VBB, VBBmax}, ferramenta: {...texto},
//         condicoes: texto livre, condCorte: {vc [m/min], f [mm/rot], fz [mm/dente], ap, ae [mm]}}
// condCorte e opcional (arquivos antigos nao tem) e e lida pelo modulo de vida da ferramenta.
export const COND_CORTE = ["vc", "f", "fz", "ap", "ae"];
export function condCorte(c) {
  const r = {};
  for (const k of COND_CORTE) { const v = Number(c?.[k]); if (Number.isFinite(v) && v > 0 && v < 1e6) r[k] = v; }
  return r;
}
export function novoEnsaio(dados = {}) {
  const t = agora();
  return {
    formato: FORMATO, versao: VERSAO_FORMATO, id: id(), criado: t, atualizado: t, gravacao: 0,
    nome: texto(dados.nome || "ensaio", 80), tipo: dados.tipo === "multi" ? "multi" : "mono",
    base: BASES[dados.base] ? dados.base : "tempo",
    criterios: { VBB: Number(dados.criterios?.VBB) || 0, VBBmax: Number(dados.criterios?.VBBmax) || 0 },
    ferramenta: Object.fromEntries(Object.entries(dados.ferramenta || {}).map(([k, v]) => [texto(k, 40), texto(v)])),
    condicoes: texto(dados.condicoes, 1000), condCorte: condCorte(dados.condCorte),
    paradas: [],
  };
}

// Medida de uma aresta numa parada.
// m: {aresta, zonas: {C|B|N|U|L1..: {n, media, max}}, vbU?, vbMax?, imagem: {nome, sha256, largura, altura},
//     escala: {mmPorPx, uMmPorPx, modo, plano, h, D, k}, pontos: [{x, y, zona, vb}], arestaRef: {a, b}}
// Valores em mm. Devolve a medida normalizada (copia so os campos conhecidos).
export function medida(m) {
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
  const zonas = {};
  for (const [z, d] of Object.entries(m.zonas || {})) if (d) zonas[texto(z, 4)] = { n: Math.round(num(d.n) || 0), media: num(d.media), max: num(d.max) };
  return {
    aresta: Math.max(1, Math.round(num(m.aresta) || 1)), zonas, vbU: num(m.vbU), vbMax: num(m.vbMax), fonte: m.fonte === "digitado" ? "digitado" : "imagem",
    imagem: { nome: texto(m.imagem?.nome, 200), sha256: /^[0-9a-f]{64}$/.test(m.imagem?.sha256 || "") ? m.imagem.sha256 : "", largura: num(m.imagem?.largura), altura: num(m.imagem?.altura) },
    escala: m.escala ? { mmPorPx: num(m.escala.mmPorPx), uMmPorPx: num(m.escala.uMmPorPx), modo: texto(m.escala.modo, 20), plano: texto(m.escala.plano, 20), h: num(m.escala.h), D: num(m.escala.D), k: num(m.escala.k) } : null,
    pontos: (m.pontos || []).slice(0, 500).map((p) => ({ x: num(p.x), y: num(p.y), zona: texto(p.zona, 4), vb: num(p.vb) })),
    arestaRef: m.arestaRef ? { a: { x: num(m.arestaRef.a?.x), y: num(m.arestaRef.a?.y) }, b: { x: num(m.arestaRef.b?.x), y: num(m.arestaRef.b?.y) } } : null,
  };
}

// Medida digitada (VB lido no microscopio ou em outro programa, sem imagem). Valores em mm.
// mono: v1 = VBB (media da zona B), v2 = VBBmax; multi: v1 = VB uniforme (media dos dentes),
// v2 = VB maximo (pior dente). v2 vazio = v1. Lanca Error com a mensagem para o usuario.
export const VB_MAX_DIGITADO = 5;      // mm: acima disso e erro de digitacao (ex.: comprimento no lugar do VB)
export function medidaDigitada(tipo, v1, v2, aresta = 1) {
  const [n1, n2] = NOMES_CRIT[tipo === "multi" ? "multi" : "mono"].map((n) => n.split(" ")[0]);
  const a = Number(v1), b = v2 === "" || v2 === null || v2 === undefined || Number.isNaN(Number(v2)) ? a : Number(v2);
  if (!Number.isFinite(a) || a < 0) throw new Error(`digite o ${n1} (número de 0 ou mais).`);
  if (!Number.isFinite(b) || b < 0) throw new Error(`${n2} inválido.`);
  if (a > VB_MAX_DIGITADO || b > VB_MAX_DIGITADO) throw new Error(`VB acima de ${VB_MAX_DIGITADO} mm: confira a unidade (mm ou µm) e se não foi digitado o comprimento no lugar do VB.`);
  if (b < a) throw new Error(`o ${n2} (${b}) não pode ser menor que o ${n1} (${a}).`);
  const base = { aresta, fonte: "digitado", imagem: {}, escala: null, pontos: [], arestaRef: null };
  return medida(tipo === "multi" ? { ...base, vbU: a, vbMax: b } : { ...base, zonas: { B: { n: 1, media: a, max: b } } });
}

// Acrescenta uma parada (base acumulada > anterior). Devolve um ensaio novo (nao altera o original).
export function adicionarParada(ens, base, medidas, obs = "") {
  const v = Number(base);
  if (!Number.isFinite(v) || v < 0) throw new Error("informe a base de vida acumulada (número de 0 ou mais).");
  const ult = ens.paradas[ens.paradas.length - 1];
  if (ult && !(v > ult.base)) throw new Error(`a base acumulada deve ser maior que a da parada anterior (${ult.base}).`);
  if (!medidas.length) throw new Error("a parada precisa de pelo menos uma aresta medida.");
  const p = { n: ens.paradas.length + 1, quando: agora(), base: v, medidas: medidas.map(medida), obs: texto(obs, 500) };
  return { ...ens, atualizado: agora(), paradas: [...ens.paradas, p] };
}
export function removerUltimaParada(ens) { return { ...ens, atualizado: agora(), paradas: ens.paradas.slice(0, -1) }; }

// Resumo de uma parada. mono: VBB e VBBmax da aresta mais desgastada (zona B).
// multi: uniforme = media do vbU dos dentes; maximo = maior vbMax (ISO 8688-2, 7.4.1).
export function resumoParada(ens, p) {
  if (ens.tipo === "multi") {
    const u = p.medidas.map((m) => m.vbU).filter(Number.isFinite), mx = p.medidas.map((m) => m.vbMax).filter(Number.isFinite);
    const pior = p.medidas.reduce((a, m) => (Number.isFinite(m.vbMax) && (!a || m.vbMax > a.vbMax) ? m : a), null);
    return { n: p.n, base: p.base, c1: u.length ? u.reduce((s, x) => s + x, 0) / u.length : NaN, c2: mx.length ? Math.max(...mx) : NaN, arestas: p.medidas.length, pior: pior ? pior.aresta : null };
  }
  const B = p.medidas.map((m) => m.zonas.B).filter(Boolean);
  const pior = p.medidas.reduce((a, m) => (m.zonas.B && (!a || m.zonas.B.max > a.zonas.B.max) ? m : a), null);
  return { n: p.n, base: p.base, c1: B.length ? Math.max(...B.map((z) => z.media)) : NaN, c2: B.length ? Math.max(...B.map((z) => z.max)) : NaN, arestas: p.medidas.length, pior: pior ? pior.aresta : null };
}
// Nomes dos dois criterios conforme o tipo
export const NOMES_CRIT = { mono: ["VBB", "VBBmax"], multi: ["uniforme (média dos dentes)", "localizado (máximo em um dente)"] };

// Curva de desgaste: [{base, c1, c2}] com a origem (base 0, VB 0) se a primeira parada for > 0.
export function curva(ens) {
  const r = ens.paradas.map((p) => resumoParada(ens, p));
  return r.length && r[0].base > 0 ? [{ base: 0, c1: 0, c2: 0, origem: true }, ...r] : r;
}

// Fim de vida pelo primeiro cruzamento do criterio (interpolacao linear). serie: [{base, v}].
// Devolve {base, entre: [i-1, i], extrapolado: false} ou null se o criterio nao foi atingido.
export function cruzamento(serie, crit) {
  if (!(crit > 0)) return null;
  for (let i = 0; i < serie.length; i++) {
    const v = serie[i].v; if (!Number.isFinite(v) || v < crit) continue;
    if (i === 0) return { base: serie[0].base, entre: [0, 0] };
    const a = serie[i - 1], b = serie[i];
    if (!Number.isFinite(a.v) || b.v === a.v) return { base: b.base, entre: [i - 1, i] };
    return { base: a.base + (b.base - a.base) * (crit - a.v) / (b.v - a.v), entre: [i - 1, i] };
  }
  return null;
}
// Fim de vida do ensaio: o primeiro dos dois criterios a ser atingido (ISO 8688-2, 7.1 e 7.4).
export function fimDeVida(ens) {
  const c = curva(ens), [k1, k2] = [ens.criterios.VBB, ens.criterios.VBBmax];
  const f1 = cruzamento(c.map((x) => ({ base: x.base, v: x.c1 })), k1), f2 = cruzamento(c.map((x) => ({ base: x.base, v: x.c2 })), k2);
  // entre: numeros das paradas (0 = origem, antes da primeira parada)
  const nParada = (f) => f && { ...f, entre: f.entre.map((k) => c[k].n ?? 0) };
  const cands = [f1 && { ...nParada(f1), criterio: 0 }, f2 && { ...nParada(f2), criterio: 1 }].filter(Boolean);
  if (!cands.length) return null;
  return cands.reduce((a, b) => (b.base < a.base ? b : a));
}

// Validacao de um arquivo lido (pode vir de qualquer lugar): estrutura, tipos e limites.
// Devolve {ok, ensaio (normalizado), erros}.
export function validarEnsaio(obj) {
  const erros = [];
  if (!obj || typeof obj !== "object") return { ok: false, erros: ["o arquivo não é um ensaio do LabForce (JSON inválido)."] };
  if (obj.formato !== FORMATO) erros.push("o arquivo não é um ensaio de desgaste do LabForce (campo formato).");
  if (!(obj.versao >= 1 && obj.versao <= VERSAO_FORMATO)) erros.push(`versão do arquivo ${obj.versao} não suportada (esta tela lê até a ${VERSAO_FORMATO}).`);
  if (!Array.isArray(obj.paradas)) erros.push("o arquivo não tem a lista de paradas.");
  if (erros.length) return { ok: false, erros };
  const base = novoEnsaio(obj);
  const ens = { ...base, id: texto(obj.id, 64) || base.id, criado: texto(obj.criado, 40), atualizado: texto(obj.atualizado, 40), gravacao: Math.max(0, Math.round(Number(obj.gravacao) || 0)), paradas: [] };
  let anterior = -Infinity;
  for (const [i, p] of obj.paradas.slice(0, 1000).entries()) {
    const b = Number(p?.base);
    if (!Number.isFinite(b) || b <= anterior) { erros.push(`parada ${i + 1}: base acumulada inválida ou não crescente.`); continue; }
    anterior = b;
    ens.paradas.push({ n: ens.paradas.length + 1, quando: texto(p.quando, 40), base: b, medidas: (p.medidas || []).slice(0, 100).map(medida), obs: texto(p.obs, 500) });
  }
  return { ok: !erros.length, ensaio: ens, erros };
}

// Serializa para gravar: incrementa o contador de gravacoes (detecta arquivo antigo na retomada).
export function paraGravar(ens) {
  const e = { ...ens, gravacao: (ens.gravacao || 0) + 1, atualizado: agora() };
  return { ensaio: e, json: JSON.stringify(e, null, 1) };
}
// Compara o arquivo aberto com a copia guardada no navegador (mesmo id): qual e mais recente.
export function compararCopias(arquivo, copia) {
  if (!copia || copia.id !== arquivo.id) return { situacao: "sem-copia" };
  if (copia.gravacao > arquivo.gravacao) return { situacao: "arquivo-antigo", arquivo: arquivo.gravacao, copia: copia.gravacao, quandoCopia: copia.atualizado };
  return { situacao: "ok" };
}

// CSV da curva (separador ;, virgula decimal)
export function csvCurva(ens) {
  const v = (x, d = 4) => (Number.isFinite(x) ? x.toFixed(d).replace(".", ",") : "");
  const [n1, n2] = NOMES_CRIT[ens.tipo], b = BASES[ens.base];
  const L = [`parada;${b.rot} [${b.un}];${n1} [mm];${n2} [mm];arestas medidas;aresta mais desgastada;observacao`];
  for (const p of ens.paradas) { const r = resumoParada(ens, p); L.push([p.n, v(p.base, 4), v(r.c1), v(r.c2), r.arestas, r.pior ?? "", p.obs.replace(/[;\r\n]+/g, ", ")].join(";")); }
  const f = fimDeVida(ens);
  L.push("", f ? `fim de vida;${v(f.base, 4)};criterio ${NOMES_CRIT[ens.tipo][f.criterio]} = ${v([ens.criterios.VBB, ens.criterios.VBBmax][f.criterio], 3)} mm;interpolado entre as paradas ${f.entre[0]} e ${f.entre[1]};;;` : "fim de vida;não atingido;;;;;");
  return L.join("\r\n") + "\r\n";
}
