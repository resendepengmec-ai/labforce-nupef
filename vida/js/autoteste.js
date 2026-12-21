// autoteste.js - verificacao do modulo de vida da ferramenta (Node e navegador).
// Referencias da regressao: NumPy 2 (lstsq) e SciPy 1.18 (t de Student), calculadas fora do modulo.
import { mmq, ajustarCurva, vidaEnsaio, ajustarTaylor, preverVida, vcParaVida } from "./taylor.js";
import { exemploEstudo, lerEnsaioDesgaste, montarPontos, novoEstudo, validarEstudo, paraGravarEstudo, compararCopias } from "./estudo.js";
import { novoEnsaio, adicionarParada } from "../../desgaste/js/ensaio.js";

export async function autoteste() {
  const falhas = []; let nOK = 0;
  const ok = (c, msg) => { if (c) nOK++; else falhas.push(msg); };
  const perto = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${msg}: obtido ${a}, esperado ${b}`);

  // minimos quadrados em reta exata
  const R = mmq([[1, 0], [1, 1], [1, 2], [1, 3]], [1, 3, 5, 7]);
  perto(R.beta[0], 1, 1e-12, "mmq: intercepto"); perto(R.beta[1], 2, 1e-12, "mmq: inclinacao"); perto(R.r2, 1, 1e-12, "mmq: R2 = 1");

  // Taylor simples exato: vc · T^0,25 = 400
  const exato = [150, 200, 250, 300].map((vc) => ({ vc, T: (400 / vc) ** 4 }));
  const Te = ajustarTaylor(exato);
  perto(Te.n, 0.25, 1e-10, "Taylor exato: n"); perto(Te.C, 400, 1e-8, "Taylor exato: C"); perto(Te.r2, 1, 1e-12, "Taylor exato: R2");
  perto(vcParaVida(Te, 15), 400 / 15 ** 0.25, 1e-10, "vc para T = 15 min");

  // Taylor simples com dispersao: comparado com NumPy/SciPy
  const ds = [[150, 42.1], [180, 24.3], [220, 10.9], [260, 6.2], [300, 3.4]].map(([vc, T]) => ({ vc, T }));
  const Ts = ajustarTaylor(ds);
  perto(Ts.coef[0].valor, 22.045876077731943, 1e-10, "simples: ln K"); perto(Ts.coef[1].valor, -3.643173284453883, 1e-10, "simples: expoente de vc");
  perto(Ts.coef[0].ep, 0.5550489605070024, 1e-9, "simples: erro-padrao de ln K"); perto(Ts.coef[1].ep, 0.10320575598794697, 1e-9, "simples: erro-padrao do expoente");
  perto(Ts.r2, 0.9975982648093589, 1e-12, "simples: R2"); perto(Ts.n, 0.2744859829388822, 1e-10, "simples: n"); perto(Ts.C, 424.6579260469018, 1e-8, "simples: C");
  perto(Ts.tq, 3.1824463052837078, 1e-8, "simples: t(0,975; 3)");
  perto(Ts.icN[0], 0.2517864207980851, 1e-8, "simples: IC de n (inferior)"); perto(Ts.icN[1], 0.3016840145632977, 1e-8, "simples: IC de n (superior)");
  const Ps = preverVida(Ts, { vc: 200 });
  perto(Ps.T, 15.53643320902245, 1e-9, "previsao em 200 m/min"); perto(Ps.icMedia[0], 14.26803187076824, 1e-7, "IC da media (inferior)"); perto(Ps.icMedia[1], 16.917593053106827, 1e-7, "IC da media (superior)");
  perto(Ps.icPrev[0], 12.702277990310984, 1e-7, "intervalo de previsao (inferior)"); perto(Ps.icPrev[1], 19.002950261562177, 1e-7, "intervalo de previsao (superior)");
  ok(Ps.fora.length === 0 && preverVida(Ts, { vc: 350 }).fora[0] === "vc", "previsao fora da faixa de vc marcada");

  // Taylor estendido (vc, f, ap): fatorial 2^3 com 2 centrais, comparado com NumPy/SciPy
  const vcs = [150, 250, 150, 250, 150, 250, 150, 250, 200, 200], fs = [0.1, 0.1, 0.2, 0.2, 0.1, 0.1, 0.2, 0.2, 0.15, 0.15], aps = [1, 1, 1, 1, 2, 2, 2, 2, 1.5, 1.5];
  const Tx = [60.2, 7.9, 21.5, 2.95, 41.0, 5.3, 14.6, 2.1, 8.7, 9.4];
  const Ex = ajustarTaylor(vcs.map((vc, i) => ({ vc, f: fs[i], ap: aps[i], T: Tx[i] })), ["vc", "f", "ap"]);
  [20.389836365003784, -3.9108477678697433, -1.4276382830568188, -0.5393559554981457].forEach((b, i) => perto(Ex.coef[i].valor, b, 1e-10, `estendida: coeficiente ${i}`));
  [0.3335817158534317, 0.060877441343993435, 0.04480727404823803, 0.04480727404823832].forEach((e, i) => perto(Ex.coef[i].ep, e, 1e-9, `estendida: erro-padrao ${i}`));
  perto(Ex.r2, 0.9988725490235268, 1e-12, "estendida: R2");
  const Px = preverVida(Ex, { vc: 180, f: 0.12, ap: 1.2 });
  perto(Px.T, 20.279404878120634, 1e-9, "estendida: previsao"); perto(Px.icPrev[0], 18.042811934168647, 1e-7, "estendida: previsao (inferior)"); perto(Px.icPrev[1], 22.793246624265286, 1e-7, "estendida: previsao (superior)");

  // erros de montagem
  ok(/ensaios válidos/.test(ajustarTaylor([{ vc: 200, T: 10 }]).erro), "um ensaio so: recusado");
  ok(/mesmo valor/.test(ajustarTaylor([{ vc: 200, f: 0.1, T: 10 }, { vc: 250, f: 0.1, T: 5 }, { vc: 300, f: 0.1, T: 3 }], ["vc", "f"]).erro), "variavel constante: recusada");
  ok(/variam juntas/.test(ajustarTaylor([{ vc: 100, f: 0.1, T: 10 }, { vc: 200, f: 0.2, T: 5 }, { vc: 300, f: 0.3, T: 3 }, { vc: 400, f: 0.4, T: 2 }], ["vc", "f"]).erro), "variaveis proporcionais: singular");
  ok(/não é negativo/.test(ajustarTaylor([{ vc: 100, T: 2 }, { vc: 200, T: 5 }, { vc: 300, T: 9 }]).aviso), "vida crescendo com vc: aviso");

  // vida de um ensaio
  const cur = [{ base: 0, v: 0 }, { base: 2, v: 0.12 }, { base: 5, v: 0.215 }, { base: 9, v: 0.33 }, { base: 12, v: 0.43 }];
  perto(vidaEnsaio(cur, 0.3, "interp").T, 5 + 4 * (0.3 - 0.215) / (0.33 - 0.215), 1e-12, "interpolacao (mesmo valor do modulo de desgaste)");
  const ex = vidaEnsaio(cur, 0.5, "interp");
  perto(ex.T, 12 + (0.5 - 0.43) / ((0.43 - 0.33) / 3), 1e-12, "extrapolacao pela reta das 2 ultimas paradas"); ok(ex.extrapolado, "extrapolacao marcada");
  ok(/3×/.test(vidaEnsaio(cur, 2, "interp").erro), "extrapolacao longa recusada");
  const q = [0, 2, 4, 6, 8, 10].map((t) => ({ base: t, v: 0.02 * t + 0.001 * t * t }));
  perto(vidaEnsaio(q, 0.3, "poli2").T, (-0.02 + Math.sqrt(0.0004 + 0.0012)) / 0.002, 1e-9, "polinomio de grau 2 exato");
  const pw = [0, 1, 3, 6, 10].map((t) => ({ base: t, v: t ? 0.08 * t ** 0.6 : 0 }));
  perto(vidaEnsaio(pw, 0.3, "potencia").T, (0.3 / 0.08) ** (1 / 0.6), 1e-9, "potencia exata");
  const c3 = ajustarCurva([0, 1, 2, 3, 4, 5].map((t) => ({ base: t, v: 0.1 + 0.05 * t - 0.01 * t * t + 0.002 * t ** 3 })), "poli3");
  perto(c3.f(2.5), 0.1 + 0.125 - 0.0625 + 0.03125, 1e-10, "polinomio de grau 3 exato");
  ok(/insuficientes/.test(vidaEnsaio(cur.slice(0, 3), 0.3, "poli3").erro), "grau 3 com poucos pontos: recusado");

  // leitura de um ensaio do modulo de desgaste e montagem dos pontos do Taylor
  let e = novoEnsaio({ nome: "T1", tipo: "mono", base: "tempo", criterios: { VBB: 0.3, VBBmax: 0.6 } });
  const m = (vbb, max) => ({ aresta: 1, zonas: { B: { n: 3, media: vbb, max } } });
  e = adicionarParada(e, 2, [m(0.12, 0.14)]); e = adicionarParada(e, 5, [m(0.215, 0.25)]); e = adicionarParada(e, 9, [m(0.33, 0.4)]);
  const L = lerEnsaioDesgaste(JSON.stringify(e), "T1.desgaste.json");
  ok(L.ok && L.ensaio.curva.length === 4 && L.ensaio.base === "tempo", "ensaio do desgaste lido (curva com a origem)");
  const pts = montarPontos([{ ...L.ensaio, cond: { vc: 200 }, usar: true }], { qual: 0, valor: 0.3, metodo: "interp" });
  perto(pts.pontos[0].T, 5 + 4 * (0.3 - 0.215) / (0.33 - 0.215), 1e-12, "vida do ensaio lido pelo criterio do estudo");
  ok(!lerEnsaioDesgaste("{}", "x.json").ok, "arquivo que nao e ensaio: recusado");

  // exemplo da tela: recupera o Taylor usado para gerar os dados
  const Z = exemploEstudo(), Pz = montarPontos(Z.ensaios, Z.criterio), Tz = ajustarTaylor(Pz.pontos, ["vc"]);
  ok(Pz.pontos.length === 5 && Math.abs(Tz.n - 0.25) < 0.02 && Math.abs(Tz.C / 400 - 1) < 0.05, `exemplo: n ${Tz.n} e C ${Tz.C} perto de 0,25 e 400`);

  // condicoes de corte numericas do ensaio de desgaste tem prioridade sobre o texto
  { const ec = novoEnsaio({ nome: "C", condicoes: "vc 150 m/min; f 0,1", condCorte: { vc: 200, ap: 1.5 } });
    const Lc = lerEnsaioDesgaste(JSON.stringify(adicionarParada(ec, 3, [m(0.2, 0.25)])), "C.desgaste.json").ensaio;
    ok(Lc.cond.vc === 200 && Lc.cond.f === 0.1 && Lc.cond.ap === 1.5 && Lc.condDoArquivo.join() === "vc,ap", "condicoes: campos numericos do desgaste antes do texto"); }

  // estudo gravado: ida e volta, contador, limpeza de dados e copia mais recente
  { const st = novoEstudo({ nome: "Estudo A", processo: "fresamento", modelo: "estendida", varsExt: ["fz", "xx"], criterio: { qual: 1, valor: 0.5, metodo: "poli2" }, ensaios: [...Z.ensaios, { origem: "manual", nome: "M", Tmanual: 12, cond: { vc: 180, f: -2 }, lixo: 1 }, { origem: "manual", nome: "N", Tmanual: NaN, cond: { vc: NaN } }] });
    const g1 = paraGravarEstudo(st), V = validarEstudo(JSON.parse(g1.json));
    ok(V.ok && V.estudo.gravacao === 1 && V.estudo.processo === "fresamento" && V.estudo.varsExt.join() === "fz" && V.estudo.criterio.metodo === "poli2", "estudo: gravado e lido");
    const M = V.estudo.ensaios[5];
    ok(V.estudo.ensaios.length === 7 && Number.isNaN(V.estudo.ensaios[6].Tmanual) && !("vc" in V.estudo.ensaios[6].cond) && V.estudo.ensaios[0].curva.length === 6 && M.Tmanual === 12 && M.cond.vc === 180 && !("f" in M.cond) && !("lixo" in M), "estudo: ensaios com curva copiada; campos invalidos descartados");
    const pz = montarPontos(V.estudo.ensaios.slice(0, 5), Z.criterio);
    ok(pz.pontos.length === 5, "estudo lido: vidas recalculadas");
    const g2 = paraGravarEstudo(g1.estudo);
    ok(compararCopias(g1.estudo, g2.estudo).situacao === "arquivo-antigo" && compararCopias(g2.estudo, g1.estudo).situacao === "ok", "estudo: arquivo mais antigo que a copia detectado");
    ok(!validarEstudo({ formato: "labforce-desgaste", versao: 1 }).ok && !validarEstudo({ formato: "labforce-vida", versao: 9 }).ok, "estudo: formato e versao conferidos"); }

  // grupo (meio): so os ensaios do grupo entram; grupo e avisos sobrevivem a gravacao
  { const G = Z.ensaios.map((e, i) => ({ ...e, grupo: i < 3 ? "Seco" : "MQL", avisos: i === 0 ? ["teste"] : undefined }));
    ok(montarPontos(G, Z.criterio, "Seco").pontos.length === 3 && montarPontos(G, Z.criterio, "").pontos.length === 5, "grupo: filtra os ensaios do ajuste");
    const V = validarEstudo(JSON.parse(paraGravarEstudo(novoEstudo({ grupo: "Seco", ensaios: G })).json)).estudo;
    ok(V.grupo === "Seco" && V.ensaios[4].grupo === "MQL" && V.ensaios[0].avisos[0] === "teste" && !("avisos" in V.ensaios[1]), "grupo e avisos gravados no estudo"); }
  return { nOK, falhas };
}
