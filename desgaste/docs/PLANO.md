# Módulo de desgaste de flanco: plano de ação

Medição do **desgaste de flanco VB** e da **geometria da ferramenta** (distância, ângulo e raio) a partir de uma imagem com referência dimensional conhecida. Roda no navegador, como os outros módulos do LabForce: a imagem não sai do computador.

Situação: **prévia da interface** em `desgaste/index.html`, com o núcleo de geometria testado (`desgaste/js/geometria.js`, 41 verificações) e um exemplo sintético de valores conhecidos. Fase 1 em andamento (seção 6).

## 1. Escopo

| Entra | Fica fora | Motivo |
|---|---|---|
| Desgaste de flanco VB: VB<sub>B</sub>, VB<sub>Bmax</sub> e os máximos das zonas C e N | Cratera (KT, KB, KM), deformação plástica, trincas, lascamento como medida | A cratera exige profundidade (perfilômetro, microscópio de foco variável, corte da aresta). Uma imagem 2D do flanco não mede profundidade. |
| Geometria por imagem: distância, ângulo, raio (raio de ponta r<sub>ε</sub>, ângulos vistos no plano da foto) | Ângulos de saída e de folga reais (γ, α) | Esses ângulos estão em planos de referência da ferramenta (NBR ISO 3002-1); uma foto só dá a projeção no plano da imagem. |
| Ferramenta monocortante (torneamento) e multicortante (fresamento, furação), com registro por aresta ou dente | Classificação automática do mecanismo de desgaste | Exige MEV/EDS (Barbosa et al., 2025); fica como anotação livre do usuário. |

## 2. Referências e o que veio de cada uma

| Referência | Uso no módulo | Situação |
|---|---|---|
| ABNT NBR ISO 3002-1:2013 | Vocabulário da tela e do manual: aresta principal de corte S, aresta secundária S′, ponta de corte, superfície principal de folga A<sub>α</sub>, raio da ponta r<sub>ε</sub> (3.5.1), raio de arredondamento da aresta r<sub>n</sub> (3.5.4); figuras de torneamento (2a), fresas (3, 4) e broca helicoidal (5). | Lida (sumário, cap. 3). |
| ISO 3685:1993 | Monocortante: geometria e condições padrão (tabela 1, tabela 2), critério de fim de vida (8.1). | **A cópia anexada é a prévia da iTeh e termina no início da 8.2.** Critérios (8.2), medição do desgaste (8.3) e Anexo C (zonas C, B, N e valores de VB) **não estão no arquivo**: os valores da tela (VB<sub>B</sub> 0,3 mm, VB<sub>Bmax</sub> 0,6 mm) e a definição das zonas estão marcados [A CONFIRMAR] até a leitura da norma completa. |
| ISO 8688-1 e ISO 8688-2:1989 | Multicortante (fresamento frontal e de topo). | **Não consultadas.** Valor citado indiretamente: a tese de Barbosa (2025) adota VB<sub>Bmax</sub> = 0,6 mm, "0,1 mm superior ao recomendado pela Norma ISO 8688-2". Padrão da tela (0,5 mm) [A CONFIRMAR]. |
| Barbosa et al. (2023), JMP | Prática de medição em torneamento: estereomicroscópio, VB<sub>max</sub> = 0,3 mm, no mínimo 3 paradas, vida por interpolação linear entre as duas últimas medidas. | Lido. |
| Barbosa et al. (2025), IJAMT, e a tese de Barbosa (2025) | Prática em fresamento: microscópio ferramenteiro Olympus SZ61, **suporte impresso para repetir a posição da ferramenta**, VB<sub>Bmax</sub> = 0,6 mm, ≥ 3 paradas, interpolação linear (eq. 1) e volume removido (eq. 2). | Lidos. |
| Sandvik Coromant, Tool Wear Analyzer e "Desgaste nas arestas de corte" | Padrões de interface e catálogo de tipos de desgaste. | **Não acessados**: o domínio não resolve nesta sessão de nuvem. Nada do plano foi tirado dessas páginas. Para usá-las, envie o texto ou libere o domínio. |

