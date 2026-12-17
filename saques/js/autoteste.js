// autoteste.js - verificacao do modulo SAQUES com sinais sinteticos de resposta conhecida.
// Roda no navegador (manual, secao 5) e no Node (testes/teste_saques.js).
// Depois dos sinteticos, roda TODOS os ensaios da pasta exemplos/ pelo fluxo completo da pagina e
// confere os histogramas com as referencias do aplicativo Windows (testes/referencias.json).
import { FS, CANAIS, lerCNF, codificar, decodificar, alinhamento, lerAQI, gravarAQI, mediasJanela, histogramas, trechos, classes, estatistica, tensaoBateria, CAL_PADRAO } from "./nucleo.js";
import { prepararEnsaio, analisarFaixa, PADRAO } from "./analise.js";
import { PARAMETROS, classificar, classificarEnsaio, faixaArco, medidas } from "./transferencia.js";

const CNF = "[Calibracao]\r\nAngularU1=0,00301\r\nLinearU1=0,53245\r\nAngularI1=0,01846\r\nLinearI1=1,19509\r\nAngularVaP2=,01733832\r\nAngularVz1=5,59517E-4\r\nLinearVz1=13,07361\r\nOffSet = 99944\r\n[Minimos]\r\nU1min = 2,0\r\nI1min = 5,0\r\nIarcoMin = 20,0\r\n";

// Curto-circuito sintetico: ciclos de 10 ms (8 ms de arco a 22 V / 150 A, 2 ms de curto a 3 V / 250 A),
// com um pico isolado de 1 amostra dentro de cada curto (a retencao de 1 ms nao deixa o curto se partir)
export function curtoSintetico(seg = 2) {
  const n = Math.round(seg * FS), s = {};
  for (const k of CANAIS) s[k] = new Float32Array(n);
  for (let q = 0; q < n; q++) {
    const fase = q % 50, curto = fase >= 40;                   // 50 amostras = 10 ms; 10 amostras = 2 ms
    s.U1[q] = curto ? (fase === 45 ? 22 : 3) : 22; s.I1[q] = curto ? 250 : 150; s.Va1[q] = 6; s.Vz1[q] = 15;
  }
  return s;
}

