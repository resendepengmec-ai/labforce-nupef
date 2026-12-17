# LabForce NUPEF

Análise de ensaios de fabricação no navegador (usinagem, grandezas elétricas, planejamento de experimentos, tração e energia de soldagem), do NUPEF, Núcleo de Pesquisa em Fabricação do IFG Câmpus Goiânia. Os arquivos de ensaio são lidos e processados localmente: não há servidor nem envio de dados.

**Acesse o site:** <https://resendepengmec-ai.github.io/labforce-nupef/>

Acesso direto aos módulos: [forças de usinagem](https://resendepengmec-ai.github.io/labforce-nupef/forcas/) · [grandezas elétricas](https://resendepengmec-ai.github.io/labforce-nupef/eletrica/) · [planejamento de experimentos](https://resendepengmec-ai.github.io/labforce-nupef/estatistica/) · [ensaio de tração](https://resendepengmec-ai.github.io/labforce-nupef/tracao/) · [SAQUES, energia de soldagem](https://resendepengmec-ai.github.io/labforce-nupef/saques/)

| Página | Pasta | Conteúdo |
|---|---|---|
| Início | `/` | Escolha entre as análises e vídeo de apresentação (2 min, narrado; fonte em [`ferramentas/video/`](ferramentas/video/README.md)) |
| Análise de forças de usinagem | [`forcas/`](forcas/README.md) | Sinais do dinamômetro (Fx, Fy, Fz): calibração, faixas, estatística, espectro, força de corte teórica (opcional). Manual: `forcas/manual.html` |
| Análise de grandezas elétricas | [`eletrica/`](eletrica/README.md) | Potências, FFT, IEEE 519-2022 e IEEE 1459-2010 (aquisição ESP32 3F+N; método da rotina Scilab v5.3.3). Manual: `eletrica/manual.html` |
| Planejamento de experimentos | `estatistica/` | ANOVA (Tukey, premissas), MANOVA, fatorial 2^k (Lenth, curvatura), composto central (RSM) e otimização (desejabilidade, NSGA-II, TOPSIS). Sem IA; validado contra SciPy/statsmodels. Manual: `estatistica/manual.html` |
| Ensaio de tração | [`tracao/`](tracao/README.md) | Arquivo da máquina de ensaio (Tesc/Emic e outros): faixa útil, curva tensão-deformação, E, Rp, ReH/ReL, Rm, alongamentos, Z, Hollomon (metais) e módulo pela corda (polímeros e compósitos). Manual: `tracao/manual.html` |
| SAQUES: energia de soldagem | [`saques/`](saques/README.md) | Sistema de Aquisição de Energia de Soldagem: U, I, arame e gás de até duas fontes; médias, eficazes, energia, cordões e histogramas da transferência metálica (método do SAP V4). Exemplos carregados, arquivos `.aqi`/`.aqm` e aquisição pela USB com autorização do usuário. Manual: `saques/manual.html` |
| Partes comuns | `comum/` | FFT, gráficos (com ajuste do tamanho do texto: "Texto dos gráficos"), seleção de faixas com barras arrastáveis, gravação em pasta/zip, estilos dos módulos e dos manuais |

No topo de cada módulo há duas opções: **Já tenho o sistema de aquisição e o hardware** (segue para a etapa 1) ou **Quero saber mais sobre como montar meu hardware** (abre <https://trl7.com.br/> em nova aba).

## Executar localmente

Os módulos JS precisam de servidor HTTP (não abrem por `file://`):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\serve.ps1 -Root . -Port 4173
```

ou `python -m http.server 4173`, e acesse `http://127.0.0.1:4173/`.

## Testes

```
npm test     # Node >= 18, sem dependências
```

As respostas de referência do módulo de estatística (`estatistica/testes/referencias.json` e `.js`) vêm do SciPy e do statsmodels. Para regenerá-las: `pip install numpy scipy statsmodels` e `python estatistica/testes/gerar_referencias.py`.

Os ensaios reais (`eletrica/testes/dados/E*.txt`) ficam fora do repositório, que é público. Sem eles, a comparação com o Scilab roda só nos ensaios sintéticos.

## Publicação

GitHub Pages: Settings → Pages → *Deploy from a branch* → `main` / `(root)`. Não há build.
