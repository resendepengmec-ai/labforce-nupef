// analise.js - fluxo de um ensaio de forcas, separado da interface:
//   prepararEnsaio : le o arquivo, aplica a calibracao, verifica o tempo
//   analisarFaixa  : estatistica por canal, CSV da faixa e forca teorica
import { lerArquivo, metaDynoWare, juntarPartes, taxaDoTempo, estatistica, corteTeorico, componentes, COMPONENTES, compValido, atritoMerchant, muTermico, ATRITO_TERMICO } from "./nucleo.js";
import { sprintf, nv, nv6g } from "../../comum/js/formato.js";
import { DINAMOMETROS, verificarFaixa } from "./dinamometros.js";
import { analisarDistribuicao, relatorioDistribuicao, linhaDistribuicao } from "../../comum/js/distribuicao.js";

export const VERSAO = "web 2.5.0";
export const CANAIS = [
  { k: "fx", rot: "Fx" }, { k: "fy", rot: "Fy" }, { k: "fz", rot: "Fz" }, { k: "fr", rot: "Fr" },
];
export const ROT = { fx: "Fx", fy: "Fy", fz: "Fz", fr: "Fr" };
export const PADRAO = {
  mapa: ["tempo", "fx", "fy", "fz"], k: { fx: 1, fy: 1, fz: 1 }, duracaoMin: 0,
  teorico: { ap: 2, fn: 0.25, vc: 120, kr: 90, g0: 0, kc1: null, mc: 0.25, canal: "fz" },
  atrito: { g0: 0, A: null, T: null, ...ATRITO_TERMICO },
};

export const CAB_COMP = "Faixa;Processo;CompA;CanalA;MediaA[N];CompB;CanalB;MediaB[N];CompP;CanalP;MediaP[N];Fa[N];Fa/Fp[-]";
export const CAB_FERRAMENTA = "Identificacao;MaterialFerramenta;Revestimento;MaterialPeca;g0[graus];kr[graus];a0[graus];r_ponta[mm];r_aresta[um];VB[mm]";
// texto livre em CSV: sem ponto e virgula nem quebra de linha; valor iniciado por = + - @ ganha
// apostrofo, para a planilha nao o interpretar como formula
export const textoCSV = (v) => { const t = String(v ?? "").trim().replace(/\s*[;\r\n\t]+\s*/g, ", "); return /^[=+\-@]/.test(t) ? "'" + t : t; };
export function linhaFerramenta(f = {}) {
  const n = (v) => (Number.isFinite(v) ? nv(v, "%g") : "");
  return [textoCSV(f.id), textoCSV(f.material), textoCSV(f.revestimento), textoCSV(f.peca), n(f.g0), n(f.kr), n(f.a0), n(f.re), n(f.rb), n(f.vb)].join(";");
}
export const temFerramenta = (f) => !!f && Object.values(f).some((v) => (typeof v === "string" ? v.trim() !== "" : Number.isFinite(v)));
// Avisos do atrito conforme a ferramenta informada (limites da analise por forcas; Puls, Klocke e Lung, 2014)
export function avisosAtrito(f = {}, q, teo) {
  const a = [];
  if (Number.isFinite(f.kr) && Math.abs(f.kr - 90) > 1e-9) a.push(sprintf("angulo de posicao kr = %g graus: o corte nao e ortogonal; mu e uma aproximacao.", f.kr));
  if (f.re > 0) a.push(sprintf("raio de ponta %g mm: parte da aresta corta fora do plano ortogonal; mu e uma aproximacao.", f.re));
  if (f.vb > 0) a.push(sprintf("desgaste de flanco VB = %g mm: a forca no flanco entra em FT e FN; mu aparente difere do atrito na face.", f.vb));
  if (f.rb > 0) a.push(teo && teo.fn > 0 && Number.isFinite(f.kr)
    ? sprintf("raio de aresta %g um = %.2f x a espessura de corte hm (%.3f mm): quanto maior a razao, maior a parcela de sulcamento em mu.", f.rb, f.rb / 1000 / (teo.fn * Math.sin(f.kr * Math.PI / 180)), teo.fn * Math.sin(f.kr * Math.PI / 180))
    : sprintf("raio de aresta %g um: a forca de sulcamento na aresta entra em mu aparente.", f.rb));
  if (Number.isFinite(q.T) && q.mu0 === ATRITO_TERMICO.mu0 && q.T0 === ATRITO_TERMICO.T0 && q.m === ATRITO_TERMICO.m && q.Tf === ATRITO_TERMICO.Tf)
    a.push(`modelo termico com os parametros padrao, validos so para AISI 1045 com WC-6Co sem revestimento${f.material || f.revestimento || f.peca ? ` (informado: ferramenta ${[f.material, f.revestimento].filter(Boolean).join(", ") || "-"}; peca ${f.peca || "-"})` : ""}.`);
  return a;
}
export const CAB_ATRITO = "Faixa;g0[graus];Fc[N];Ff[N];FT[N];FN[N];mu[-];beta[graus];A[mm2];tau[MPa];sigma[MPa];T[C];mu_modelo[-];mu0[-];T0[C];m[-];Tfusao[C]";
export const CAB_RESUMO = "Faixa;Canal;t_ini[s];t_fim[s];n;fs[Hz];Media[N];RMS[N];Pico[N];DP[N];CV[-];FatorCrista[-];Curtose[-];Assimetria[-];FreqDom[Hz]";
export const CAB_TEORICO = "Faixa;ap[mm];fn[mm/rot];vc[m/min];kr[graus];g0[graus];kc1[N/mm2];mc[-];hm[mm];kc[N/mm2];Fc_teorica[N];Pc[kW];Q[cm3/min];Canal;Fc_medida[N];Diferenca[%]";

