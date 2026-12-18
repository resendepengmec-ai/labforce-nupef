// verificacao.js - verificacao do modulo para o manual (geometria + registro do ensaio)
import { autoteste as geometria } from "./autoteste.js";
import { autotesteEnsaio } from "./autoteste_ensaio.js";

export async function autoteste() {
  const a = await geometria(), b = await autotesteEnsaio();
  return { nOK: a.nOK + b.nOK, falhas: [...a.falhas, ...b.falhas] };
}
