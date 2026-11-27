// trabalho.js - Web Worker comum aos modulos: le o arquivo e analisa as faixas fora
// da pagina, para a interface nao travar. Uso: trabalho.js?m=forcas | ?m=eletrica | ?m=tracao | ?m=saques.
// Guarda o ensaio atual (preparar) para as faixas seguintes (analisar).
const m = new URL(self.location.href).searchParams.get("m");
const MODULOS = { forcas: "../../forcas/js/analise.js", tracao: "../../tracao/js/analise.js", saques: "../../saques/js/analise.js" };
const carregando = import(MODULOS[m] || "../../eletrica/js/analise.js");
let E = null;

// registrado ja, antes do import terminar: mensagens que chegam antes nao se perdem
self.onmessage = async ({ data: { id, tipo, args } }) => {
  let A;
  try { A = await carregando; } catch { self.postMessage({ id, indisponivel: true }); return; }
  const log = [];
  try {
    // LE_BYTES: o modulo decodifica o arquivo (ex.: tracao, Windows-1252 do Tesc)
    // args.arquivos: partes de uma medicao (DynoWare em partes), lidas e juntadas na ordem
    const ler = (f) => (A.LE_BYTES ? f.arrayBuffer().then((b) => new Uint8Array(b)) : f.text());
    const conteudo = tipo === "preparar" ? await (args.arquivos ? Promise.all(args.arquivos.map(ler)) : ler(args.arquivo)) : null;
    const r = tipo === "preparar" ? (E = A.prepararEnsaio(conteudo, args.nome, args.p, log))
      : A.analisarFaixa(E, args.c1, args.c2, args.rotulo, args.p, args.op, log);
    self.postMessage({ id, ok: true, r, log });
  } catch (e) {
    self.postMessage({ id, ok: false, erro: e.message, log });
  }
};
