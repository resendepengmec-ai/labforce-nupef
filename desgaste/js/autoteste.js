// autoteste.js - verificacao da geometria de medicao (roda no navegador e no Node).
import { dist, escalaDoisPontos, medidaLinear, anguloVertice, ajusteCirculo, distPontoReta, posicaoNaReta, desgasteFlanco, avaliarCriterios, resolucaoSuficiente } from "./geometria.js";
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

  return { nOK, falhas };
}
