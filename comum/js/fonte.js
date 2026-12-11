// fonte.js - ferramenta "Texto dos gráficos" (A− / A+) das paginas dos modulos.
// Monta o controle em #fonteGraf. O fator vale para todos os graficos (tela e PNG gravados),
// fica guardado no navegador e e o mesmo em todos os modulos (comum/js/graficos.js).
// As figuras ja mostradas sao redesenhadas, e os PNG delas, regravados.
import { escalaFonte, definirEscalaFonte, FONTE_MIN, FONTE_MAX } from "./graficos.js";

const PASSO = 0.1;
const pct = (k) => `${Math.round(k * 100)} %`;

function montar(el) {
  el.classList.add("fonte-graf"); el.setAttribute("role", "group"); el.setAttribute("aria-label", "Tamanho do texto dos gráficos");
  el.title = "Tamanho do texto de todos os gráficos, na tela e nos PNG gravados. Os gráficos já mostrados são redesenhados.";
  const rot = document.createElement("span"); rot.className = "fg-rot"; rot.textContent = "Texto dos gráficos";
  const bt = (txt, rotulo, cls = "sec") => { const b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = txt; b.setAttribute("aria-label", rotulo); return b; };
  const menos = bt("A−", "Diminuir o texto dos gráficos"), mais = bt("A+", "Aumentar o texto dos gráficos");
  const valor = document.createElement("output"); valor.setAttribute("aria-live", "polite");
  const padrao = bt("Padrão", "Voltar o texto dos gráficos ao tamanho padrão (100 %)", "sec fg-padrao");
  const pintar = (k) => {
    valor.textContent = pct(k);
    menos.disabled = k <= FONTE_MIN + 1e-9; mais.disabled = k >= FONTE_MAX - 1e-9; padrao.hidden = Math.abs(k - 1) < 1e-9;
  };
  const mudar = (k) => pintar(definirEscalaFonte(k));
  menos.addEventListener("click", () => mudar(escalaFonte() - PASSO));
  mais.addEventListener("click", () => mudar(escalaFonte() + PASSO));
  padrao.addEventListener("click", () => { mudar(1); mais.focus(); });   // o botao some em 100 %: o foco vai para A+
  el.replaceChildren(rot, menos, valor, mais, padrao);
  el.hidden = false;
  pintar(escalaFonte());
}

const el = document.getElementById("fonteGraf");
if (el) montar(el);