## 3. Princípio de medição e decisões de engenharia

### 3.1 Escala
1. **Dois pontos de distância conhecida** (padrão): o usuário clica nas pontas de 1 mm da barra de escala do microscópio ou de 10 mm do papel milimetrado e digita o valor. Escala = L / d<sub>px</sub>.
2. **Escala direta** (feito na fase 1): µm/px informado pelo software do microscópio, com a incerteza declarada.
3. **Retificação de perspectiva** (fase 4): 4 cantos de um quadrado do papel milimetrado e homografia, para foto que não está perpendicular.

### 3.2 O erro que mais pesa: plano da referência
A escala só vale **no plano da referência**. Numa foto de broca sobre papel milimetrado, o flanco fica alguns milímetros acima do papel: o flanco sai ampliado em relação ao papel, e o VB sai **maior** que o real. O erro relativo é aproximadamente a altura do flanco sobre o papel dividida pela distância da câmera.

Exemplo [HIPÓTESE]: flanco 5 mm acima do papel, câmera a 150 mm → cerca de 3 % de erro na escala. Com celular a 80 mm, cerca de 6 %. É erro sistemático: não some com a média.

Decisão (feito na fase 1): o usuário informa onde está a referência. "No plano do flanco" usa a escala como está. "Abaixo do flanco" pede h (altura do flanco sobre a referência) e D (distância da câmera à referência) e corrige a escala pelo fator k = (D − h)/D, do modelo pinhole, com incerteza adotada de 1 mm em h e 10 % em D. Sem h e D válidos não há escala em mm, para a medida não sair errada sem aviso. A escolha, h, D, k e a incerteza vão para o CSV. Limite: o modelo pinhole ignora a distorção da lente; o manual deve preferir a referência no plano do flanco.

### 3.3 Resolução e incerteza
- **Resolução mínima**: o critério de VB tem de cobrir pelo menos **20 px**; abaixo disso, 1 px de erro no clique passa de 5 % do critério. A tela avisa (implementado: `resolucaoSuficiente`). Exemplo: VB = 0,3 mm a 150 px/mm são 45 px (ok); a 20 px/mm são 6 px (insuficiente: é preciso aproximar a câmera ou usar o microscópio).
- **Incerteza de cada medida** (implementado): dois cliques de ±1 px e a incerteza da escala, combinados em raiz da soma dos quadrados (JCGM 100:2008, GUM). Exemplo do teste: 3,000 ± 0,030 mm.
- **Raio**: ajuste de círculo por mínimos quadrados com refinamento geométrico e incerteza do raio pela covariância do ajuste (implementado). Arco curto ou poucos pontos dão incerteza grande, e a tela mostra isso em vez de esconder.

### 3.4 Desgaste de flanco
- O usuário marca a **aresta de corte original** (2 pontos no trecho sem desgaste) e clica pontos na **borda inferior da marca de desgaste**.
- Cada ponto dá VB = distância **perpendicular à aresta** (independe da inclinação da foto).
- Pontos com zona C, B ou N: VB<sub>B</sub> = média da zona B, VB<sub>Bmax</sub> = máximo da zona B, e o máximo de C e de N.
- **Critérios digitados pelo usuário**, com valores sugeridos editáveis (mesma decisão do módulo de vida da ferramenta).
- **Multicortante**: cada medição recebe o número da aresta ou dente; o resumo mostra todas as arestas, a média e a mais desgastada, e o usuário escolhe qual vale para o fim de vida.

### 3.5 Integração com o módulo de vida da ferramenta (Taylor)
O desgaste medido aqui é a entrada do módulo de vida: cada parada (tempo ou volume removido, VB<sub>B</sub>, VB<sub>Bmax</sub>, aresta) vai para o arquivo de ensaio JSON daquele módulo. As duas telas usam o mesmo arquivo de ensaio na pasta do usuário.

## 4. Arquitetura

Mesmo padrão dos outros módulos: HTML + JavaScript sem bundler, núcleo sem DOM testável no Node, CSS comum.

