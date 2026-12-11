# Ensaio de tração (LabForce NUPEF)

Análise do arquivo da máquina de ensaio de tração no navegador: o operador marca a faixa útil e informa o corpo de prova; o módulo gera a curva tensão-deformação e as propriedades. Mesmo padrão dos outros módulos: etapas, Web Worker, gravação direta na pasta (Chrome/Edge) ou em `.zip`. Nenhum dado é enviado para servidor.

- **Manual técnico:** [`manual.html`](manual.html), redação ASD-STE100 em português, com a verificação no navegador.
- **Material à escolha do operador:**
  - metais (ABNT NBR ISO 6892-1): E, Rp (offset configurável, padrão 0,2 %), ReH/ReL, Rm, Ag, Agt, A, At, Z, tenacidade, n e K de Hollomon;
  - polímeros (ISO 527-1/-2): Et pela corda 0,05–0,25 %, σy/εy, σm/εm, σb/εb;
  - compósitos (ISO 527-4/-5, ASTM D3039): E pela corda 0,1–0,3 %, σm, εm, deformação na falha.
- **Entrada:** TXT/CSV; separador, decimal e codificação (UTF-8 ou Windows-1252) detectados. Colunas e unidades pelo cabeçalho (`Força(N)`, `Carga [kN]`…) ou escolhidas na etapa 2. Sem cabeçalho: tempo, alongamento, força (Tesc). Força em N, kN, daN, kgf ou lbf; alongamento em mm, m, µm, in, ou deformação em % ou mm/mm.
- **Faixa útil:** duas barras, sugeridas do início do registro ao último ponto antes da ruptura (maior queda de força após Fm). O operador arrasta as barras, usa as setas do teclado ou digita os tempos; todas as contas usam exatamente os pontos entre as barras (o último ponto é a ruptura). Uma nota avisa se a barra final ficou antes de Fm ou depois da ruptura detectada.
- **Travessa sem extensômetro:** compensação da folga inicial (origem na reta elástica), E aparente identificado e correção opcional da rigidez da máquina com um E de referência.
- **Avisos:** escorregamento na garra antes do trecho elástico, Rp não atingido, trecho linear pouco definido.
- **Saídas:** `resultados.csv`, `estatistica.csv` (2 CPs ou mais), `<arquivo>_curva.csv`, PNGs `_curva`, `_faixa` e `comparacao`, `relatorio.txt`.
- **Exemplo:** `samples/aco_sintetico.txt` (formato Tesc; d0 = 6 mm, base 30 mm; Rp0,2 = 420 MPa, Rm = 560 MPa, com pré-carga, folga e rigidez da máquina).

## Testes

`npm test` na raiz roda `testes/teste_tracao.js` (o mesmo autoteste do manual), com 54 verificações.
