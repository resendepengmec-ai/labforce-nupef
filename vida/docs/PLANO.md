# Módulo de vida da ferramenta: plano de ação

Situação: **prévia funcional** em `vida/index.html`, com o núcleo de cálculo testado (`vida/js/taylor.js` e `vida/js/estudo.js`, 59 verificações, mais 18 do importador de planilhas, 4 delas com os exemplos reais; regressão conferida com NumPy 2 e SciPy 1.18). Fases 0, 1 e 2 entregues, mais a importação de planilhas (seção 5); manual em `vida/manual.html`.

## 1. Escopo

O módulo junta ensaios de desgaste e calcula a vida da ferramenta pela equação de Taylor.

- **Entrada:** ensaios do módulo de desgaste (`.desgaste.json`, uma ferramenta por arquivo, com as paradas) ou vidas medidas digitadas na tabela.
- **Critério de fim de vida:** um valor numérico definido pelo usuário, aplicado a todos os ensaios: VB médio (VB<sub>B</sub> ou uniforme) ou VB máximo (VB<sub>Bmax</sub> ou localizado).
- **Vida de cada ensaio:** interpolação linear entre paradas (Barbosa et al., 2025, eq. 1) ou ajuste da curva de desgaste (polinômio de grau 2 ou 3, potência).
- **Taylor:** simples (vc · T<sup>n</sup> = C) ou estendida (T = K · vc<sup>a</sup> · f<sup>b</sup> · ap<sup>c</sup> · ae<sup>d</sup>), à escolha do usuário; o processo (torneamento, fresamento, furação) define as variáveis disponíveis.
- **Previsão:** vida em condições novas, com intervalos de 95 %; velocidade de corte para uma vida desejada. Extrapolação permitida, com aviso.

Decisões do NUPEF (conversa de definição do módulo): critério numérico definido pelo usuário; vida pelo ajuste da curva de desgaste; Taylor simples e estendida à escolha; processo escolhido pelo usuário; extrapolação permitida com aviso; estudo gravado em JSON na pasta do usuário (Chrome e Edge direto; Firefox por botões, com alerta; aviso para indicar a pasta da última gravação ao trocar de computador).

## 2. Método

### 2.1 Vida de um ensaio
- **Interpolação:** entre a parada abaixo e a parada igual ou acima do critério. Critério não atingido: reta pelas 2 últimas paradas, até 3 vezes a última parada, marcada como extrapolada.
- **Ajuste:** mínimos quadrados sobre os pontos da curva, com a origem (VB = 0 na base 0). A vida é a primeira raiz de VB(L) = critério (varredura e bisseção) até 3 vezes a última parada.
- O módulo mostra as curvas, o critério e a vida de cada ensaio (losango: vida medida; quadrado: extrapolada).

### 2.2 Equação de Taylor
Regressão linear de ln T nas variáveis em log: ln T = ln K + a ln vc (+ b ln f + c ln ap + d ln ae). T é a grandeza medida, com a dispersão; por isso T é a variável dependente. Na forma simples, n = −1/a e C = exp(−ln K / a).

- Coeficientes, erros-padrão e IC 95 % pela t de Student com n − p graus de liberdade; IC de n pela transformação dos limites do expoente; IC de C pelo método delta.
- Previsão: média e intervalo de previsão de um novo ensaio (h = x₀ᵀ(XᵀX)⁻¹x₀).
- Recusa: menos ensaios que parâmetros; variável sem variação; variáveis que variam juntas (matriz singular). Aviso: expoente de vc não negativo; ensaios com vida extrapolada; bases de vida diferentes (recusa).

### 2.3 Base de vida
O ajuste usa a base dos ensaios: tempo de corte [min], comprimento usinado [mm] ou volume removido [cm³]. Com comprimento ou volume, a "vida" é L ou V, e C muda de unidade. Ensaios de bases diferentes não entram no mesmo ajuste.

## 3. Arquitetura

```
vida/
  index.html          tela (prévia)
  css/vida.css
  js/taylor.js        núcleo: mínimos quadrados, curva de desgaste, vida, Taylor, previsão (sem DOM)
  js/estudo.js        ensaios do desgaste, vida medida, montagem dos pontos, exemplo (sem DOM)
  js/autoteste.js     verificação (Node e navegador), referências NumPy/SciPy
  js/importar.js      reconhece tabelas de vida em planilhas (formato largo) e cria os ensaios
  js/app.js           interface: estudo (pasta, abrir, baixar), tabela de ensaios, gráficos, previsão, CSV e PNG
  testes/teste_vida.js   entra no npm test
  exemplos/           3 planilhas reais (só a aba de vida, valores) de L. M. Q. Barbosa, com LEIA-ME e README
  manual.html         manual técnico (ASD-STE100) com a verificação no navegador
  docs/PLANO.md
```

