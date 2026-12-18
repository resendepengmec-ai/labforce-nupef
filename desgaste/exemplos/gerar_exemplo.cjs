// gerar_exemplo.cjs - desenha exemplo_flanco.png a partir de exemplo.js (geometria conhecida).
//   node desgaste/exemplos/gerar_exemplo.cjs      (precisa do Playwright com Chromium)
const { chromium } = require("playwright");
const path = require("path");

(async () => {
  const { EXEMPLO: E, vbExemplo } = await import(path.join(__dirname, "exemplo.js"));
  const k = E.pxPorMm, W = E.largura, H = E.altura, y0 = E.aresta.y, x0 = E.aresta.x0, x1 = E.aresta.x1;
  const rC = E.canto.r * k, base = y0 + 4.76 * k;                       // espessura da pastilha 4,76 mm
  const o = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5d6166"/><stop offset="1" stop-color="#3f4246"/></linearGradient>`,
    `<linearGradient id="d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9d4c7"/><stop offset="1" stop-color="#b9b3a3"/></linearGradient></defs>`,
    `<rect width="${W}" height="${H}" fill="#f4f1e6"/>`];
  // papel milimetrado: 1 mm fino, 5 mm medio, 10 mm grosso
  for (let mm = 0; mm * k <= W; mm++) o.push(`<line x1="${mm * k}" y1="0" x2="${mm * k}" y2="${H}" stroke="#e7a08f" stroke-width="${mm % 10 ? (mm % 5 ? 0.8 : 1.4) : 2}"/>`);
  for (let mm = 0; mm * k <= H; mm++) o.push(`<line x1="0" y1="${mm * k}" x2="${W}" y2="${mm * k}" stroke="#e7a08f" stroke-width="${mm % 10 ? (mm % 5 ? 0.8 : 1.4) : 2}"/>`);
  // pastilha: superficie de folga com canto arredondado no topo esquerdo
  const contorno = `M ${x0} ${base} L ${x0} ${y0 + rC} A ${rC} ${rC} 0 0 1 ${x0 + rC} ${y0} L ${x1} ${y0} L ${x1} ${base} Z`;
  o.push(`<clipPath id="pastilha"><path d="${contorno}"/></clipPath>`, `<path d="${contorno}" fill="url(#g)" stroke="#2a2c2f" stroke-width="2"/>`, `<g clip-path="url(#pastilha)">`);
  // riscos de retificacao na folga
  for (let i = 0; i < 40; i++) { const y = y0 + 60 + i * 15; o.push(`<line x1="${x0 + 6}" y1="${y}" x2="${x1 - 6}" y2="${y + 3}" stroke="#6a6e73" stroke-width="0.6" opacity="0.5"/>`); }
  // marca de desgaste: da aresta ate a borda inferior de perfil vbExemplo(s)
  const pts = [];
  for (let i = 0; i <= 600; i++) { const s = E.ap * i / 600; pts.push(`${(x0 + s * k).toFixed(2)},${(y0 + vbExemplo(s) * k).toFixed(2)}`); }
  o.push(`<polygon points="${x0},${y0} ${pts.join(" ")} ${x0 + E.ap * k},${y0}" fill="url(#d)" stroke="#8e8775" stroke-width="1"/>`);
  for (let i = 0; i < 70; i++) { const x = x0 + 8 + i * (E.ap * k - 16) / 70, s = (x - x0) / k; o.push(`<line x1="${x}" y1="${y0 + 2}" x2="${x}" y2="${y0 + vbExemplo(s) * k - 3}" stroke="#9b9583" stroke-width="0.8" opacity="0.7"/>`); }
  o.push(`</g>`);
  // barra de escala de 1 mm, como a do microscopio
  const b = E.barra;
  o.push(`<rect x="${b.x - 16}" y="${b.y - 44}" width="${b.mm * k + 32}" height="60" fill="#ffffff" opacity="0.9"/>`,
    `<line x1="${b.x}" y1="${b.y}" x2="${b.x + b.mm * k}" y2="${b.y}" stroke="#111" stroke-width="4"/>`,
    `<line x1="${b.x}" y1="${b.y - 10}" x2="${b.x}" y2="${b.y + 10}" stroke="#111" stroke-width="3"/><line x1="${b.x + b.mm * k}" y1="${b.y - 10}" x2="${b.x + b.mm * k}" y2="${b.y + 10}" stroke="#111" stroke-width="3"/>`,
    `<text x="${b.x + b.mm * k / 2}" y="${b.y - 16}" font-family="Arial" font-size="24" text-anchor="middle" fill="#111">${b.mm} mm</text>`,
    `<text x="20" y="${H - 20}" font-family="Arial" font-size="20" fill="#7a4a3d">Exemplo sintético LabForce: pastilha sobre papel milimetrado, 150 px/mm</text>`, `</svg>`);
  const b0 = await chromium.launch(), p = await b0.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await p.setContent(`<html><body style="margin:0">${o.join("")}</body></html>`);
  await p.screenshot({ path: path.join(__dirname, E.arquivo), clip: { x: 0, y: 0, width: W, height: H } });
  await b0.close(); console.log("gerado:", E.arquivo);
})();
