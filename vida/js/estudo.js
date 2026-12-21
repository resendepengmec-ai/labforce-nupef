// estudo.js - estudo de vida: ensaios (do modulo de desgaste ou vida informada), criterio e
// montagem dos pontos para a equacao de Taylor. Sem DOM.
import { validarEnsaio, curva, BASES } from "../../desgaste/js/ensaio.js";
import { vidaEnsaio } from "./taylor.js";

export { BASES };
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
      cond: condicoesDoTexto(e.condicoes), usar: true,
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
export function montarPontos(ensaios, criterio) {
  const usados = ensaios.filter((e) => e.usar), erros = [], vidas = {}, pontos = [];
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