Reaproveita: `estatistica/js/algebra.js` (inversa) e `estatistica/js/distribuicoes.js` (quantil t), já validados contra o SciPy; `desgaste/js/ensaio.js` (leitura e validação do arquivo de ensaio, curva com a origem); `comum/js/graficos.js`. Custo: regressão de poucos pontos, tudo no navegador, sem dependência nova.

## 4. Riscos e itens a confirmar

- **Direção da regressão:** a literatura também ajusta ln vc em ln T. Com R² menor que 1 os dois dão n diferentes. O módulo usa ln T (T medido); o manual diz isso (seção 11.1).
- **Vidas extrapoladas** entram no ajuste e dependem da forma suposta da curva depois da última parada. O módulo avisa; o usuário pode retirar o ensaio (coluna Usar).
- **Taylor estendida** exige ensaios planejados (fatorial ou composto central): com variáveis que mudam juntas, os expoentes não se separam.
- **Poucos ensaios:** com 3 ensaios e 2 parâmetros resta 1 grau de liberdade e os intervalos ficam muito largos.
- Condições de corte: o ensaio de desgaste tem campos numéricos (vc, f, fz, ap, ae) desde a fase 1; ensaios antigos só têm o texto livre, que pode ser lido errado. O usuário confere na tabela.
- **Importação de planilhas:** lê o valor guardado das fórmulas (o que o Excel mostrou na última gravação), não recalcula. O critério de fim de vida da planilha (às vezes fixo dentro da fórmula) não é lido: o usuário define no cartão 1. Linhas com VB acima de 5 mm, pares fora de ordem, VB que diminui e anotações de avaria geram aviso.
- **Gravação automática na pasta** (Chrome/Edge) depende da permissão da pasta; depois de recarregar a página o navegador pode pedir a permissão de novo, e a gravação só volta depois de um clique em “Gravar na pasta…” ou “Retomar”. Até lá o estudo fica na cópia do navegador e a mensagem avisa.
- O estudo copia as curvas dos ensaios de desgaste: uma parada nova registrada depois no desgaste só entra quando o arquivo do ensaio é adicionado de novo (o módulo atualiza a curva e mantém as condições editadas).

## 5. Plano de ação

| Fase | Entrega | Critério de aceite |
|---|---|---|
| 0 | **Feito:** núcleo (vida por interpolação ou ajuste, Taylor simples e estendida, IC, previsão), leitura dos ensaios do desgaste, vida medida, exemplo, gráficos, CSV e PNG; 51 verificações | `npm test` passa; regressão igual à do NumPy/SciPy; exemplo recupera n = 0,25 e C = 400 |
| 1 | **Feito:** estudo gravado em JSON (`labforce-vida` v1, `nome.vida.json` + `.bak.json` + CSV) na pasta do usuário, com gravação automática e cópia no navegador (`comum/js/armazem.js`, o mesmo do desgaste); Firefox: baixar e abrir, com aviso ao sair; aviso de arquivo mais antigo que a cópia e de pasta sem cópia (outro computador); condições de corte numéricas no ensaio de desgaste | Retomar um estudo em outro computador com o aviso de pasta |
| 1b | **Feito:** importação de planilhas .xlsx/.csv no formato largo (uma linha por ensaio, pares base/VB por parada; `comum/js/xlsx.js` sem dependências e `vida/js/importar.js`), tempo de corte calculado do comprimento (t = L/vf ou L/(f·n)), grupos (meio lubrirrefrigerante) com ajuste por grupo, avisos de dados suspeitos; no desgaste, parada com VB digitado | Vidas iguais às das planilhas da dissertação e tese de referência onde as fórmulas delas estão certas |
| 2 | **Feito (aguarda revisão):** manual técnico `vida/manual.html` (ASD-STE100) com teste de verificação no navegador; entrada na página inicial; exemplos reais (dissertação, tese, pós-doc) no botão Exemplo real. Vídeo: pendente (nova gravação da apresentação) | Manual revisado pelo NUPEF |
| 3 | Resíduos estudentizados e pontos influentes; comparação dos critérios (VB médio × máximo); conversão de comprimento e volume em tempo (vf, Q) | Validação com um conjunto de ensaios reais do NUPEF |

## Referências

BARBOSA, L. M. Q. *et al*. Tool life and wear mechanisms in the milling of inconel 718 under different cooling strategies. **The International Journal of Advanced Manufacturing Technology**, 2025. DOI: 10.1007/s00170-025-16809-9.

INTERNATIONAL ORGANIZATION FOR STANDARDIZATION. **ISO 3685**: Tool-life testing with single-point turning tools. 2. ed. Genève: ISO, 1993.

INTERNATIONAL ORGANIZATION FOR STANDARDIZATION. **ISO 8688-2**: Tool life testing in milling. Part 2: End milling. Genève: ISO, 1989.

MONTGOMERY, D. C.; PECK, E. A.; VINING, G. G. **Introduction to linear regression analysis**. 5. ed. Hoboken: Wiley, 2012.

TAYLOR, F. W. On the art of cutting metals. **Transactions of the American Society of Mechanical Engineers**, v. 28, p. 31-350, 1907.