// Le um arquivo do modulo: fetch no navegador, fs no Node (URL file:).
async function lerArquivo(rel) {
  const u = new URL(rel, import.meta.url);
  if (u.protocol === "file:") { const { readFile } = await import("node:fs/promises"); return new Uint8Array(await readFile(u)); }
  const r = await fetch(u, { cache: "no-cache" });
  if (!r.ok) throw new Error(`${rel}: HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

// Todos os ensaios de exemplo: leitura, fontes em uso, analise da faixa sugerida (como na pagina)
// e histogramas do ensaio inteiro iguais aos do aplicativo Windows.
async function todosExemplos(ok, perto, aoProgresso) {
  const R = JSON.parse(new TextDecoder().decode(await lerArquivo("../testes/referencias.json")));
  const nomes = [...Object.keys(R.aqi), ...Object.keys(R.aqm)].sort();
  ok(nomes.length === 11, `11 ensaios de exemplo nas referencias (${nomes.length})`);
  for (const [j, nome] of nomes.entries()) {
    aoProgresso?.(`Ensaio ${j + 1} de ${nomes.length}: ${nome}`);
    try {
      const E = prepararEnsaio(await lerArquivo(`../exemplos/${nome}`), nome, { ...PADRAO }, []);
      const ref = R.aqi[nome] || R.aqm[nome];
      ok(E.N === ref.N, `${nome}: numero de amostras (${E.N} != ${ref.N})`);
      const ativas = E.fontes.filter((f) => f.ativa).map((f) => f.f);
      ok(ativas.length > 0, `${nome}: nenhuma fonte em uso`);
      const r = analisarFaixa(E, E.sugestao[0], E.sugestao[1], nome, { ...PADRAO, fontes: ativas }, { graficos: false }, []);
      ok(r.fontes.length === ativas.length && ativas.every((f) => r.arquivos[`fonte${f}_medias.csv`]), `${nome}: analise da faixa e arquivos de saida`);
      if (E.tipo !== "aqi") continue;
      // caracterizacao da transferencia: mesmos modos, frases e medidas (1e-9) do aplicativo Windows
      for (const [chave, T] of Object.entries(R.transferencia || {})) {
        if (!chave.startsWith(nome + "|")) continue;
        const f = chave.split("|")[1][0], u = E.sig["U" + f], i = E.sig["I" + f], [a, b] = faixaArco(i);
        ok(a === T.faixa[0] && b === T.faixa[1], `${chave}: trecho com arco`);
        const c = classificarEnsaio(u.subarray(a, b), i.subarray(a, b), { ...PARAMETROS, x_dp: T.x });
        ok(c.predominante === T.predominante && c.janelas.length === T.janelas.length, `${chave}: modo predominante ${c.predominante} != ${T.predominante}`);
        T.janelas.forEach((j, q) => {
          const m = c.janelas[q]; if (!m) return;
          ok(m.modo === j.modo && m.motivo === j.motivo, `${chave} janela ${q}: ${m.modo} != ${j.modo}`);
          for (const [k, v] of Object.entries(j.m)) {
            if (v === null) ok(!Number.isFinite(m.medidas[k]), `${chave} janela ${q}: ${k} deveria ser indefinida`);
            else perto(m.medidas[k], v, 1e-9, `${chave} janela ${q}: ${k}`);
          }
        });
      }
      for (const [f, F] of Object.entries(ref.fontes)) {
        const h = histogramas(E.sig["U" + f], E.sig["I" + f]);
        for (const [k, v] of Object.entries(F.hist)) {
          ok(h[k].n === v.n, `${nome} fonte ${f}: n de ${k} (${h[k].n} != ${v.n})`);
          if (v.media !== null) perto(h[k].media, v.media, 1e-9, `${nome} fonte ${f}: media de ${k}`);
        }
      }
    } catch (e) { ok(false, `${nome}: ${e.message}`); }
  }
}

// sinais sinteticos deterministicos para o classificador da transferencia (5000 Hz)
function onda(seg, fn) {
  const n = Math.round(seg * FS), u = new Float64Array(n), i = new Float64Array(n);
  let x = 12345;                                            // gerador congruente: ruido reprodutivel em [-1, 1)
  const rnd = () => { x = (1103515245 * x + 12345) % 2147483648; return 2 * x / 2147483648 - 1; };
  for (let q = 0; q < n; q++) [u[q], i[q]] = fn(q, rnd);
  return [u, i];
}
function testeTransferencia(ok) {
  const modo = (s, p = PARAMETROS) => classificarEnsaio(s[0], s[1], p).predominante;
  ok(modo(onda(3, (q) => ((q % 50) >= 40 ? [3, 250] : [22, 150]))) === "curto_circuito", "transferencia: curto-circuito sintetico");
  ok(modo(onda(3, (q) => ((q % 50) < 10 ? [32, 350] : [22, 60]))) === "pulsado", "transferencia: pulsado sintetico");
  ok(modo(onda(3, (q) => ((q % 84) < 42 ? [20, 150] : [-20, -150]))) === "ca", "transferencia: corrente alternada sintetica");
  ok(modo(onda(3, (q) => ((q % 1000) >= 100 && (q % 1000) < 110 ? [3, 250] : [30, 250]))) === "misto", "transferencia: misto sintetico");
  const glob = onda(3, (q, r) => [30, 200 * (1 + 0.2 * r())]), got = onda(3, (q, r) => [30, 250 * (1 + 0.05 * r())]);
  ok(modo(glob) === "sem_curto" && modo(got) === "sem_curto", "transferencia: sem X, globular e goticular saem sem_curto");
  const px = { ...PARAMETROS, x_dp: 8 };
  ok(modo(glob, px) === "globular" && modo(got, px) === "goticular", "transferencia: com X, globular e goticular");
  ok(classificar(new Float64Array(0), new Float64Array(0)).modo === "indeterminado" && classificarEnsaio(new Float64Array(0), new Float64Array(0)).predominante === "indeterminado", "transferencia: sinal vazio");
  ok(classificar(...onda(0.1, () => [22, 150])).motivo.includes("janela curta"), "transferencia: janela curta");
  const nan = onda(1, (q) => ((q % 50) >= 40 ? [3, 250] : [22, 150])); nan[1][100] = NaN;
  ok(classificar(...nan).modo === "indeterminado", "transferencia: NaN");
  ok(classificar(...onda(1, () => [2, 300])).modo === "sem_arco", "transferencia: curto continuo = sem arco");
  ok(classificar(...onda(1, (q) => ((q % 50) >= 40 ? [-3, -250] : [-22, -150]))).modo === "curto_circuito", "transferencia: polaridade invertida");
  const dip = (w) => medidas(...onda(1, (q) => [(q % 1000) >= 500 && (q % 1000) < 500 + w ? 2 : 25, 200])).n_curtos;
  ok(dip(1) === 0 && dip(2) === 5, "transferencia: curto de 1 amostra nao conta, de 2 conta");
  ok(classificarEnsaio(...onda(2.6, (q) => ((q % 50) >= 40 ? [3, 250] : [22, 150]))).janelas.length === 2, "transferencia: ultima janela incompleta descartada");
}

export async function autoteste({ exemplos = true, aoProgresso = null } = {}) {
  let nOK = 0;
  const falhas = [], ok = (c, msg) => { if (c) nOK++; else falhas.push(msg); };
  const perto = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol * Math.max(Math.abs(b), 1e-12), `${msg}: ${a} != ${b}`);

  // calibracao: virgula decimal, ",0173", notacao E e padroes
  const C = lerCNF(CNF), c = C.v;
  ok(C.lidas === 11, `CNF: 11 chaves lidas (${C.lidas})`);
  perto(c.AngularU1, 0.00301, 1e-12, "CNF virgula decimal"); perto(c.AngularVaP2, 0.01733832, 1e-12, "CNF ',0173…'");
  perto(c.AngularVz1, 5.59517e-4, 1e-12, "CNF notacao E"); ok(c.UbatMin === 11.8 && c.AngularI2 === CAL_PADRAO.AngularI2, "CNF: padroes do executavel");

  // codificacao e decodificacao: erro de no maximo meio LSB; minimos zerados
  const s = curtoSintetico(0.2), w = codificar(s, c, 12.6), d = decodificar(w, c);
  let eu = 0, ei = 0; for (let q = 0; q < d.n; q++) { eu = Math.max(eu, Math.abs(d.sig.U1[q] - s.U1[q])); ei = Math.max(ei, Math.abs(d.sig.I1[q] - s.I1[q])); }
  ok(d.n === s.U1.length && eu <= c.AngularU1 / 2 + 1e-6 && ei <= c.AngularI1 / 2 + 1e-5, `codec: U ${eu}, I ${ei}`);
  ok(d.sig.U2.every((v) => v === 0) && d.sig.I2.every((v) => v === 0), "codec: canais abaixo do minimo zerados");
  perto(tensaoBateria(d.bat, c), 12.6, 0.005, "bateria pelo campo de estado");

  // alinhamento nos 8 deslocamentos, com a fonte 2 parada (canais em zero)
  let alinhou = 0;
  for (let k = 0; k < 8; k++) {
    const ww = new Int16Array(w.length - 8); ww.set(w.subarray(k, k + ww.length));
    const a = alinhamento(ww, c), esperado = (8 - k) % 8;
    if (a.desloc === esperado && a.conf >= 0.5) alinhou++;
  }
  ok(alinhou === 8, `alinhamento correto em ${alinhou} de 8 deslocamentos`);

  // .aqi: gravar e ler de volta, com o bloco de informacoes em Windows-1252
  const info = { obs: ["Ensaio de verificação", ""], fonte1: { cabecalho: "Fonte 1", Processo: "MIG/MAG", "Diâmetro do arame (mm)": "1,2", "Tipo de gás": "Ar + 25 % CO₂" } };
  const A = lerAQI(gravarAQI(s, info));
  ok(A.N === s.U1.length && CANAIS.every((k) => A.sig[k].every((v, q) => v === s[k][q])), ".aqi: sinais identicos apos gravar e ler");
  ok(A.info.obs[0] === "Ensaio de verificação" && A.info.fonte1.Processo === "MIG/MAG" && A.info.fonte1["Tipo de gás"] === "Ar + 25 % CO?", ".aqi: informacoes (Windows-1252)");

  // trechos com retencao de 1 ms
  const t = trechos((q) => [0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1][q] === 1, 16);
  ok(JSON.stringify(t) === JSON.stringify({ ini: [1, 15], fim: [8, 16] }), "trechos: lacuna de 4 amostras unida, de 7 separada");

  // transferencia: T = 10 ms, Tc = 2 ms, Ta = 8 ms, Ip = 250 A; pico de 1 amostra no curto ignorado
  const S = curtoSintetico(2), h = histogramas(S.U1, S.I1);
  ok(h.T.n === 199 && Math.abs(h.T.media - 10) < 1e-9 && h.T.dp < 1e-9, `T: n ${h.T.n}, media ${h.T.media}`);
  ok(h.Tc.n === 199 && Math.abs(h.Tc.media - 2) < 1e-9 && Math.abs(h.Ta.media - 8) < 1e-9, `Tc ${h.Tc.media} e Ta ${h.Ta.media}`);
  ok(h.Ip.n === 200 && h.Ip.media === 250, `Ip: n ${h.Ip.n}, media ${h.Ip.media}`);
  const um = (22 * 41 + 3 * 9) / 50, im = (150 * 40 + 250 * 10) / 50, p = (22 * 40 * 150 + 22 * 250 + 3 * 250 * 9) / 50 / 1000;
  perto(h.geral.uLim, um - 5, 1e-6, "limiar automatico de tensao (media de |U| - 5 V)");
  const hm = histogramas(S.U1, S.I1, { uLim: 10, iLim: 200 });
  ok(hm.geral.uLim === 10 && hm.geral.uAlto === 10 && hm.T.n === 199, "limiares informados");

  // medias de 1 s: tensao, corrente, potencia, tempo sob arco e arame
  const m = mediasJanela(S, 1, 1, 20, { densidade: 8.88 });
  ok(m.t.length === 2, "medias: 2 amostras em 2 s");
  perto(m.Um[0], um, 1e-6, "Um"); perto(m.Im[0], im, 1e-6, "Im"); perto(m.P[0], p, 1e-6, "P = media de u.i");
  perto(m.tsa[0], 1, 1e-12, "tempo sob arco"); perto(m.Qm[0], 6 / 60, 1e-6, "arame consumido em 1 s a 6 m/min"); perto(m.QmA[1], 0.2, 1e-6, "arame acumulado");

  // classes e estatistica
  const cl = classes([1.1, 1.9, 2.0, 3.5], 1);
  ok(JSON.stringify(cl.cont) === "[2,1,1,0]" && cl.bordas[0] === 1, "classes de largura fixa");
  const e = estatistica([2, 4, 4, 4, 5, 5, 7, 9]);
  ok(e.media === 5 && Math.abs(e.dp - 2.138089935299395) < 1e-12, "media e desvio-padrao amostral");

  // fluxo completo: arquivo .aqi -> faixa sugerida -> resultados
  const log = [], E = prepararEnsaio(gravarAQI(S, {}), "sintetico.aqi", { ...PADRAO }, log);
  ok(E.fontes[0].ativa && !E.fontes[1].ativa, "fonte 1 em uso e fonte 2 parada");
  const r = analisarFaixa(E, 0, E.N - 1, "sintetico", { ...PADRAO, fontes: [1] }, { graficos: false, txt: true }, log);
  const x = r.fontes[0].res;
  perto(x.E, p * 2, 1e-6, "energia do arco [kJ]"); perto(x.massa, 0.2 * 8.88, 1e-6, "massa de arame [g]");
  ok(Number.isNaN(x.Hl), "sem velocidade de soldagem: sem energia por comprimento");
  ok(r.arquivos["fonte1_histogramas.csv"] && r.arquivos["fonte1_medias.csv"] && r.arquivos["instantaneos.txt"].length === E.N, "arquivos de saida");
  ok(r.arquivos["instantaneos.txt"][0] === "0,0000E+00\t2,2000E+01\t1,5000E+02\t6,0000E+00\t1,5000E+01\t0,0000E+00\t0,0000E+00\t0,0000E+00\t0,0000E+00", "TXT no formato do SAP V4");
  const r2 = analisarFaixa(E, 0, E.N - 1, "sintetico", { ...PADRAO, fontes: [1], vSold: 30 }, { graficos: false }, []);
  perto(r2.fontes[0].res.Hl, p * 60 / 300, 1e-9, "energia por comprimento [kJ/mm]");
  testeTransferencia(ok);
  if (exemplos) await todosExemplos(ok, perto, aoProgresso);
  return { nOK, falhas };
}
