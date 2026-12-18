// autoteste.js - verificacao da geometria de medicao (roda no navegador e no Node).
import { dist, escalaDoisPontos, medidaLinear, anguloVertice, ajusteCirculo, distPontoReta, posicaoNaReta, desgasteFlanco, avaliarCriterios, resolucaoSuficiente, escalaDireta, corrigirPlano, reducaoImagem, ZONAS_MULTI, resumoDente, avaliarDentes } from "./geometria.js";
import { EXEMPLO, vbExemplo, pontoBorda } from "../exemplos/exemplo.js";

export async function autoteste() {
  const falhas = []; let nOK = 0;
  const ok = (c, msg) => { if (c) nOK++; else falhas.push(msg); };
  const perto = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, `${msg}: obtido ${a}, esperado ${b}`);

  // distancia e escala
  perto(dist({ x: 0, y: 0 }, { x: 3, y: 4 }), 5, 1e-12, "distancia 3-4-5");
  const e = escalaDoisPontos({ x: 100, y: 200 }, { x: 250, y: 200 }, 1, 1, 0);
  perto(e.mmPorPx, 1 / 150, 1e-15, "escala: 150 px por 1 mm");
  perto(e.uMmPorPx / e.mmPorPx, Math.SQRT2 / 150, 1e-12, "escala: incerteza relativa = raiz(2)*1 px / 150 px");
  ok(escalaDoisPontos({ x: 1, y: 1 }, { x: 1, y: 1 }, 1) === null && escalaDoisPontos({ x: 0, y: 0 }, { x: 9, y: 0 }, 0) === null, "escala: pontos iguais ou distancia nula recusados");
  const m = medidaLinear({ x: 0, y: 0 }, { x: 0, y: 45 }, e, 1);
  perto(m.mm, 0.3, 1e-12, "linear: 45 px = 0,3 mm a 150 px/mm");
  ok(m.u > 0.009 && m.u < 0.011, `linear: incerteza ~0,01 mm (2 cliques de 1 px); obtido ${m.u}`);
  ok(Number.isNaN(medidaLinear({ x: 0, y: 0 }, { x: 3, y: 4 }, null).mm), "linear: sem escala fica em px");

  // angulos
  perto(anguloVertice({ x: 10, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 10 }), 90, 1e-12, "angulo reto");
  perto(anguloVertice({ x: 10, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 10 * Math.tan(Math.PI / 6) }), 30, 1e-9, "angulo de 30 graus");
  perto(anguloVertice({ x: 10, y: 0 }, { x: 0, y: 0 }, { x: -10, y: 0 }), 180, 1e-12, "angulo raso");

  // circulo: exato por 3 pontos e ajuste com ruido
  const c3 = ajusteCirculo([{ x: 120, y: 0 }, { x: 0, y: 120 }, { x: -120, y: 0 }].map((p) => ({ x: p.x + 500, y: p.y + 300 })));
  perto(c3.r, 120, 1e-9, "circulo por 3 pontos: raio"); perto(c3.cx, 500, 1e-9, "circulo: centro x"); perto(c3.cy, 300, 1e-9, "circulo: centro y");
  const arco = Array.from({ length: 15 }, (_, i) => { const t = Math.PI * (0.1 + 0.4 * i / 14), r = 120 + (i % 2 ? 0.5 : -0.5); return { x: 40 + r * Math.cos(t), y: 70 + r * Math.sin(t) }; });
  const cA = ajusteCirculo(arco), rmsVerdadeiro = Math.sqrt(arco.reduce((s, p) => s + (Math.hypot(p.x - 40, p.y - 70) - 120) ** 2, 0) / arco.length);
  ok(cA.rms <= rmsVerdadeiro + 1e-12, `circulo: o ajuste geometrico tem residuo nao maior que o do circulo verdadeiro (${cA.rms} <= ${rmsVerdadeiro})`);
  ok(Math.abs(cA.r - 120) < 2 && Math.abs(cA.r - 120) < 3 * cA.ur, `circulo: arco de 72 graus com ruido de 0,5 px, raio ${cA.r} +- ${cA.ur} (verdadeiro 120 dentro de 3 incertezas)`);
  const limpo = Array.from({ length: 15 }, (_, i) => { const t = Math.PI * (0.1 + 0.4 * i / 14); return { x: 40 + 120 * Math.cos(t), y: 70 + 120 * Math.sin(t) }; });
  perto(ajusteCirculo(limpo).r, 120, 1e-9, "circulo: arco sem ruido, raio exato");
  const curto = Array.from({ length: 15 }, (_, i) => { const t = 0.5 * i / 14, r = 120 + (i % 2 ? 0.5 : -0.5); return { x: r * Math.cos(t), y: r * Math.sin(t) }; });
  ok(ajusteCirculo(curto).ur > cA.ur, "circulo: arco mais curto (29 graus) tem incerteza de raio maior");
  ok(ajusteCirculo([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }]) === null && ajusteCirculo([{ x: 0, y: 0 }, { x: 1, y: 1 }]) === null, "circulo: pontos alinhados ou menos de 3 recusados");

  // reta: distancia com sinal e posicao ao longo da reta
  perto(distPontoReta({ x: 5, y: 7 }, { x: 0, y: 2 }, { x: 10, y: 2 }), 5, 1e-12, "distancia a reta: 5 px abaixo de aresta horizontal");
  perto(posicaoNaReta({ x: 5, y: 7 }, { x: 0, y: 2 }, { x: 10, y: 2 }), 5, 1e-12, "posicao ao longo da reta");
  // aresta inclinada 10 graus: VB perpendicular nao depende da inclinacao
  const g = 10 * Math.PI / 180, A = { x: 0, y: 0 }, B = { x: 100 * Math.cos(g), y: 100 * Math.sin(g) }, P = { x: 50 * Math.cos(g) - 20 * Math.sin(g), y: 50 * Math.sin(g) + 20 * Math.cos(g) };
  perto(distPontoReta(P, A, B), 20, 1e-9, "VB perpendicular a aresta inclinada (10 graus)");

  // desgaste de flanco no exemplo sintetico (perfil conhecido)
  const E = EXEMPLO, esc = escalaDoisPontos({ x: E.barra.x, y: E.barra.y }, { x: E.barra.x + E.pxPorMm, y: E.barra.y }, 1, 0.5, 0);
  const a = { x: E.aresta.x0, y: E.aresta.y }, b = { x: E.aresta.x1, y: E.aresta.y };
  const pts = [];
  for (let s = 0.05; s < 3; s += 0.05) pts.push({ ...pontoBorda(s), zona: s < 0.8 ? "C" : s < 2.5 ? "B" : "N" });
  const R = desgasteFlanco(a, b, pts, esc);
  perto(R.zonas.C.max, 0.35, 1e-9, "exemplo: VBC = 0,35 mm");
  perto(R.zonas.B.max, 0.30, 0.002, "exemplo: VBBmax ~ 0,30 mm");
  const mediaB = pts.filter((p) => p.zona === "B").reduce((s, p) => s + vbExemplo((p.x - a.x) / E.pxPorMm), 0) / pts.filter((p) => p.zona === "B").length;
  perto(R.zonas.B.media, mediaB, 1e-9, "exemplo: VBB = media dos pontos da zona B");
  perto(R.zonas.N.max, 0.50, 0.01, "exemplo: VBN (entalhe) ~ 0,50 mm");
  const cr = avaliarCriterios(R, { VBB: 0.3, VBBmax: 0.3 });
  ok(cr.length === 2 && !cr[0].atingido && cr[1].atingido === (R.zonas.B.max >= 0.3), "criterios: VBB abaixo de 0,3; VBBmax comparado com o limite");
  const sem = desgasteFlanco(a, b, pts.slice(0, 3));
  ok(sem.unidade === "px" && sem.zonas.B === null && Math.abs(sem.pontos[0].vb - 0.35 * E.pxPorMm) < 1e-9, "desgaste sem escala: em px; zona vazia = null");

  // resolucao frente ao criterio
  const rs = resolucaoSuficiente(esc, 0.3);
  ok(rs.ok && Math.abs(rs.px - 45) < 1e-9 && Math.abs(rs.umPorPx - 1000 / 150) < 1e-9, "resolucao: 0,3 mm = 45 px a 150 px/mm (suficiente)");
  ok(!resolucaoSuficiente({ mmPorPx: 0.05 }, 0.3).ok, "resolucao: 0,3 mm = 6 px a 20 px/mm (insuficiente)");

  // escala direta (um/px)
  const ed = escalaDireta(6.6667, 1);
  perto(ed.mmPorPx, 0.0066667, 1e-12, "escala direta: 6,6667 um/px"); perto(ed.uMmPorPx / ed.mmPorPx, 0.01, 1e-12, "escala direta: incerteza de 1 %");
  ok(escalaDireta(0) === null && escalaDireta(5, -1) === null, "escala direta: valor nao positivo recusado");

  // plano da referencia (pinhole): flanco 5 mm acima do papel, camera a 150 mm -> k = 145/150
  const base = { mmPorPx: 0.01, uMmPorPx: 0 }, cp = corrigirPlano(base, 5, 150);
  perto(cp.k, 145 / 150, 1e-12, "plano: k = (D - h)/D"); perto(cp.mmPorPx, 0.01 * 145 / 150, 1e-15, "plano: escala corrigida");
  // conferencia geometrica: um objeto de 1 mm no plano do flanco projetado por pinhole
  { const f = 50, D = 150, h = 5, pxPorMmSensor = 200, imgPx = (L, dist) => L * f / dist * pxPorMmSensor;
    const escPapel = 10 / imgPx(10, D), Lmedido = imgPx(1, D - h) * escPapel;      // escala do papel aplicada ao flanco
    perto(Lmedido, 1 / cp.k, 1e-12, "plano: sem correcao, 1 mm no flanco sai como D/(D - h) mm");
    perto(imgPx(1, D - h) * corrigirPlano({ mmPorPx: escPapel, uMmPorPx: 0 }, h, D).mmPorPx, 1, 1e-12, "plano: com a correcao, 1 mm no flanco sai 1 mm"); }
  perto(corrigirPlano(base, 0, 150).k, 1, 0, "plano: h = 0 nao corrige");
  const cu = corrigirPlano(base, 5, 150, 1, 10);
  perto(cu.uK, Math.hypot(1 / 150, 5 / 150 ** 2 * 10), 1e-15, "plano: incerteza de k por h e D");
  ok(corrigirPlano(base, 150, 150) === null && corrigirPlano(base, 5, 0) === null && corrigirPlano(null, 1, 100) === null, "plano: D nao maior que h recusado");

  // imagens muito grandes
  const rd = reducaoImagem(9000, 6000);
  ok(rd.fator > 1 && rd.largura * rd.altura <= 40e6 && Math.abs(rd.largura / rd.altura - 1.5) < 0.001, `imagem de 54 MP reduzida a ${rd.largura} x ${rd.altura}`);
  ok(reducaoImagem(6000, 4000).fator === 1, "imagem de 24 MP fica inteira");

  // multicortante (ISO 8688-2, 7.4.1): uniforme pela media dos dentes, localizado pelo maximo
  { const A = { x: 0, y: 100 }, B = { x: 1000, y: 100 }, esc2 = { mmPorPx: 0.01, uMmPorPx: 0 };
    const dente = (vbs, loc) => resumoDente(desgasteFlanco(A, B, [...vbs.map((v, i) => ({ x: 100 + i * 50, y: 100 + v / 0.01, zona: "U" })), ...loc.map((v) => ({ x: 900, y: 100 + v / 0.01, zona: "L3" }))], esc2, ZONAS_MULTI));
    const d1 = dente([0.25, 0.27, 0.29], []), d2 = dente([0.30, 0.32], [0.45]), d3 = dente([0.28], [0.52]);
    perto(d1.vbU, 0.27, 1e-12, "dente: VB uniforme = media dos pontos U"); perto(d2.vbMax, 0.45, 1e-12, "dente: VB max inclui o localizado");
    const av = avaliarDentes([{ aresta: 1, ...d1 }, { aresta: 2, ...d2 }, { aresta: 3, ...d3 }], { uniforme: 0.3, localizado: 0.5 });
    perto(av.uniforme.valor, (0.27 + 0.31 + 0.28) / 3, 1e-12, "8688-2: uniforme = media de todos os dentes");
    ok(!av.uniforme.atingido && av.localizado.atingido && av.localizado.aresta === 3 && av.maisDesgastada === 3, "8688-2: localizado 0,52 mm no dente 3 atinge 0,5 mm; uniforme 0,287 nao atinge 0,3");
    ok(resumoDente(desgasteFlanco(A, B, [], esc2, ZONAS_MULTI)) === null && avaliarDentes([]) === null, "dentes: sem pontos, sem resumo"); }

  return { nOK, falhas };
}
