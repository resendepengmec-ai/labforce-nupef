# SAQUES: Sistema de Aquisição de Energia de Soldagem (LabForce NUPEF)

Análise de tensão, corrente, velocidade do arame e vazão de gás de até duas fontes de soldagem, no navegador. Lê o hardware e os arquivos do SAP V4 (IMC Soldagem), antecessor do SAQUES. Mesmo padrão dos outros módulos: etapas, Web Worker, seleção da faixa útil e figuras que viram PNG. Nenhum dado é enviado para servidor.

- **Manual técnico:** [`manual.html`](manual.html), redação ASD-STE100 em português, com a verificação no navegador.
- **Origem dos dados:**
  - **exemplos** carregados com o módulo (`exemplos/`): 11 ensaios do SAP V4 (curto-circuito, pulsado, duplo arame, plasma-MIG, MIG em corrente alternada e um `.aqm`);
  - **arquivo** `.aqi` (sinais, 5000 Hz), `.aqm` (médias) ou `.saqraw` (fluxo bruto da USB);
  - **aquisição pela USB**: o hardware é uma entrada de áudio USB (`IMC ENG. SAPV4.`); o navegador só a libera com a **autorização do usuário** (permissão de microfone). Sem eco, ruído ou ganho automático e sem reamostragem; painel ao vivo com taxa, alinhamento, integridade dos quadros e bateria. Chrome ou Edge, em `https` ou `localhost`.
- **Calibração:** `SAPV4.CNF` da maleta (carregado pelo usuário e lembrado no navegador); padrão: `calibracao/SAPV4.CNF` da maleta do NUPEF.
- **Resultados por fonte:** Um, Ue, Im, Ie, P (média de u·i), energia do arco, energia por comprimento (sem rendimento térmico, com a velocidade de soldagem), tempo sob arco, arame consumido (m e g), taxa de consumo, cordões, histogramas da transferência (T, Ta, Tc, Ip, Up, Ds, Dd) com os limiares e a retenção de 1 ms do SAP V4, volume e diâmetro médio da gota (só em curto-circuito).
- **Modo de transferência (caracterização automática):** regra fixa e explicável por janela de 1 s (sem arco, corrente alternada, pulsado, curto-circuito, misto, sem curto-circuito, globular e goticular com o limiar X informado, indeterminado), com o motivo, as medidas e o modo predominante. Porte exato de `saques/transferencia.py` do aplicativo Windows (`js/transferencia.js`). Globular, goticular e misto não têm ensaio real entre os exemplos: só foram testados com sinais sintéticos.
- **Saídas (.zip):** `resultados.csv`, `fonteN_histogramas.csv`, `fonteN_eventos.csv`, `fonteN_medias.csv`, `fonteN_cordoes.csv`, `fonteN_transferencia.csv`, PNGs, `relatorio.txt`, `instantaneos.txt` (opcional) e o `.aqi` da aquisição.

## Código

| Arquivo | Conteúdo |
|---|---|
| `js/nucleo.js` | Calibração, decodificação dos quadros, alinhamento, `.aqi`/`.aqm`, médias, cordões, histogramas (sem DOM) |
| `js/analise.js` | Leitura do ensaio e análise da faixa (Web Worker `comum/js/trabalho.js?m=saques`) |
| `js/aquisicao.js`, `js/captura.js` | Acesso à entrada USB (getUserMedia) e AudioWorklet que copia as amostras sem processar |
| `js/figuras.js`, `js/app.js` | Figuras e interface |
| `js/autoteste.js` | Verificação com sinais sintéticos (manual, seção 5, e `npm test`) |

## Testes

`npm test` na raiz roda `testes/teste_saques.js`: o autoteste e a comparação com a aplicação de mesa SAQUES (Python, repositório [resendepengmec-ai/SAQUES](https://github.com/resendepengmec-ai/SAQUES)) nos ensaios de exemplo. Para regenerar as referências: `SAQUES_REPO=/caminho/SAQUES python saques/testes/gerar_referencias.py`.

A aquisição pela USB foi conferida no Chromium com um dispositivo de áudio simulado (quadros codificados, sem reamostragem: alinhamento 1,00, integridade 100 %). **Ainda falta a conferência com o hardware real.**
