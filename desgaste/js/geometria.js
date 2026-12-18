// geometria.js - medicao em imagem, sem DOM (testavel no Node).
// Pontos em pixels da imagem original {x, y} (y para baixo, como no canvas).
// A escala converte pixels em milimetros; sem escala, as medidas ficam em px.
//
//  - escala por 2 pontos de distancia conhecida (papel milimetrado, barra de escala);
//  - distancia, angulo em um vertice, angulo entre retas;
//  - raio por ajuste de circulo (minimos quadrados de Kasa; 3 pontos = circulo exato);
//  - desgaste de flanco VB: distancia de cada ponto da borda inferior da marca de desgaste
//    ate a reta da aresta de corte original, medida perpendicular a ela;
//  - incerteza da medida pela incerteza do clique e da referencia.

export const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

// Escala a partir de 2 pontos (px) e da distancia real entre eles (mm).
// uPx: incerteza de posicao de cada clique [px]; uRef: incerteza da distancia de referencia [mm].
// Devolve {mmPorPx, uMmPorPx} ou null se os pontos coincidem ou a distancia nao e positiva.
export function escalaDoisPontos(p1, p2, Lmm, uPx = 1, uRef = 0) {
  const d = dist(p1, p2);
  if (!(d > 0) || !(Lmm > 0)) return null;
  const s = Lmm / d;
  const rel = Math.hypot(uRef / Lmm, (Math.SQRT2 * uPx) / d);
  return { mmPorPx: s, uMmPorPx: s * rel, dPx: d };
}

// Distancia [px] e a sua incerteza em mm: dois cliques (sqrt(2)·uPx) e a escala (L·u_s)
export function medidaLinear(a, b, esc, uPx = 1) {
  const L = dist(a, b);
  if (!esc) return { px: L, mm: NaN, u: NaN };
  const mm = L * esc.mmPorPx;
  return { px: L, mm, u: Math.hypot(Math.SQRT2 * uPx * esc.mmPorPx, L * esc.uMmPorPx) };
}

// Angulo [graus, 0 a 180] no vertice v, entre os segmentos v-a e v-b
export function anguloVertice(a, v, b) {
  const ax = a.x - v.x, ay = a.y - v.y, bx = b.x - v.x, by = b.y - v.y;
  const na = Math.hypot(ax, ay), nb = Math.hypot(bx, by);
  if (!(na > 0) || !(nb > 0)) return NaN;
  return Math.atan2(Math.abs(ax * by - ay * bx), ax * bx + ay * by) * 180 / Math.PI;
}

// Ajuste de circulo por minimos quadrados (Kasa): x^2 + y^2 + D x + E y + F = 0.
// Com 3 pontos e o circulo exato. Devolve {cx, cy, r, rms (residuo radial em px), ur, n} ou
// null (menos de 3 pontos ou pontos alinhados). ur: incerteza-padrao do raio [px] pela
// covariancia do ajuste (s^2 (J'J)^-1, s^2 = SQ/(n-3)); NaN com 3 pontos. Em arco curto ur cresce:
// a forma do arco quase nao distingue raios proximos.
export function ajusteCirculo(pts) {
  const n = pts.length;
  if (n < 3) return null;
  // centraliza para melhorar o condicionamento
  let mx = 0, my = 0; for (const p of pts) { mx += p.x; my += p.y; } mx /= n; my /= n;
  let Sxx = 0, Syy = 0, Sxy = 0, Sxz = 0, Syz = 0, Sz = 0;
  for (const p of pts) {
    const x = p.x - mx, y = p.y - my, z = x * x + y * y;
    Sxx += x * x; Syy += y * y; Sxy += x * y; Sxz += x * z; Syz += y * z; Sz += z;
  }
  // com coordenadas centradas (Sx = Sy = 0) o sistema em D, E desacopla de F
  const det = Sxx * Syy - Sxy * Sxy;
  if (!(Math.abs(det) > 1e-9 * Math.max(1, Sxx * Syy))) return null;
  const D = -(Sxz * Syy - Syz * Sxy) / det, E = -(Syz * Sxx - Sxz * Sxy) / det, F = -Sz / n;
  let cx = -D / 2, cy = -E / 2;
  const r2 = cx * cx + cy * cy - F;
  if (!(r2 > 0)) return null;
  let r = Math.sqrt(r2);
  // Kasa e algebrico: em arco curto com ruido subestima o raio. Refina pelo ajuste geometrico
  // (minimos quadrados das distancias radiais) com Gauss-Newton, partindo da solucao de Kasa.
  if (n > 3) for (let it = 0; it < 50; it++) {
    let a11 = 0, a12 = 0, a13 = 0, a22 = 0, a23 = 0, a33 = 0, g1 = 0, g2 = 0, g3 = 0;
    for (const p of pts) {
      const dx = p.x - mx - cx, dy = p.y - my - cy, d = Math.hypot(dx, dy);
      if (!(d > 0)) continue;
      const j1 = -dx / d, j2 = -dy / d, j3 = -1, e = d - r;
      a11 += j1 * j1; a12 += j1 * j2; a13 += j1 * j3; a22 += j2 * j2; a23 += j2 * j3; a33 += j3 * j3;
      g1 += j1 * e; g2 += j2 * e; g3 += j3 * e;
    }
    // resolve (J'J) delta = -J'e (3x3, Cramer)
    const M = [[a11, a12, a13], [a12, a22, a23], [a13, a23, a33]], v = [-g1, -g2, -g3];
    const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const dM = det3(M);
    if (!(Math.abs(dM) > 1e-12)) break;
    const col = (k) => M.map((l, i) => l.map((x, j) => (j === k ? v[i] : x)));
    const d1 = det3(col(0)) / dM, d2 = det3(col(1)) / dM, d3 = det3(col(2)) / dM;
    cx += d1; cy += d2; r += d3;
    if (Math.hypot(d1, d2, d3) < 1e-10 * Math.max(1, r)) break;
  }
  if (!(r > 0)) return null;
  let s2 = 0, a11 = 0, a12 = 0, a22 = 0, a13 = 0, a23 = 0, a33 = 0;
  for (const p of pts) {
    const dx = p.x - mx - cx, dy = p.y - my - cy, d = Math.hypot(dx, dy), e = d - r; s2 += e * e;
    if (d > 0) { const j1 = -dx / d, j2 = -dy / d; a11 += j1 * j1; a12 += j1 * j2; a22 += j2 * j2; a13 -= j1; a23 -= j2; a33 += 1; }
  }
  // variancia de r = s^2 * [(J'J)^-1]_33 = s^2 * (a11 a22 - a12^2) / det(J'J)
  const detJ = a11 * (a22 * a33 - a23 * a23) - a12 * (a12 * a33 - a23 * a13) + a13 * (a12 * a23 - a22 * a13);
  const ur = n > 3 && detJ > 0 ? Math.sqrt((s2 / (n - 3)) * (a11 * a22 - a12 * a12) / detJ) : NaN;
  return { cx: cx + mx, cy: cy + my, r, rms: Math.sqrt(s2 / n), ur, n };
}

