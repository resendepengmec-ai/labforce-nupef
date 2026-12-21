// armazem.js - gravacao de um registro (ensaio de desgaste, estudo de vida) na pasta do usuario,
// comum aos modulos. Uso: criarArmazem({ bd: "labforce-xxx", sufixo: "xxx", id: "xxx-pasta" }).
//  - Chrome/Edge (File System Access): o usuario escolhe a PASTA. Cada gravacao escreve
//    <nome>.<sufixo>.json; antes, a versao anterior vira <nome>.<sufixo>.bak.json. A pasta fica
//    lembrada neste navegador.
//  - Outros navegadores (Firefox, Safari): sem gravacao direta; o modulo oferece baixar e abrir.
//  - Em todos: copia do ultimo estado no IndexedDB, com o contador de gravacoes, para detectar um
//    arquivo mais antigo na retomada e recuperar se a gravacao falhar.
// Nada sai do computador.
export const temPasta = typeof window !== "undefined" && "showDirectoryPicker" in window;

// nome de arquivo seguro a partir do nome do registro
export const nomeArquivo = (nome, padrao = "registro") => (String(nome || padrao).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.-]+/g, "_").replace(/^[._]+|[._]+$/g, "").slice(0, 60) || padrao);

export async function permitir(h) {
  const o = { mode: "readwrite" };
  if ((await h.queryPermission(o)) === "granted") return true;
  return (await h.requestPermission(o)) === "granted";
}
async function escrever(pasta, nome, conteudo) {
  const fh = await pasta.getFileHandle(nome, { create: true }), w = await fh.createWritable();
  await w.write(conteudo); await w.close();       // o Chrome grava num arquivo temporario e troca no close
}

export function criarArmazem({ bd: nomeBD, sufixo, id }) {
  const reArq = new RegExp(`\\.${sufixo}\\.json$`, "i"), reBak = /\.bak\.json$/i;
  function bd() {
    return new Promise((ok, erro) => {
      const r = indexedDB.open(nomeBD, 1);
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
  return {
    temPasta, permitir, nomeArquivo: (n) => nomeArquivo(n, sufixo),
    arquivoDe: (nome) => `${nomeArquivo(nome, sufixo)}.${sufixo}.json`,
    async pastaLembrada() {
      if (!temPasta) return null;
      const h = await bdLer("cfg", "pasta");
      return h && typeof h.queryPermission === "function" ? h : null;
    },
    async escolherPasta() {
      const h = await window.showDirectoryPicker({ id, mode: "readwrite", startIn: "documents" });
      await bdGravar("cfg", "pasta", h);
      return h;
    },
    // registros na pasta: [{arquivo, texto}] (sem as copias .bak)
    async listar(pasta) {
      const lista = [];
      for await (const [nome, h] of pasta.entries()) {
        if (h.kind !== "file" || !reArq.test(nome) || reBak.test(nome)) continue;
        try { lista.push({ arquivo: nome, texto: await (await h.getFile()).text() }); } catch { /* ilegivel: fora da lista */ }
      }
      return lista;
    },
    // grava o registro: a versao que estava na pasta vira .bak; depois grava a nova
    async gravar(pasta, nome, json) {
      const base = nomeArquivo(nome, sufixo), arq = `${base}.${sufixo}.json`;
      try { const atual = await (await (await pasta.getFileHandle(arq)).getFile()).text(); if (atual) await escrever(pasta, `${base}.${sufixo}.bak.json`, atual); }
      catch (e) { if (e.name !== "NotFoundError") throw e; }
      await escrever(pasta, arq, json);
      return arq;
    },
    gravarArquivo: (pasta, nome, conteudo) => escrever(pasta, nome, conteudo),
    guardarCopia: (reg) => bdGravar("copias", reg.id, { gravacao: reg.gravacao, atualizado: reg.atualizado, json: JSON.stringify(reg) }),
    // ultimo registro mexido neste navegador (para oferecer a recuperacao ao abrir a pagina)
    lembrarUltimo: (idReg) => bdGravar("cfg", "ultimo", idReg),
    ultimo: () => bdLer("cfg", "ultimo"),
    async lerCopia(idReg) {
      const c = await bdLer("copias", idReg);
      try { return c ? JSON.parse(c.json) : null; } catch { return null; }
    },
  };
}
