# Módulo SAQUES — regras

Versão web do SAQUES. O aplicativo Windows (.exe) fica no repositório separado
`resendepengmec-ai/SAQUES`. As duas versões são um só produto.

## Toda atualização contempla o .exe e a versão web
1. Mudança de cálculo, formato de arquivo, calibração ou protocolo entra nos dois lados:
   `js/nucleo.js`/`js/analise.js` aqui e `saques/*.py` no repositório SAQUES. Depois regenere
   `testes/referencias.json` (`SAQUES_REPO=/caminho/SAQUES python3 saques/testes/gerar_referencias.py`)
   e rode `npm test` na raiz.
2. `VERSAO` em `js/analise.js` é igual a `__version__` em `SAQUES/saques/__init__.py`.
   Os botões de download montam `releases/download/v<VERSAO>/SAQUES-Setup-win64.exe` e
   `SAQUES-portatil-win64.zip`: a tag `v<VERSAO>` tem de estar publicada no SAQUES.
3. Ordem: push e tag no SAQUES → Release gerada pelo Actions conferida → push deste módulo.
4. Mudança de interface que exista nas duas versões (rótulos, unidades, arquivos de saída)
   também vai para as duas.