// Distancia com sinal do ponto p a reta a-b [px]: positiva do lado esquerdo de a->b
// (no canvas, com y para baixo, "abaixo" de uma aresta tracada da esquerda para a direita).
export function distPontoReta(p, a, b) {
  const L = dist(a, b);
  if (!(L > 0)) return NaN;
  return ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / L;
}
// Posicao do pe da perpendicular de p ao longo de a->b, a partir de a [px]
export function posicaoNaReta(p, a, b) {
  const L = dist(a, b);
  return ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L;
}

// Desgaste de flanco: aresta de referencia a-b (aresta de corte original, sem desgaste) e
// pontos marcados na borda da marca de desgaste, cada um com a zona ("C", "B" ou "N").
// VB de cada ponto = distancia perpendicular a aresta (em modulo). Por zona:
//   VB  = media dos pontos da zona;  VBmax = maior valor da zona.
// Na zona B: VBB e VBBmax. esc opcional (sem escala, valores em px).
// Zonas (monocortante, ISO 3685): C, B, N. Classes (multicortante, ISO 8688-2, 7.3.1):
// U = desgaste uniforme ou nao uniforme (VB1, VB2), L1, L2, L3 = localizado (VB3) nas posicoes
// 1, 2 e 3 da figura 8 da norma. zonasLista escolhe quais entram no resultado.
export const ZONAS_MONO = ["C", "B", "N"], ZONAS_MULTI = ["U", "L1", "L2", "L3"];
export function desgasteFlanco(a, b, pts, esc = null, zonasLista = ZONAS_MONO) {
  const k = esc ? esc.mmPorPx : 1;
  const pontos = pts.map((p) => ({ ...p, vb: Math.abs(distPontoReta(p, a, b)) * k, s: posicaoNaReta(p, a, b) * k }));
  const zonas = {};
  for (const z of zonasLista) {
    const v = pontos.filter((p) => (p.zona || "B") === z).map((p) => p.vb);
    zonas[z] = v.length ? { n: v.length, media: v.reduce((s, x) => s + x, 0) / v.length, max: Math.max(...v) } : null;
  }
  return { pontos, zonas, unidade: esc ? "mm" : "px" };
}

// Resumo de um dente (multicortante): VB uniforme = media dos pontos U; VB max = maior VB do
// dente em qualquer ponto (uniforme ou localizado). null se nao ha pontos.
export function resumoDente(res) {
  if (!res || !res.pontos.length) return null;
  const U = res.zonas.U;
  return { vbU: U ? U.media : NaN, nU: U ? U.n : 0, vbMax: Math.max(...res.pontos.map((p) => p.vb)), n: res.pontos.length };
}

