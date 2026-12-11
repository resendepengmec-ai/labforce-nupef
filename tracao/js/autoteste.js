// autoteste.js - verificacao do modulo de tracao com curvas sinteticas de resposta conhecida.
// Roda no navegador (manual, secao 6) e no Node (testes/teste_tracao.js).
import { lerTabela, adivinharColunas, analisarCurva, areaInicial, areaFinal, indiceRuptura, regressao } from "./nucleo.js";
import { prepararEnsaio, analisarFaixa, PADRAO, estatisticaCPs, cabResultados, ascii } from "./analise.js";

// Metal de Ramberg-Osgood: eps = s/E + 0,002 (s/Rp)^m -> a 0,2 % de deformacao plastica, s = Rp (exato).
// Sobe ate Rm, estricao (s cai 15 % em 6 % de deformacao) e ruptura (queda brusca).
export function metalSintetico({ E = 200000, Rp = 350, m = 12, Rm = 480, S0 = 50, L0 = 50, toe = 0, F0 = 0, C = 0, dsig = 0.5, patamar = null } = {}) {
  const s = [], e = [];
  if (patamar) {             // escoamento descontinuo: elastico ate ReH, queda a ReL, patamar, encruamento ate Rm
    const { ReH, ReL, Ae } = patamar;
    for (let v = 0; v <= ReH; v += dsig) { s.push(v); e.push(v / E); }
    const eH = ReH / E;
    for (let k = 1; k <= 10; k++) { const v = ReH - (ReH - ReL * 0.985) * k / 10; s.push(v); e.push(eH + 0.0002 * k / 10); }
    for (let k = 1; k <= 200; k++) { s.push(ReL + 0.6 * Math.sin(k * 1.3)); e.push(eH + 0.0002 + Ae * k / 200); }
    const e1 = e[e.length - 1];
    for (let k = 1; k <= 400; k++) { const f = k / 400; s.push(ReL + (Rm - ReL) * Math.sin(f * Math.PI / 2)); e.push(e1 + 0.15 * f); }
  } else {
    for (let v = 0; v <= Rm; v += dsig) { s.push(v); e.push(v / E + 0.002 * (v / Rp) ** m); }
  }
  const eM = e[e.length - 1];
  for (let k = 1; k <= 120; k++) { s.push(Rm * (1 - 0.15 * (k / 120) ** 2)); e.push(eM + 0.06 * k / 120); }
  s.push(Rm * 0.05); e.push(e[e.length - 1] + 0.0005);
  // forca e alongamento medidos: o registro comeca na pre-carga F0; folga (pe da curva, some ate ~15 % de Rp)
  // e flexibilidade da maquina C [mm/N] entram no alongamento
  const ini = F0 > 0 ? s.findIndex((v) => v * S0 >= F0) : 0, ss = s.slice(ini), ee = e.slice(ini);
  const F = ss.map((v) => v * S0), x = ee.map((v, i) => v * L0 + F[i] * C + toe * (1 - Math.exp(-(F[i] - F[0]) / (0.03 * Rp * S0))));
  return { F: Float64Array.from(F), x: Float64Array.from(x), t: Float64Array.from(F, (_, i) => i * 0.05) };
}

