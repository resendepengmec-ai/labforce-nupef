// estudo.js - estudo de vida: ensaios (do modulo de desgaste ou vida informada), criterio e
// montagem dos pontos para a equacao de Taylor. Sem DOM.
import { validarEnsaio, curva, BASES, compararCopias, COND_CORTE } from "../../desgaste/js/ensaio.js";
import { vidaEnsaio, METODOS, PROCESSOS } from "./taylor.js";

export { BASES, compararCopias };
const num = (s) => { const v = Number(String(s ?? "").trim().replace(",", ".")); return Number.isFinite(v) ? v : NaN; };

// Condicoes de corte lidas do texto livre do ensaio (ex.: "vc 200 m/min; f 0,15 mm; ap 1"):
// so preenche os campos; o usuario confere na tabela.
export function condicoesDoTexto(txt) {
  const c = {};
  for (const k of ["vc", "fz", "f", "ap", "ae"]) {
    const m = String(txt || "").match(new RegExp(`(?:^|[^a-z])${k}\\s*[=:]?\\s*(\\d+(?:[.,]\\d+)?)`, "i"));
    if (m) c[k] = num(m[1]);
  }
  return c;
}

// Ensaio do modulo de desgaste (.desgaste.json) -> ensaio do estudo. Devolve {ok, ensaio, erros}.
export function lerEnsaioDesgaste(texto, arquivo) {
  let obj; try { obj = JSON.parse(texto); } catch { return { ok: false, erros: [`${arquivo}: não é um JSON válido.`] }; }
  const v = validarEnsaio(obj);
  if (!v.ok) return { ok: false, erros: v.erros.map((e) => `${arquivo}: ${e}`) };
  const e = v.ensaio;
  if (!e.paradas.length) return { ok: false, erros: [`${arquivo}: o ensaio não tem paradas.`] };
  return {
    ok: true, ensaio: {
      id: e.id, nome: e.nome, arquivo, origem: "desgaste", tipo: e.tipo, base: e.base, criteriosOrig: e.criterios,
      curva: curva(e).map((p) => ({ base: p.base, c1: p.c1, c2: p.c2 })), condicoes: e.condicoes, ferramenta: e.ferramenta,
      cond: { ...condicoesDoTexto(e.condicoes), ...e.condCorte }, condDoArquivo: Object.keys(e.condCorte || {}), usar: true,
    },
  };
}
// Ensaio sem curva: vida medida informada pelo usuario
export function ensaioManual(nome, T, base = "tempo", cond = {}) {
  return { id: `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, nome: String(nome || "ensaio").slice(0, 80), origem: "manual", base, Tmanual: num(T), cond: { ...cond }, usar: true };
}

// Vida de cada ensaio pelo criterio do estudo e pontos para o Taylor.
// criterio: {qual: 0 (VBB / uniforme) | 1 (VBBmax / localizado), valor [mm], metodo}
// Devolve {pontos: [{id, nome, T, extrapolado, vc, f, ...}], vidas: {id: resultado}, base, erros}.
// grupo (opcional): so os ensaios desse grupo (ex.: meio lubrirrefrigerante) entram no ajuste
export const noGrupo = (e, grupo) => !grupo || (e.grupo || "") === grupo;
export function montarPontos(ensaios, criterio, grupo = "") {
  const usados = ensaios.filter((e) => e.usar && noGrupo(e, grupo)), erros = [], vidas = {}, pontos = [];
  const bases = new Set(usados.map((e) => e.base));
  if (bases.size > 1) erros.push(`os ensaios usam bases de vida diferentes (${[...bases].map((b) => BASES[b]?.rot ?? b).join(", ")}): o ajuste usa uma base só.`);
  for (const e of usados) {
    let r;
    if (e.origem === "manual") r = e.Tmanual > 0 ? { T: e.Tmanual, extrapolado: false, metodo: "informada" } : { T: NaN, erro: "vida não informada" };
    else r = vidaEnsaio(e.curva.map((p) => ({ base: p.base, v: criterio.qual === 1 ? p.c2 : p.c1 })), criterio.valor, criterio.metodo);
    vidas[e.id] = r;
    if (r.T > 0) pontos.push({ id: e.id, nome: e.nome, T: r.T, extrapolado: !!r.extrapolado, ...e.cond });
  }
  return { pontos, vidas, base: bases.size === 1 ? [...bases][0] : null, erros };
}

// Exemplo sintetico: 5 ensaios de torneamento gerados por vc · T^0,25 = 400 (T em min) e uma
// curva de desgaste VB = 0,3 (t/T)^0,6 com pequena variacao deterministica; criterio 0,3 mm.
export function exemploEstudo() {
  const ensaios = [150, 190, 230, 260, 300].map((vc, k) => {
    const T = (400 / vc) ** 4, paradas = [0.2, 0.45, 0.7, 0.9, 1.1].map((fr) => fr * T * (1 + 0.03 * Math.sin(3 * k + fr * 7)));
    const curva = [{ base: 0, c1: 0, c2: 0 }, ...paradas.map((t) => { const v = 0.3 * (t / T) ** 0.6 * (1 + 0.015 * Math.cos(5 * k + t)); return { base: +t.toFixed(3), c1: v, c2: 1.35 * v }; })];
    return { id: `ex${k}`, nome: `vc${vc}`, arquivo: "exemplo", origem: "desgaste", tipo: "mono", base: "tempo", criteriosOrig: { VBB: 0.3, VBBmax: 0.6 }, curva, condicoes: `vc ${vc} m/min; f 0,15 mm; ap 1,0 mm`, cond: { vc, f: 0.15, ap: 1 }, usar: true };
  });
  return { processo: "torneamento", vars: ["vc"], criterio: { qual: 0, valor: 0.3, metodo: "interp" }, ensaios };
}

// ---- estudo gravado (formato labforce-vida) ---------------------------------------------------
// {formato, versao, id, nome, criado, atualizado, gravacao, processo, modelo, varsExt, criterio,
//  ensaios: [...]} . Os ensaios guardam a curva copiada do .desgaste.json: o estudo nao depende do
// lugar dos arquivos de desgaste.
export const FORMATO_VIDA = "labforce-vida", VERSAO_VIDA = 1;
const agora = () => new Date().toISOString();
const txt = (v, max = 200) => String(v ?? "").slice(0, max);
const fin = (v) => (v !== null && v !== "" && typeof v !== "boolean" && Number.isFinite(Number(v)) ? Number(v) : NaN);   // JSON guarda NaN como null
const idNovo = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
const VARS_TODAS = ["vc", "f", "fz", "ap", "ae"];

// normaliza um ensaio do estudo (dados vindos de arquivo: so campos conhecidos, tipos e limites)
function ensaioLimpo(e) {
  const cond = {};
  for (const k of VARS_TODAS) { const v = fin(e?.cond?.[k]); if (v > 0 && v < 1e6) cond[k] = v; }
  const r = { id: txt(e?.id, 64) || idNovo(), nome: txt(e?.nome, 80) || "ensaio", origem: e?.origem === "manual" ? "manual" : "desgaste", base: BASES[e?.base] ? e.base : "tempo", cond, usar: e?.usar !== false, grupo: txt(e?.grupo, 40).trim() };
  const av = (Array.isArray(e?.avisos) ? e.avisos : []).slice(0, 12).map((a) => txt(a, 300)).filter(Boolean);
  if (av.length) r.avisos = av;
  if (r.origem === "manual") r.Tmanual = fin(e?.Tmanual);
  else {
    Object.assign(r, { arquivo: txt(e?.arquivo, 200), tipo: e?.tipo === "multi" ? "multi" : "mono", condicoes: txt(e?.condicoes, 1000),
      criteriosOrig: { VBB: fin(e?.criteriosOrig?.VBB), VBBmax: fin(e?.criteriosOrig?.VBBmax) },
      curva: (Array.isArray(e?.curva) ? e.curva : []).slice(0, 1000).map((p) => ({ base: fin(p?.base), c1: fin(p?.c1), c2: fin(p?.c2) })).filter((p) => Number.isFinite(p.base)),
      condDoArquivo: (Array.isArray(e?.condDoArquivo) ? e.condDoArquivo : []).filter((k) => COND_CORTE.includes(k)) });
  }
  return r;
}
export function novoEstudo(d = {}) {
  const t = agora();
  return {
    formato: FORMATO_VIDA, versao: VERSAO_VIDA, id: txt(d.id, 64) || idNovo(), criado: txt(d.criado, 40) || t, atualizado: txt(d.atualizado, 40) || t,
    gravacao: Math.max(0, Math.round(fin(d.gravacao) || 0)), nome: txt(d.nome, 80) || "estudo",
    processo: PROCESSOS[d.processo] ? d.processo : "torneamento", modelo: d.modelo === "estendida" ? "estendida" : "simples",
    varsExt: (Array.isArray(d.varsExt) ? d.varsExt : []).filter((v) => VARS_TODAS.includes(v)),
    grupo: txt(d.grupo, 40).trim(),
    criterio: { qual: d.criterio?.qual === 1 ? 1 : 0, valor: fin(d.criterio?.valor) > 0 ? fin(d.criterio.valor) : 0.3, metodo: METODOS[d.criterio?.metodo] ? d.criterio.metodo : "interp" },
    ensaios: (Array.isArray(d.ensaios) ? d.ensaios : []).slice(0, 500).map(ensaioLimpo),
  };
}
export function validarEstudo(obj) {
  if (!obj || typeof obj !== "object") return { ok: false, erros: ["o arquivo não é um estudo de vida do LabForce."] };
  const erros = [];
  if (obj.formato !== FORMATO_VIDA) erros.push("o arquivo não é um estudo de vida do LabForce (campo formato).");
  else if (!(obj.versao >= 1 && obj.versao <= VERSAO_VIDA)) erros.push(`versão do arquivo ${obj.versao} não suportada (esta tela lê até a ${VERSAO_VIDA}).`);
  if (erros.length) return { ok: false, erros };
  return { ok: true, estudo: novoEstudo(obj), erros: [] };
}
export function paraGravarEstudo(est) {
  const e = { ...est, gravacao: (est.gravacao || 0) + 1, atualizado: agora() };
  return { estudo: e, json: JSON.stringify(e, null, 1) };
}
