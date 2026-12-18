// teste_desgaste.js - roda os autotestes do modulo de desgaste no Node
import { autoteste } from "../js/autoteste.js";
import { autotesteEnsaio } from "../js/autoteste_ensaio.js";
const r = await autoteste(), r2 = await autotesteEnsaio();
const falhas = [...r.falhas, ...r2.falhas];
if (falhas.length) { console.log("FALHAS:\n  " + falhas.join("\n  ")); process.exit(1); }
console.log(`teste_desgaste: ${r.nOK + r2.nOK} verificacoes OK (geometria ${r.nOK}, ensaio ${r2.nOK})`);
