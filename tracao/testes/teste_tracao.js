// teste_tracao.js - roda o autoteste do modulo de tracao no Node
import { autoteste } from "../js/autoteste.js";
const r = await autoteste();
if (r.falhas.length) { console.log("FALHAS:\n  " + r.falhas.join("\n  ")); process.exit(1); }
console.log(`teste_tracao: ${r.nOK} verificacoes OK`);
