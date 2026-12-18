// armazenamento.js - onde o ensaio de desgaste fica entre uma sessao e outra (navegador).
//  - Chrome/Edge (File System Access): o usuario escolhe a PASTA do ensaio. Cada parada grava
//    <nome>.desgaste.json; antes, a versao anterior vira <nome>.desgaste.bak.json. A imagem medida
//    (PNG) e o CSV da curva vao para a mesma pasta. A pasta fica lembrada neste navegador.
//  - Outros navegadores (Firefox, Safari): sem gravacao direta; o usuario baixa o ensaio e o
//    abre de novo pelo botao. A tela avisa antes de fechar com alteracoes nao baixadas.
//  - Em todos: copia do ultimo estado no IndexedDB deste navegador, para detectar um arquivo
//    mais antigo na retomada (contador de gravacoes) e recuperar se a gravacao falhar.
// Nada sai do computador.

export const temPasta = typeof window !== "undefined" && "showDirectoryPicker" in window;
const BD = "labforce-desgaste";

function bd() {
  return new Promise((ok, erro) => {
    const r = indexedDB.open(BD, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("cfg"); r.result.createObjectStore("copias"); };
    r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error);
  });
}
async function bdLer(loja, chave) {
  try { const db = await bd(); return await new Promise((ok) => { const r = db.transaction(loja).objectStore(loja).get(chave); r.onsuccess = () => ok(r.result); r.onerror = () => ok(undefined); }); }
  catch { return undefined; }
}
async function bdGravar(loja, chave, valor) {
  try { const db = await bd(); await new Promise((ok) => { const t = db.transaction(loja, "readwrite"); t.objectStore(loja).put(valor, chave); t.oncomplete = ok; t.onerror = ok; }); }
  catch { /* sem IndexedDB (janela privada): segue sem a copia */ }
}

// nome de arquivo seguro a partir do nome do ensaio
export const nomeArquivo = (nome) => (String(nome || "ensaio").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.-]+/g, "_").replace(/^[._]+|[._]+$/g, "").slice(0, 60) || "ensaio");

// ---- pasta do ensaio (Chrome/Edge) ----------------------------------------------------
export async function pastaLembrada() {
  if (!temPasta) return null;
  const h = await bdLer("cfg", "pasta");
  return h && typeof h.queryPermission === "function" ? h : null;
}
export async function permitir(h) {
  const o = { mode: "readwrite" };
  if ((await h.queryPermission(o)) === "granted") return true;
  return (await h.requestPermission(o)) === "granted";
}
export async function escolherPasta() {
  const h = await window.showDirectoryPicker({ id: "desgaste-ensaio", mode: "readwrite", startIn: "documents" });
  await bdGravar("cfg", "pasta", h);
  return h;
}
// ensaios na pasta: [{arquivo, texto}] dos *.desgaste.json (sem as copias .bak)
export async function listarEnsaios(pasta) {
  const lista = [];
  for await (const [nome, h] of pasta.entries()) {
    if (h.kind !== "file" || !/\.desgaste\.json$/i.test(nome) || /\.bak\.json$/i.test(nome)) continue;
    try { lista.push({ arquivo: nome, texto: await (await h.getFile()).text() }); } catch { /* ilegivel: fora da lista */ }
  }
  return lista;
}
async function escrever(pasta, nome, conteudo) {
  const fh = await pasta.getFileHandle(nome, { create: true }), w = await fh.createWritable();
  await w.write(conteudo); await w.close();       // o Chrome grava num arquivo temporario e troca no close
}
// grava o ensaio: a versao que estava na pasta vira .bak; depois grava a nova
export async function gravarEnsaio(pasta, ens, json) {
  const base = nomeArquivo(ens.nome), arq = `${base}.desgaste.json`;
  try { const atual = await (await (await pasta.getFileHandle(arq)).getFile()).text(); if (atual) await escrever(pasta, `${base}.desgaste.bak.json`, atual); }
  catch (e) { if (e.name !== "NotFoundError") throw e; }
  await escrever(pasta, arq, json);
  return arq;
}
export const gravarArquivo = (pasta, nome, conteudo) => escrever(pasta, nome, conteudo);

// ---- copia no navegador ------------------------------------------------------------------
export const guardarCopia = (ens) => bdGravar("copias", ens.id, { gravacao: ens.gravacao, atualizado: ens.atualizado, json: JSON.stringify(ens) });
export async function lerCopia(id) {
  const c = await bdLer("copias", id);
  try { return c ? JSON.parse(c.json) : null; } catch { return null; }
}