```
desgaste/
  index.html            tela (prévia)
  manual.html           manual técnico ASD-STE100 (fase 3)
  css/desgaste.css
  js/geometria.js       núcleo: escala, distância, ângulo, círculo, VB, critérios, incerteza (sem DOM)
  js/autoteste.js       verificação (Node e navegador)
  js/previa.js          interface: canvas, zoom, lupa, ferramentas, painel, exportação
  js/ensaio.js          (fase 2) registro por ferramenta, aresta e parada; JSON na pasta
  exemplos/exemplo.js   geometria verdadeira do exemplo sintético
  exemplos/gerar_exemplo.cjs, exemplo_flanco.png
  testes/teste_desgaste.js   entra no npm test
  docs/PLANO.md
```

Custo e desempenho: tudo no navegador, sem servidor e sem dependência nova. Uma foto de 24 MP ocupa cerca de 100 MB de memória como bitmap; a tela usa `createImageBitmap` (respeita a orientação EXIF) e desenha só a vista. Imagens acima de 40 MP são medidas numa cópia reduzida (feito na fase 1): a escala calibrada na cópia já inclui a redução, a escala em µm/px informada é convertida, e os pontos do CSV voltam às coordenadas da imagem original. O CSV registra o SHA-256 do arquivo, que liga cada medida à imagem exata.

Segurança: a imagem e as medidas ficam no computador; o nome do arquivo vai para o CSV como texto; nenhum `innerHTML` com dado do usuário; CSP igual à dos outros módulos.

## 5. Fluxo do usuário

1. **Ferramenta e critério**: monocortante ou multicortante; número da aresta ou dente; critérios VB<sub>B</sub> e VB<sub>Bmax</sub>.
2. **Imagem**: abrir ou arrastar a foto.
3. **Escala**: 2 cliques na referência e o valor em mm; a tela mostra µm/px, a incerteza e se a resolução basta.
4. **Aresta de corte**: 2 cliques no trecho sem desgaste.
5. **VB**: cliques na borda da marca, escolhendo a zona; resultados por zona e situação frente aos critérios ao vivo.
6. **Geometria** (opcional): linear, ângulo, raio.
7. **Registro** (fase 2): grava a parada no ensaio (tempo ou volume, aresta) e a imagem medida.

Interação (WCAG 2.2): tudo por **clique simples**, sem arrasto obrigatório; ponto selecionado ajustável pelas **setas** (Shift: 10 px); lupa de 4× no canto para o clique fino; zoom pela roda, pelos botões ou por + e −; Ctrl+Z desfaz; instruções numa linha com `aria-live`.

## 6. Plano de ação

| Fase | Entrega | Critério de aceite |
|---|---|---|
| 0 (esta) | Plano, núcleo de geometria com testes, prévia funcional, exemplo sintético | `npm test` passa; a prévia mede o exemplo e reproduz os valores verdadeiros (VB<sub>C</sub> 0,350; VB<sub>Bmax</sub> 0,300; VB<sub>N</sub> 0,500; r<sub>ε</sub> 0,800 mm) |
| 1 | **Feito:** plano da referência com correção pinhole; escala direta (µm/px); redução de imagens acima de 40 MP; SHA-256 da imagem; 12 verificações novas. **Pendente (depende de material):** zonas e critérios na ISO 3685 completa e na ISO 8688-1/-2; validação com foto real medida também no microscópio | Textos e valores sem [A CONFIRMAR]; teste com uma foto real medida também no microscópio |
| 2 | Registro do ensaio: ferramenta, aresta ou dente, paradas com tempo ou volume; JSON na pasta do usuário (mesmo mecanismo do módulo de vida: gravação a cada parada, cópia .bak, aviso no Firefox); exportação CSV e PNG medido | Retomar um ensaio após fechar o navegador; arquivo lido pelo módulo de vida |
| 3 | Manual técnico (montagem da foto, referência no plano, procedimento, limites); entrada na página inicial e no vídeo | Manual revisado pelo NUPEF |
| 4 | Retificação de perspectiva pelo papel milimetrado; ajuda opcional para achar a borda (gradiente) sem substituir o clique | Erro da retificação abaixo de 1 % num quadriculado de teste fotografado inclinado |