// Criterios do fresamento de topo (ISO 8688-2:1989, 7.4.1): uniforme = media do VB uniforme de
// todos os dentes; localizado = maximo em qualquer dente. dentes: [{aresta, vbU, vbMax}] em mm.
// Devolve {uniforme: {valor, limite, atingido, n} | null, localizado: {valor, limite, atingido,
// aresta} | null, maisDesgastada}. Dentes sem pontos U ficam fora da media uniforme.
export function avaliarDentes(dentes, criterios = {}) {
  if (!dentes.length) return null;
  const comU = dentes.filter((d) => Number.isFinite(d.vbU));
  const media = comU.length ? comU.reduce((s, d) => s + d.vbU, 0) / comU.length : NaN;
  const pior = dentes.reduce((m, d) => (d.vbMax > m.vbMax ? d : m), dentes[0]);
  return {
    uniforme: comU.length && criterios.uniforme > 0 ? { valor: media, limite: criterios.uniforme, atingido: media >= criterios.uniforme, n: comU.length } : null,
    localizado: criterios.localizado > 0 ? { valor: pior.vbMax, limite: criterios.localizado, atingido: pior.vbMax >= criterios.localizado, aresta: pior.aresta } : null,
    maisDesgastada: pior.aresta, media,
  };
}

// Situacao do desgaste frente aos criterios de fim de vida informados pelo usuario [mm].
// criterios: {VBB, VBBmax} (qualquer um pode faltar). Devolve [{nome, valor, limite, atingido}].
export function avaliarCriterios(res, criterios = {}) {
  const B = res.zonas.B, saida = [];
  if (B && criterios.VBB > 0) saida.push({ nome: "VBB", valor: B.media, limite: criterios.VBB, atingido: B.media >= criterios.VBB });
  if (B && criterios.VBBmax > 0) saida.push({ nome: "VBBmax", valor: B.max, limite: criterios.VBBmax, atingido: B.max >= criterios.VBBmax });
  return saida;
}

// Resolucao da imagem frente ao criterio: quantos pixels cobrem o criterio de VB.
// Abaixo de 20 px por criterio, um erro de 1 px no clique passa de 5 % do criterio.
export function resolucaoSuficiente(esc, criterioMm, minPx = 20) {
  if (!esc || !(criterioMm > 0)) return null;
  const px = criterioMm / esc.mmPorPx;
  return { px, ok: px >= minPx, umPorPx: 1000 * esc.mmPorPx };
}

// Escala informada diretamente (software do microscopio, barra de escala ja medida) [um/px].
// uRelPct: incerteza relativa da escala [%] declarada pelo usuario.
export function escalaDireta(umPorPx, uRelPct = 0) {
  if (!(umPorPx > 0) || !(uRelPct >= 0)) return null;
  const s = umPorPx / 1000;
  return { mmPorPx: s, uMmPorPx: s * uRelPct / 100, dPx: NaN };
}

// Correcao do plano da referencia (modelo de camera pinhole). A escala vale no plano da
// referencia; se o flanco fica h [mm] mais perto da camera (ex.: ferramenta sobre o papel
// milimetrado), ele aparece ampliado por D/(D - h), com D [mm] a distancia da camera (pupila de
// entrada da lente) ao plano da referencia. Escala no plano do flanco = escala da referencia
// · k, com k = (D - h)/D. Incertezas de h e D entram por propagacao (JCGM 100:2008):
//   dk/dh = -1/D ; dk/dD = h/D^2
// Devolve {mmPorPx, uMmPorPx, k, uK} ou null (D nao maior que h, ou valores invalidos).
export function corrigirPlano(esc, h, D, uh = 0, uD = 0) {
  if (!esc || !Number.isFinite(h) || !(D > 0) || !(D - h > 0) || !(uh >= 0) || !(uD >= 0)) return null;
  const k = (D - h) / D, uK = Math.hypot(uh / D, (h / (D * D)) * uD);
  const s = esc.mmPorPx * k, uRel = Math.hypot(esc.uMmPorPx / esc.mmPorPx, uK / k);
  return { mmPorPx: s, uMmPorPx: s * uRel, k, uK, dPx: esc.dPx };
}

// Reducao de imagens muito grandes para a medicao: limite de pixels (padrao 40 MP).
// Devolve {fator, largura, altura}: fator > 1 indica que a imagem foi reduzida por esse valor
// (coordenadas em px da imagem original = coordenadas medidas · fator). A escala calibrada na
// imagem reduzida ja inclui a reducao: as medidas em mm nao mudam.
export function reducaoImagem(largura, altura, maxPixels = 40e6) {
  const n = largura * altura;
  if (!(n > maxPixels)) return { fator: 1, largura, altura };
  const f = Math.sqrt(n / maxPixels);
  return { fator: f, largura: Math.floor(largura / f), altura: Math.floor(altura / f) };
}
