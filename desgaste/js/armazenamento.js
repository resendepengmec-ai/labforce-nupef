// armazenamento.js - pasta do ensaio de desgaste (mecanismo comum em comum/js/armazem.js).
// Mantem a interface usada por painel_ensaio.js.
import { criarArmazem } from "../../comum/js/armazem.js";

const A = criarArmazem({ bd: "labforce-desgaste", sufixo: "desgaste", id: "desgaste-ensaio" });
export const { temPasta, permitir, pastaLembrada, escolherPasta, gravarArquivo, guardarCopia, lerCopia } = A;
export const nomeArquivo = (nome) => A.nomeArquivo(nome || "ensaio");
export const listarEnsaios = A.listar;
export const gravarEnsaio = (pasta, ens, json) => A.gravar(pasta, ens.nome, json);
