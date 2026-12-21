// autoteste_ensaio.js - verificacao do registro de ensaio (Node e navegador)
import { condCorte, medidaDigitada, novoEnsaio, adicionarParada, removerUltimaParada, resumoParada, curva, cruzamento, fimDeVida, validarEnsaio, paraGravar, compararCopias, csvCurva } from "./ensaio.js";

export async function autotesteEnsaio() {
  const falhas = []; let nOK = 0;
  const ok = (c, msg) => { if (c) nOK++; else falhas.push(msg); };
  const perto = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, `${msg}: obtido ${a}, esperado ${b}`);
  const sha = "a".repeat(64);
  const mMono = (vbb, vbbmax, aresta = 1) => ({ aresta, zonas: { B: { n: 5, media: vbb, max: vbbmax } }, imagem: { nome: "f.png", sha256: sha, largura: 10, altura: 10 }, escala: { mmPorPx: 0.01, uMmPorPx: 0 } });

  // monocortante: curva e fim de vida por interpolacao (Barbosa et al., 2025, eq. 1)
  let e = novoEnsaio({ nome: "T1", tipo: "mono", base: "tempo", criterios: { VBB: 0.3, VBBmax: 0.6 } });
  ok(e.formato === "labforce-desgaste" && e.paradas.length === 0 && e.gravacao === 0, "novo ensaio vazio");
  e = adicionarParada(e, 2, [mMono(0.10, 0.14)]); e = adicionarParada(e, 5, [mMono(0.18, 0.25)]); e = adicionarParada(e, 9, [mMono(0.26, 0.40)]); e = adicionarParada(e, 12, [mMono(0.34, 0.52)]);
  ok(e.paradas.length === 4 && e.paradas[3].n === 4, "4 paradas numeradas");
  const c = curva(e); ok(c.length === 5 && c[0].origem && c[0].base === 0, "curva com a origem (0, 0)");
  const f = fimDeVida(e);
  perto(f.base, 9 + (12 - 9) * (0.3 - 0.26) / (0.34 - 0.26), 1e-12, "fim de vida: VBB = 0,3 interpolado entre 9 e 12 min (10,5 min)");
  ok(f.criterio === 0 && f.entre[0] === 3 && f.entre[1] === 4, "fim de vida: criterio VBB, entre as paradas 3 e 4");
  let erro = ""; try { adicionarParada(e, 12, [mMono(0.4, 0.6)]); } catch (x) { erro = x.message; }
  ok(/maior que a da parada anterior/.test(erro), "base acumulada precisa crescer");
  erro = ""; try { adicionarParada(e, 20, []); } catch (x) { erro = x.message; }
  ok(/pelo menos uma aresta/.test(erro), "parada sem medida recusada");
  ok(removerUltimaParada(e).paradas.length === 3 && e.paradas.length === 4, "remover a ultima parada nao altera o original");

  // criterio atingido ja na primeira parada; criterio nao atingido
  perto(cruzamento([{ base: 0, v: 0 }, { base: 3, v: 0.5 }], 0.3).base, 1.8, 1e-12, "cruzamento a partir da origem");
  ok(cruzamento([{ base: 0, v: 0 }, { base: 3, v: 0.1 }], 0.3) === null && cruzamento([{ base: 1, v: 0.1 }], 0) === null, "criterio nao atingido ou nulo");

  // multicortante (ISO 8688-2, 7.4.1)
  let m = novoEnsaio({ tipo: "multi", base: "volume", criterios: { VBB: 0.3, VBBmax: 0.5 } });
  const dente = (a, u, mx) => ({ aresta: a, zonas: { U: { n: 3, media: u, max: u } }, vbU: u, vbMax: mx });
  m = adicionarParada(m, 4, [dente(1, 0.12, 0.15), dente(2, 0.14, 0.18), dente(3, 0.10, 0.13)]);
  m = adicionarParada(m, 8, [dente(1, 0.22, 0.30), dente(2, 0.26, 0.55), dente(3, 0.20, 0.28)]);
  const r2 = resumoParada(m, m.paradas[1]);
  perto(r2.c1, (0.22 + 0.26 + 0.20) / 3, 1e-12, "multi: uniforme = media dos dentes"); ok(r2.c2 === 0.55 && r2.pior === 2, "multi: maximo 0,55 no dente 2");
  const fm = fimDeVida(m);
  perto(fm.base, 4 + 4 * (0.5 - 0.18) / (0.55 - 0.18), 1e-12, "multi: fim pelo localizado (0,5 mm) entre 4 e 8 cm3");
  ok(fm.criterio === 1, "multi: o primeiro criterio atingido e o localizado");

  // gravacao, validacao do arquivo e copia do navegador
  const g1 = paraGravar(e); ok(g1.ensaio.gravacao === 1 && JSON.parse(g1.json).gravacao === 1, "gravacao incrementa o contador");
  const v = validarEnsaio(JSON.parse(g1.json));
  ok(v.ok && v.ensaio.paradas.length === 4 && Math.abs(fimDeVida(v.ensaio).base - f.base) < 1e-12, "arquivo gravado e lido de volta: mesmo fim de vida");
  ok(!validarEnsaio({ formato: "outro" }).ok && !validarEnsaio(null).ok && !validarEnsaio({ formato: "labforce-desgaste", versao: 99, paradas: [] }).ok, "arquivo estranho ou de versao futura recusado");
  const ruim = JSON.parse(g1.json); ruim.paradas[2].base = 1; ruim.paradas[0].medidas[0].imagem.sha256 = "<script>"; ruim.nome = "x".repeat(500);
  const vr = validarEnsaio(ruim);
  ok(!vr.ok && vr.erros.some((x) => /parada 3/.test(x)) && vr.ensaio.paradas[0].medidas[0].imagem.sha256 === "" && vr.ensaio.nome.length === 80, "validacao: base nao crescente apontada; sha invalido descartado; texto limitado");
  const g2 = paraGravar(g1.ensaio);
  ok(compararCopias(g1.ensaio, g2.ensaio).situacao === "arquivo-antigo" && compararCopias(g2.ensaio, g1.ensaio).situacao === "ok" && compararCopias(g1.ensaio, { id: "x" }).situacao === "sem-copia", "copia do navegador mais nova que o arquivo e detectada");

  // CSV
  const csv = csvCurva(e).split("\r\n");
  ok(csv[0].startsWith("parada;tempo de corte [min];VBB [mm]") && csv.length >= 7 && /fim de vida;10,5000/.test(csv.join("\n")), "CSV da curva com o fim de vida");
  // condicoes de corte numericas (opcionais; lidas pelo modulo de vida)
  const ec = novoEnsaio({ nome: "C", condCorte: { vc: 200, f: "0.15", ap: -1, ae: "x", fz: 1e9 } });
  ok(ec.condCorte.vc === 200 && ec.condCorte.f === 0.15 && !("ap" in ec.condCorte) && !("ae" in ec.condCorte) && !("fz" in ec.condCorte), "condicoes de corte: so numeros positivos");
  const vc2 = validarEnsaio(JSON.parse(paraGravar(ec).json));
  ok(vc2.ok && vc2.ensaio.condCorte.vc === 200 && JSON.stringify(validarEnsaio({ formato: "labforce-desgaste", versao: 1, paradas: [] }).ensaio.condCorte) === "{}", "condicoes de corte: gravadas e lidas; arquivo antigo sem elas");
  ok(JSON.stringify(condCorte(null)) === "{}", "condicoes de corte vazias");

  // VB digitado (sem imagem): mesmo calculo de fim de vida; dados da dissertacao (vc 160, f 0,1, seco)
  { let e = novoEnsaio({ nome: "dig", base: "comprimento", criterios: { VBB: 0.3, VBBmax: 0.6 } });
    for (const [L, vb] of [[24.51, 0.166], [52.796, 0.205], [92.645, 0.289], [98.956, 0.326]]) e = adicionarParada(e, L, [medidaDigitada("mono", vb, "")]);
    const f = fimDeVida(e), r = resumoParada(e, e.paradas[0]);
    ok(f && Math.abs(f.base - 94.52124324324325) < 1e-9 && r.c1 === 0.166 && r.c2 === 0.166, `VB digitado: fim de vida ${f?.base} = 94,521 mm da planilha`);
    const v = validarEnsaio(JSON.parse(paraGravar(e).json));
    ok(v.ok && v.ensaio.paradas[3].medidas[0].fonte === "digitado" && validarEnsaio(JSON.parse(paraGravar(adicionarParada(novoEnsaio({}), 1, [{ aresta: 1, zonas: {} }])).json)).ensaio.paradas[0].medidas[0].fonte === "imagem", "VB digitado: fonte gravada; antigos = imagem");
    const m = medidaDigitada("multi", 0.2, 0.35, 3);
    ok(m.vbU === 0.2 && m.vbMax === 0.35 && m.aresta === 3, "VB digitado multicortante: uniforme e maximo");
    const erro = (fn) => { try { fn(); return ""; } catch (x) { return x.message; } };
    ok(/unidade/.test(erro(() => medidaDigitada("mono", 21.928, ""))) && /menor/.test(erro(() => medidaDigitada("mono", 0.3, 0.2))) && /digite/.test(erro(() => medidaDigitada("mono", NaN, ""))), "VB digitado: erros de digitacao recusados (21,928 mm, maximo < medio, vazio)"); }
  return { nOK, falhas };
}