## 7. Validação

1. **Sintética** (feita): imagem com perfil de desgaste conhecido; os testes comparam a média, o máximo e o raio com os valores verdadeiros.
2. **Contra o microscópio**: as mesmas arestas medidas no Olympus SZ61 (software do microscópio) e no módulo, com fotos do microscópio e de celular sobre papel milimetrado. Meta [HIPÓTESE]: diferença abaixo de 0,02 mm com a imagem do microscópio.
3. **Repetibilidade**: 3 pessoas × 3 repetições na mesma imagem (R&R), para dar a incerteza de clique real em vez de 1 px.

## 8. Riscos e itens a confirmar

- **[A CONFIRMAR]** Definição das zonas C, B e N e valores de critério da ISO 3685 (8.2, 8.3, Anexo C): fora da cópia anexada.
- **[A CONFIRMAR]** Critérios da ISO 8688-1/-2 para fresamento; não há norma ISO de vida para furação no material recebido: o critério da broca fica a cargo do usuário e vai para o relatório.
- **Plano da referência** (3.2): maior fonte de erro em foto de celular; precisa estar no manual e na tela.
- **Borda da marca de desgaste**: depende de iluminação; com luz ruim a borda some. O manual deve indicar luz difusa e a mesma posição em todas as paradas (suporte impresso, como em Barbosa et al., 2025).
- **Raio de ponta pela foto do flanco**: o raio de ponta verdadeiro é medido no plano de referência P<sub>r</sub> (NBR ISO 3002-1, 3.5.1), isto é, olhando de cima. Na foto do flanco o arco aparece em projeção; para r<sub>ε</sub>, fotografe a pastilha pela superfície de saída.

## Referências

ASSOCIAÇÃO BRASILEIRA DE NORMAS TÉCNICAS. **ABNT NBR ISO 3002-1**: Grandezas básicas em usinagem e retificação. Parte 1: Geometria da parte cortante das ferramentas de corte: termos gerais, sistemas de referência, ângulos da ferramenta e de trabalho e quebra-cavacos. Rio de Janeiro: ABNT, 2013.

BARBOSA, L. M. Q. **Fresamento de Inconel® 718 com diferentes estratégias de lubri-refrigeração**. 2025. Tese (Doutorado em Engenharia Mecânica) – Universidade Federal de Uberlândia, Uberlândia, 2025.

BARBOSA, L. M. Q. *et al*. Comparison of the performance of the internally cooled tool in closed circuit against standard PCBN tools in turning AISI D6 hardened. **Journal of Manufacturing Processes**, v. 107, p. 1-15, 2023. DOI: 10.1016/j.jmapro.2023.10.038.

BARBOSA, L. M. Q. *et al*. Tool life and wear mechanisms in the milling of inconel 718 under different cooling strategies. **The International Journal of Advanced Manufacturing Technology**, 2025. DOI: 10.1007/s00170-025-16809-9.

INTERNATIONAL ORGANIZATION FOR STANDARDIZATION. **ISO 3685**: Tool-life testing with single-point turning tools. 2. ed. Genève: ISO, 1993. (Consultadas as seções 1 a 8.1; o restante não estava na cópia recebida.)

INTERNATIONAL ORGANIZATION FOR STANDARDIZATION. **ISO 8688-1**: Tool life testing in milling. Part 1: Face milling. Genève: ISO, 1989. (Citada por Barbosa et al., 2025; não consultada.)

JOINT COMMITTEE FOR GUIDES IN METROLOGY. **JCGM 100:2008**: Evaluation of measurement data: Guide to the expression of uncertainty in measurement. Sèvres: BIPM, 2008.

KÅSA, I. A circle fitting procedure and its error analysis. **IEEE Transactions on Instrumentation and Measurement**, v. IM-25, n. 1, p. 8-14, 1976. [DOI A CONFIRMAR]