// texto: o arquivo, ou uma lista com as partes de uma medicao do DynoWare (_000, _001, ...), na ordem
export function prepararEnsaio(texto, nome, p, log) {
  const partes = Array.isArray(texto) ? texto : [texto], avisosJuncao = [];
  const L = partes.length > 1 ? juntarPartes(partes.map((x) => lerArquivo(x, p.mapa, p.k)), avisosJuncao) : lerArquivo(partes[0], p.mapa, p.k);
  const meta = metaDynoWare(partes[0]);
  if (L.N < 8) throw new Error("arquivo sem 4 colunas numéricas válidas (revise o mapeamento das colunas).");
  const tx = taxaDoTempo(L.t);
  if (!tx.crescente) throw new Error("a coluna de tempo não é crescente (revise o mapeamento das colunas).");
  log.push("");
  log.push(sprintf("%s: %d amostras | fs = %.6g Hz (pela coluna de tempo) | duracao %.3f s | %d linha(s) de texto ignorada(s)",
    nome, L.N, tx.fs, L.t[L.N - 1] - L.t[0], L.ignoradas));
  if (L.cabecalho) log.push("  cabecalho: " + L.cabecalho);
  if (partes.length > 1) log.push(sprintf("  %d partes juntadas (exportacao do DynoWare em partes).", partes.length));
  for (const a of avisosJuncao) log.push(`AVISO ${nome}: ${a}`);
  // exportacao parcial: menos amostras que as declaradas no cabecalho do DynoWare
  if (meta && meta.amostras > 0 && L.N < meta.amostras * 0.999) {
    const tem = L.t[L.N - 1] - L.t[0], tot = meta.tMed > 0 ? meta.tMed : (meta.fs > 0 ? (meta.amostras - 1) / meta.fs : NaN);
    log.push(sprintf("AVISO %s: o arquivo tem %d das %d amostras da medicao (%.3g s de %.3g s, %.0f %%). O DynoWare exportou a medicao em partes (_000, _001, ...) ou so um trecho dela. Para analisar a medicao inteira, escolha todas as partes juntas: o modulo junta as partes de uma mesma medicao.",
      nome, L.N, meta.amostras, tem, tot, 100 * L.N / meta.amostras));
  }
  // mais amostras que as declaradas: parte repetida ou exportacoes diferentes da mesma medicao
  if (meta && meta.amostras > 0 && L.N > meta.amostras * 1.001)
    log.push(sprintf("AVISO %s: o ensaio tem %d amostras, mais que as %d declaradas no cabecalho. Confira se uma parte foi escolhida duas vezes ou se arquivos de exportacoes diferentes da mesma medicao foram misturados.", nome, L.N, meta.amostras));
  if (tx.desvio > 1) log.push(sprintf("AVISO %s: o passo de tempo variou ate %.1f %% do passo medio. Estatisticas validas; frequencia dominante com erro.", nome, tx.desvio));
  if (p.modelo && DINAMOMETROS[p.modelo]) {
    const mn = {}, mx = {};
    for (const c of ["fx", "fy", "fz"]) { let a = Infinity, b = -Infinity; for (const v of L.F[c]) { if (v < a) a = v; if (v > b) b = v; } mn[c] = a; mx[c] = b; }
    for (const a of verificarFaixa(p.modelo, mn, mx)) log.push(`AVISO ${nome}: ${a}. Confira a faixa do amplificador e se houve sobrecarga.`);
  }
  return { nome, ...L, fs: tx.fs, desvio: tx.desvio };
}

