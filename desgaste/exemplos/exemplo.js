// exemplo.js - imagem sintetica de referencia (valores conhecidos) para a previa e o autoteste.
// Pastilha vista pela superficie principal de folga, sobre papel milimetrado, a 150 px/mm.
// A marca de desgaste de flanco tem perfil definido por formula, nas zonas C, B e N.
// Gerada por gerar_exemplo.cjs (Playwright); a imagem fica em exemplo_flanco.png.

export const EXEMPLO = {
  arquivo: "exemplo_flanco.png",
  largura: 1400, altura: 900,
  pxPorMm: 150,
  // aresta de corte original (topo da superficie de folga), em px da imagem
  aresta: { y: 150, x0: 170, x1: 1330 },
  // canto arredondado da pastilha no exemplo (raio conhecido)
  canto: { r: 0.8 },
  // barra de escala impressa na imagem: 1 mm
  barra: { x: 1110, y: 840, mm: 1 },
  ap: 3.0,          // profundidade de corte ao longo da aresta [mm] (fim da marca de desgaste)
  zonas: { C: [0, 0.8], B: [0.8, 2.5], N: [2.5, 3.0] },   // posicao ao longo da aresta [mm]
};

// VB [mm] na posicao s [mm] ao longo da aresta, a partir do canto
export function vbExemplo(s) {
  if (s < 0 || s > EXEMPLO.ap) return 0;
  if (s < 0.8) return 0.35;                                             // zona C: raio de ponta
  if (s < 2.5) return 0.25 + 0.05 * Math.sin(Math.PI * (s - 0.8) / 1.7); // zona B: max 0,30 em s = 1,65
  return 0.25 + 0.25 * Math.sin(Math.PI * (s - 2.5) / 0.5);              // zona N: entalhe, max 0,50 em 2,75
}
// ponto da borda da marca de desgaste [px] na posicao s [mm]
export function pontoBorda(s) {
  const E = EXEMPLO;
  return { x: E.aresta.x0 + s * E.pxPorMm, y: E.aresta.y + vbExemplo(s) * E.pxPorMm };
}