export async function autoteste() {
  let nOK = 0;
  const falhas = [];
  const ok = (c, msg) => { if (c) nOK++; else falhas.push(msg); };
  const perto = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol * Math.max(Math.abs(b), 1e-12), `${msg}: ${a} != ${b}`);
  const q0 = { material: "metal", def: false, base: 50, offset: 0.002, folga: true, eMetodo: "auto", e1: 0.0005, e2: 0.0025 };
  const g0 = { forma: "circular", d0: Math.sqrt(4 * 50 / Math.PI), L0: 50 };
  // barra final na ruptura detectada (como a sugestao da tela): as contas usam a faixa marcada
  const fim = (F) => indiceRuptura(F, 0, F.length - 1).i;

  // leitura: Windows-1252 do Tesc (Emic) com caractere nulo; ; e virgula decimal; colunas pelo nome
  const tesc = "Tempo(s)\tDeformação(mm)\tForça(N)\r\n\u0000 0.016667 \t0.00000 \t1322.1 \r\n0.40000 \t0.00023386 \t1344.6 \r\n" + Array.from({ length: 20 }, (_, i) => `${(0.5 + i * 0.05).toFixed(5)} \t${(0.001 * i).toFixed(5)} \t${1350 + 20 * i} `).join("\r\n");
  const bytes = Uint8Array.from(tesc, (ch) => (ch === "ç" ? 0xe7 : ch === "ã" ? 0xe3 : ch.charCodeAt(0)));
  const T = lerTabela(bytes);
  ok(T.N === 22 && T.sep === "\t" && !T.decVirg && T.nomes[1] === "Deformação(mm)" && T.unidades[2] === "n", "leitura Tesc: Windows-1252, NUL, tabulacao, nomes e unidades");
  const m = adivinharColunas(T.nomes);
  ok(m.tempo === 0 && m.along === 1 && m.forca === 2, "colunas pelo nome: tempo, alongamento, forca");
  const csv = "Carga [kN];Alongamento [mm]\n0,10;0,000\n0,20;0,010\n" + Array.from({ length: 10 }, (_, i) => `${(0.3 + i * 0.1).toFixed(2).replace(".", ",")};${(0.02 + i * 0.01).toFixed(3).replace(".", ",")}`).join("\n");
  const T2 = lerTabela(csv), m2 = adivinharColunas(T2.nomes);
  ok(T2.sep === ";" && T2.decVirg && m2.forca === 0 && m2.along === 1 && m2.tempo === -1 && T2.unidades[0] === "kn", "leitura CSV: ; e virgula decimal, kN, sem tempo");
  const E2 = prepararEnsaio(csv, "csv", { ...PADRAO }, []);
  perto(E2.F[0], 100, 1e-12, "kN convertido para N"); ok(E2.semTempo && E2.t[3] === 3, "sem coluna de tempo: eixo = numero da amostra");

  // geometria
  perto(areaInicial({ forma: "circular", d0: 6.8 }), 36.316811, 1e-6, "S0 circular d0 = 6,8 mm");
  perto(areaInicial({ forma: "retangular", a0: 2, b0: 12.5 }), 25, 1e-12, "S0 retangular");
  perto(areaInicial({ forma: "tubo", D0: 20, a0: 2 }), Math.PI * (400 - 256) / 4, 1e-12, "S0 tubo");
  perto(areaFinal({ forma: "circular", du: 4 }), 4 * Math.PI, 1e-12, "Su circular");
  const rg = regressao(Float64Array.from([0, 1, 2, 3]), Float64Array.from([1, 3, 5, 7]), 0, 3);
  ok(rg.E === 2 && rg.c === 1 && rg.r2 === 1, "regressao exata");

  // metal ideal (sem folga, sem maquina): E, Rp0,2, Rm, Ag
  {
    const c = metalSintetico(), R = analisarCurva(c.F, c.x, 0, fim(c.F), g0, q0);
    perto(R.E, 200000, 0.002, "metal: E = 200 GPa");
    perto(R.Rp.s, 350, 0.003, "metal: Rp0,2 = 350 MPa");
    perto(R.sm, 480, 1e-9, "metal: Rm = 480 MPa");
    perto(R.Ag, 0.002 * (480 / 350) ** 12, 0.01, "metal: Ag = parcela plastica em Fm");
    const iR = fim(c.F);
    ok(R.ruptura.i === iR && R.sf > 0.8 * 480, "metal: faixa ate a ruptura detectada (ponto antes da queda)");
    ok(R.n === iR + 1, "metal: todos os pontos da faixa nas contas");
    perto(R.Acurva, R.ef - R.sf / R.E, 1e-12, "metal: A pela curva = At - sigma_f/E");
    ok(R.hollomon && R.hollomon.n > 0.03 && R.hollomon.n < 0.15, `metal: n de Hollomon plausivel (${R.hollomon?.n})`);
    ok(!R.avisos.length, "metal ideal: sem avisos");
  }
  // barras ajustadas pelo operador: as contas usam exatamente a faixa marcada
  {
    const c = metalSintetico(), iR = fim(c.F), N = c.F.length;
    const Rc = analisarCurva(c.F, c.x, 0, iR - 40, g0, q0);              // fim antes da ruptura
    perto(Rc.sf, c.F[iR - 40] / 50, 1e-12, "barra final antes da ruptura: ultimo ponto = barra final");
    ok(Rc.n === iR - 39 && !Rc.avisos.some((a) => /depois da queda/.test(a)), "barra final antes da ruptura: sem aviso, n da faixa");
    const Rt = analisarCurva(c.F, c.x, 0, N - 1, g0, q0);                // fim depois da ruptura
    perto(Rt.sf, c.F[N - 1] / 50, 1e-12, "barra final depois da ruptura: as contas vao ate a barra");
    ok(Rt.avisos.some((a) => /1 ponto\(s\) depois da queda brusca/.test(a)), "barra final depois da ruptura: aviso com o numero de pontos");
    ok(Rt.ruptura.detectada === iR && Rt.ruptura.i === N - 1, "ruptura detectada guardada como referencia");
    const k0 = c.F.findIndex((v) => v > 100 * 50);                       // inicio em 100 MPa
    const Ri = analisarCurva(c.F, c.x, k0, iR, g0, q0);
    ok(Ri.n === iR - k0 + 1, "barra inicial: so os pontos da faixa nas contas");
    perto(Ri.medida.s[0], c.F[k0] / 50, 1e-12, "barra inicial: a curva medida comeca no primeiro ponto da faixa");
    perto(Ri.Rp.s, 350, 0.003, "barra inicial em 100 MPa: Rp0,2 igual (origem pela reta elastica)");
  }
  // folga, pre-carga e flexibilidade da maquina: E aparente; Rp igual; com E de referencia, Agt correto
  {
    const C = 50 / 60000 / 50 - 50 / 200000 / 50;    // E aparente 60 GPa na base de 50 mm (S0 = 50 mm2)
    const c = metalSintetico({ toe: 0.15, F0: 400, C }), R = analisarCurva(c.F, c.x, 0, fim(c.F), g0, q0);
    perto(R.E, 60000, 0.01, "travessa: E aparente = 60 GPa");
    perto(R.Rp.s, 350, 0.01, "travessa: Rp0,2 nao muda com a flexibilidade da maquina");
    perto(R.e0, 0.15 / 50 - (c.F[0] / 50) / 60000, 0.02, "folga: origem deslocada pela folga e pela pre-carga");
    const Rr = analisarCurva(c.F, c.x, 0, fim(c.F), g0, { ...q0, Eref: 200000 });
    perto(Rr.Agt, 480 / 200000 + 0.002 * (480 / 350) ** 12, 0.02, "E de referencia: Agt corrigido");
    perto(Rr.Rp.s, 350, 0.01, "E de referencia: Rp0,2 igual");
  }
  // escoamento descontinuo: ReH e ReL
  {
    const c = metalSintetico({ patamar: { ReH: 320, ReL: 290, Ae: 0.02 }, Rm: 450 }), R = analisarCurva(c.F, c.x, 0, fim(c.F), g0, q0);
    perto(R.ReH, 320, 0.003, "escoamento descontinuo: ReH = 320 MPa");
    ok(Math.abs(R.ReL - 290) < 2, `escoamento descontinuo: ReL ~ 290 MPa (${R.ReL})`);
  }
  // ruptura no trecho elastico: Rp nao atingido, Ag = 0
  {
    const s = Array.from({ length: 200 }, (_, i) => i * 2), F = Float64Array.from([...s.map((v) => v * 50), 10]), x = Float64Array.from([...s.map((v) => v / 200000 * 50), 398 / 200000 * 50]);
    const R = analisarCurva(F, x, 0, fim(F), g0, q0);
    ok(!R.Rp, "ruptura fragil: Rp nao atingido"); ok(R.Ag < 1e-9, `ruptura fragil: Ag = 0 (${R.Ag})`);
    ok(R.avisos.some((a) => /não atingido/.test(a)), "ruptura fragil: aviso de Rp nao atingido");
  }
  // polimero: corda entre 0,05 % e 0,25 % e sigma_y no pico
  {
    const Et = 2500, ey = 0.04, s = [], e = [];
    for (let v = 0; v <= 0.12; v += 0.0001) { e.push(v); s.push(v <= ey ? Et * v * (1 - v / (2 * ey)) : Et * ey / 2 * (1 - 0.15 * Math.min(1, (v - ey) / 0.01))); }
    s.push(1); e.push(0.1201);
    const F = Float64Array.from(s, (v) => v * 10), x = Float64Array.from(e, (v) => v * 50);
    const R = analisarCurva(F, x, 0, fim(F), { forma: "retangular", a0: 2, b0: 5 }, { ...q0, material: "polimero", folga: false });
    perto(R.Ecorda, Et * (1 - 0.003 / (2 * ey)), 1e-6, "polimero: Et pela corda 0,05-0,25 %");
    perto(R.sy, Et * ey / 2, 1e-6, "polimero: sigma_y no pico"); perto(R.ey, ey, 0.003, "polimero: eps_y");
    perto(R.eb, 0.12, 0.001, "polimero: eps_b na ruptura");
  }
  // composito: linear ate a falha
  {
    const s = Array.from({ length: 300 }, (_, i) => i * 2), F = Float64Array.from([...s.map((v) => v * 20), 5]), x = Float64Array.from([...s.map((v) => v / 50000 * 100), 0.0121 * 100]);
    const R = analisarCurva(F, x, 0, fim(F), { forma: "retangular", a0: 2, b0: 10 }, { ...q0, base: 100, material: "composito", e1: 0.001, e2: 0.003 });
    perto(R.Ecorda, 50000, 1e-9, "composito: E pela corda 0,1-0,3 %"); perto(R.sm, 598, 1e-12, "composito: resistencia");
  }
  // fluxo completo (leitura + faixa), resultados por material e estatistica dos CPs
  {
    const c = metalSintetico({ toe: 0.1, F0: 300 });
    const txt = "Tempo(s)\tDeformação(mm)\tForça(N)\n" + Array.from(c.F, (f, i) => `${c.t[i].toFixed(3)}\t${c.x[i].toFixed(6)}\t${f.toFixed(2)}`).join("\n") + "\n" + Array.from({ length: 30 }, (_, i) => `${(c.t[c.t.length - 1] + 0.05 * (i + 1)).toFixed(3)}\t${(c.x[c.x.length - 1] + 0.01 * i).toFixed(6)}\t${(5 + i % 3).toFixed(2)}`).join("\n");
    const log = [], p = { ...PADRAO, cp: { forma: "circular", d0: g0.d0, L0: 50, Lu: 60, du: 6 } };
    const E = prepararEnsaio(txt, "SINT", p, log);
    ok(E.ruptura.brusca && E.sugestao[1] === E.ruptura.i, "sugestao: barra final no ultimo ponto antes da queda");
    const R = analisarFaixa(E, E.sugestao[0], E.sugestao[1], "SINT", p, {}, log);
    ok(R.t1 === E.t[E.sugestao[1]], "fluxo: fim da faixa = barra final");
    perto(R.Rp.s, 350, 0.01, "fluxo: Rp0,2 com folga e pre-carga");
    perto(R.A, 0.2, 1e-12, "A = (Lu - L0)/L0"); perto(R.Z, 1 - 36 / (g0.d0 * g0.d0), 1e-9, "Z = (S0 - Su)/S0");
    ok(R.linha.split(";").length === cabResultados("metal", p).split(";").length, "linha do resultados.csv completa");
    ok(R.arquivos["SINT_curva.csv"].length === R.curva.e.length + 1, "curva.csv com todos os pontos");
    ok(log.every((l) => /^[\x20-\x7e]*$/.test(l)), "relatorio so com ASCII");
    const st = estatisticaCPs([R, { ...R, tab: R.tab.map((g) => [...g.slice(0, 5), g[5] * 1.1]) }]);
    const rm = st.find((x) => x.chave === "Rm");
    perto(rm.media, R.sm * 1.05, 1e-9, "estatistica: media dos CPs"); perto(rm.dp, Math.SQRT1_2 * R.sm * 0.1, 1e-9, "estatistica: DP amostral");
  }
  ok(ascii("σy ε³") === "sigma_y eps3", "ascii do relatorio");
  return { nOK, falhas };
}
