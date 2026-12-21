# Exemplos reais do módulo de vida da ferramenta

Três planilhas de ensaios de vida de L. M. Q. Barbosa, publicadas com autorização como exemplos do LabForce NUPEF. Cada arquivo tem **só a aba de vida** da planilha original, com os **valores** que o Excel guardou na última gravação (sem fórmulas e sem gráficos). As outras abas (forças, temperatura, rugosidade, potência, cavaco, dureza) não foram publicadas.

Os erros da planilha original **não foram corrigidos**: eles mostram os avisos do importador. A aba `LEIA-ME` de cada arquivo lista os erros conhecidos.

| Arquivo | Processo e fatores | Critério do trabalho | Fonte |
|---|---|---|---|
| `vida_dissertacao_torneamento.xlsx` | torneamento; meio seco e refrigerado; vc 160 e 240 m/min; f 0,10 e 0,15 mm/volta; ap 0,15 mm | VB = 0,3 mm | Barbosa *et al.* (2023) |
| `vida_tese_fresamento.xlsx` | fresamento de Inconel 718, D = 32 mm; meios SR, MQL, Jorro, AC, CAN; vc 30 e 60 m/min; fz 0,1 e 0,2 mm/dente; ap 0,25 mm; ae 10 mm | VB = 0,6 mm | Barbosa (2025); Barbosa *et al.* (2025) |
| `vida_posdoc_fresamento.xlsx` | fresamento, D = 63 mm; mesmos meios; vc 80 e 120 m/min; fz 0,1 e 0,2 mm/dente; ap 1 mm; ae 20 mm | VB = 0,5 mm | dados de pós-doutorado; publicação a informar |

## Uso

No módulo: **Vida da ferramenta > Exemplo real** (ou **Importar planilha**). O módulo ajusta o critério do trabalho no cartão 1. Escolha **Estendida** (vc e f ou fz) e ajuste um grupo (meio) de cada vez: nestes planejamentos a Taylor simples mistura o efeito do avanço com o da velocidade.

Use os dados com a citação das fontes.

## Referências

BARBOSA, L. M. Q. *et al*. Comparison of the performance of the internally cooled tool in closed circuit against standard PCBN tools in turning AISI D6 hardened. **Journal of Manufacturing Processes**, v. 107, p. 1-15, 2023. DOI: 10.1016/j.jmapro.2023.10.038.

BARBOSA, L. M. Q. **Fresamento de Inconel® 718 com diferentes estratégias de lubri-refrigeração**. 2025. Tese (Doutorado em Engenharia Mecânica) – Universidade Federal de Uberlândia, Uberlândia, 2025.

BARBOSA, L. M. Q. *et al*. Tool life and wear mechanisms in the milling of inconel 718 under different cooling strategies. **The International Journal of Advanced Manufacturing Technology**, 2025. DOI: 10.1007/s00170-025-16809-9.