// Espectro de amplitude de pico (Hann, sem a media) a partir do |X| da frequencia
// dominante (mesma janela e mesma media): 2|X|/soma(w), sem o DC
function amplitudePico(A, N) {
  let sw = 0;
  for (let i = 0; i < N; i++) sw += 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
  return Float64Array.from({ length: A.length - 1 }, (_, i) => Math.max(2 * A[i + 1] / sw, 1e-9));
}

// c1, c2: indices base 0 inclusivos; op: {teorico, fft: bool}
export function analisarFaixa(E, c1, c2, rotulo, p, op, log) {
  const n = c2 - c1 + 1, fs = E.fs, t0 = E.t[c1], t1 = E.t[c2];
  const est = {}, Abs = {};
  for (const { k } of CANAIS) est[k] = estatistica(E.F[k].subarray(c1, c2 + 1), fs, op.fft && k !== "fr" ? (A) => { Abs[k] = A; } : null);
  const R = { rotulo, c1, c2, t0, t1, tu: t1 - t0, n, est, arquivos: {} };
  log.push("");
  log.push(sprintf("%s | %.3f s a %.3f s (%.3f s, %d amostras) | resolucao espectral %.3f Hz", rotulo, t0, t1, t1 - t0, n, est.fz.df));
  log.push("  canal   media[N]    RMS[N]   pico[N]     DP[N]     CV  crista  curtose  assim.  fdom[Hz]");
  for (const { k, rot } of CANAIS) {
    const s = est[k];
    log.push(sprintf("  %-4s %10.2f %9.2f %9.2f %9.2f %6.3f %7.3f %8.3f %7.3f %9.2f", rot, s.media, s.rms, s.pico, s.dp, s.cv, s.crista, s.curtose, s.assimetria, s.fdom));
  }
  // distribuicao dos valores na faixa: melhor ajuste e metrica recomendada (comum/js/distribuicao.js)
  R.dist = {}; R.linhasDist = [];
  log.push("  Distribuicao (melhor ajuste pelo AIC; KS D = afastamento entre dados e modelo):");
  for (const { k, rot } of CANAIS) {
    const dd = analisarDistribuicao(E.F[k].subarray(c1, c2 + 1));
    R.dist[k] = dd;
    log.push(...relatorioDistribuicao(rot, dd, "N", (v) => sprintf("%.2f", v)));
    R.linhasDist.push(linhaDistribuicao(rotulo, rot, dd, nv));
  }
  const d = p.modelo && DINAMOMETROS[p.modelo];
  if (d) {
    const fnMin = 1000 * Math.min(d.fn.x, d.fn.y, d.fn.z);
    for (const { k, rot } of CANAIS.slice(0, 3)) {
      if (est[k].fdom > 0.5 * fnMin) log.push(sprintf("  AVISO: frequencia dominante de %s (%.0f Hz) acima de metade da frequencia natural do %s (%.0f Hz); amplitude pode estar amplificada.", rot, est[k].fdom, d.nome, fnMin));
    }
  }
  // valor sem definicao (frequencia dominante com menos de 8 amostras) vai vazio para o CSV
  const nf = (v, f) => (Number.isFinite(v) ? nv(v, f) : "");
  R.linhasResumo = CANAIS.map(({ k, rot }) => {
    const s = est[k];
    return [rotulo, rot, nv(t0, "%.4f"), nv(t1, "%.4f"), String(n), nv(fs, "%.6g"), nv(s.media, "%.3f"), nv(s.rms, "%.3f"),
      nv(s.pico, "%.3f"), nv(s.dp, "%.3f"), nv(s.cv, "%.4f"), nv(s.crista, "%.4f"), nv(s.curtose, "%.4f"), nv(s.assimetria, "%.4f"), nf(s.fdom, "%.3f")].join(";");
  });
  // dados da faixa (forcas ja calibradas)
  const linhas = ["tempo[s];Fx[N];Fy[N];Fz[N];Fr[N]"];
  for (let i = c1; i <= c2; i++) {
    linhas.push(nv6g(E.t[i]) + ";" + nv6g(E.F.fx[i]) + ";" + nv6g(E.F.fy[i]) + ";" + nv6g(E.F.fz[i]) + ";" + nv6g(E.F.fr[i]));
  }
  R.arquivos[`${rotulo}_faixa.csv`] = linhas;
  if (op.fft && Abs.fx && Abs.fy && Abs.fz) {
    const Y = { fx: amplitudePico(Abs.fx, n), fy: amplitudePico(Abs.fy, n), fz: amplitudePico(Abs.fz, n) };
    R.espectro = { f: Float64Array.from({ length: Y.fx.length }, (_, i) => (i + 1) * fs / n), Y };
  }
  // componentes da forca (conforme a montagem) e razao Fa/Fp
  {
    const tipo = COMPONENTES[p.tipo] ? p.tipo : "torneamento", K = COMPONENTES[tipo], comp = compValido(p.comp) ? p.comp : K.padrao;
    const c = componentes(E.F, c1, c2, comp);
    R.comp = { ...c, tipo, mapa: comp, rot: K.rot };
    log.push(sprintf("  Componentes (%s): %s = %s %.2f N | %s = %s %.2f N | %s = %s %.2f N | Fa = %.2f N | Fa/Fp = %s",
      tipo, K.rot.a, ROT[comp.a], c.a, K.rot.b, ROT[comp.b], c.b, K.rot.p, ROT[comp.p], c.p, c.fa, Number.isFinite(c.razao) ? sprintf("%.3f", c.razao) : "indefinida (Fp ~ 0)"));
    R.linhaComp = [rotulo, tipo, K.rot.a, ROT[comp.a], nv(c.a, "%.3f"), K.rot.b, ROT[comp.b], nv(c.b, "%.3f"), K.rot.p, ROT[comp.p], nv(c.p, "%.3f"), nv(c.fa, "%.3f"), Number.isFinite(c.razao) ? nv(c.razao, "%.4f") : ""].join(";");
  }
  // atrito na face da ferramenta (Puls; Klocke; Lung, 2014): mu = FT/FN, tensoes medias e modelo termico
  if (op.atrito && R.comp.tipo === "torneamento") {
    const q = { ...PADRAO.atrito, ...(p.atrito || {}) }, Fc = Math.abs(R.comp.a), Ff = Math.abs(R.comp.b), a = atritoMerchant(Fc, Ff, q.g0);
    const temA = q.A > 0, temT = Number.isFinite(q.T);
    R.atrito = { ...a, Fc, Ff, g0: q.g0, A: temA ? q.A : NaN, tau: temA ? a.FT / q.A : NaN, sigma: temA ? a.FN / q.A : NaN,
      T: temT ? q.T : NaN, muModelo: temT ? muTermico(q.T, q) : NaN, modelo: { mu0: q.mu0, T0: q.T0, m: q.m, Tf: q.Tf } };
    const A = R.atrito, f = (v, fmt) => (Number.isFinite(v) ? nv(v, fmt) : "");
    log.push(sprintf("  Atrito na face (g0 = %g graus): FT = %.2f N | FN = %.2f N | mu = FT/FN = %s | beta = %s graus",
      q.g0, a.FT, a.FN, Number.isFinite(a.mu) ? sprintf("%.3f", a.mu) : "indefinido (FN <= 0)", Number.isFinite(a.mu) ? sprintf("%.2f", a.beta) : "-"));
    if (temA) log.push(sprintf("  Tensoes medias de contato (A = %g mm2): tangencial %.1f MPa | normal %.1f MPa", q.A, A.tau, A.sigma));
    if (temT) log.push(sprintf("  Modelo termico (mu0 %g, T0 %g C, m %g, fusao %g C): mu(%g C) = %.3f", q.mu0, q.T0, q.m, q.Tf, q.T, A.muModelo));
    A.avisos = avisosAtrito(p.ferramenta, q, op.teorico ? p.teorico : null);
    for (const av of A.avisos) log.push("  AVISO atrito: " + av);
    R.linhaAtrito = [rotulo, nv(q.g0, "%g"), nv(Fc, "%.3f"), nv(Ff, "%.3f"), nv(a.FT, "%.3f"), nv(a.FN, "%.3f"), f(a.mu, "%.4f"), Number.isFinite(a.mu) ? nv(a.beta, "%.3f") : "",
      f(A.A, "%g"), f(A.tau, "%.2f"), f(A.sigma, "%.2f"), f(A.T, "%g"), f(A.muModelo, "%.4f"), nv(q.mu0, "%g"), nv(q.T0, "%g"), nv(q.m, "%g"), nv(q.Tf, "%g")].join(";");
  }
  if (op.teorico) {
    const q = p.teorico, c = corteTeorico(q), med = est[q.canal].media;
    const dif = 100 * (Math.abs(med) - c.Fc) / c.Fc;
    R.teorico = { ...c, medida: med, dif, canal: q.canal };
    log.push(sprintf("  Corte teorico (Sandvik/Kienzle): hm = %.4f mm | kc = %.0f N/mm2 | Fc = %.1f N | Pc = %.3f kW | Q = %.1f cm3/min",
      c.hm, c.kc, c.Fc, c.Pc, c.Q));
    log.push(sprintf("  Fc medida (media |%s|) = %.1f N | diferenca = %+.1f %% da teorica", ROT[q.canal], Math.abs(med), dif));
    R.linhaTeorico = [rotulo, nv(q.ap, "%g"), nv(q.fn, "%g"), nv(q.vc, "%g"), nv(q.kr, "%g"), nv(q.g0, "%g"), nv(q.kc1, "%g"), nv(q.mc, "%g"),
      nv(c.hm, "%.4f"), nv(c.kc, "%.1f"), nv(c.Fc, "%.1f"), nv(c.Pc, "%.4f"), nv(c.Q, "%.2f"), ROT[q.canal], nv(Math.abs(med), "%.1f"), nv(dif, "%.1f")].join(";");
  }
  return R;
}
