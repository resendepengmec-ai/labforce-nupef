# gerar_planilha_teste.py - gera vida/testes/dados/planilha_teste.xlsx (dados SINTETICOS) com os
# dois leiautes de planilha de vida que o importador reconhece. Rodar: python3 gerar_planilha_teste.py
# Os valores esperados ficam em vida/testes/teste_importar.js.
import os, openpyxl
wb = openpyxl.Workbook()
# Leiaute 1 (torneamento): pares "Comp k | Desgaste k" em mm; ap no nome da aba
ws = wb.active; ws.title = "vida ap0.2"
ws.append(["", "", "", "m/min", "mm"])
ws.append(["Ordem", "Teste", "Replica", "Meio", "Velocidade", "f", "Ferramenta", "Aresta", "diâmetro inicial",
           "Comp 1", "Desgaste", "Comp 2", "Desgaste 2", "Comp 3", "Desgaste 3", "Comp 4", "Desgaste 4", "Obs"])
ws.append([1, 1, 1, "Seco", 150, 0.1, "N1", "A1", 100, 20, 0.12, 40, 0.2, 60, 0.28, 80, 0.36])
ws.append([2, 2, 1, "Seco", 250, 0.1, "N1", "A2", 100, 10, 0.15, 20, 0.25, 30, 0.35, None, None, "lascou um pouco"])
ws.append([3, 3, 1, "Seco", 200, 0.1, "N2", "A1", 100, 11.0, 21.9, 25, 0.2, 50, 0.4])          # 21,9: comprimento na coluna do VB
ws.append([4, 4, 1, "Seco", 200, 15, "N2", "A2", 100, 30, 0.33])                                 # f em centesimos; uma parada so
ws.append([])
ws.append(["comp antes", "vb inicial"])                                                          # bloco auxiliar: nao e tabela
ws.append([60, 0.28])
# Leiaute 2 (fresamento): pares "Ck (mm) | Dk (µm)", vf na tabela
w2 = wb.create_sheet("Vida")
w2.append(["Resumo"])
w2.append([])
w2.append(["Repetição", "Condição", "Meio", "Vc (m/min)", "Av. (mm/dente)", "Ap (mm)", "Ae (mm)", "Rotação (rpm)", "Avanço (mm/min)",
           "C0 (mm)", "D0 (µm)", "C1 (mm)", "D1 (µm)", "C2 (mm)", "D2 (µm)", "C3 (mm)", "D3 (µm)"])
w2.append(["A", 1, "MQL", 80, 0.1, 1, 20, 400, 40, 0, 0, 500, 300, 1000, 450, 1500, 650])
w2.append(["A", 2, "MQL", 120, 0.1, 1, 20, 600, 60, 0, 0, 1000, 640, 250, 180, 500, 400])       # pares fora de ordem
w2.append(["Errado 1", 3, "SR", 80, 0.2, 1, 20, 400, 80, 0, 0, 200, 700])
w2.append(["B", 4, "SR", 120, 0.2, 1, 20, "#VALUE!", 120, 0, 0, 100, 300, 200, 560, 300, 480])  # VB cai 560 -> 480
w2.append([])
w2.append([None, None, None, None, None, None, None, None, None, 358, 573, 788, 600])              # lixo depois da tabela
w2["H7"].data_type = "e"
os.makedirs(os.path.join(os.path.dirname(__file__), "dados"), exist_ok=True)
wb.save(os.path.join(os.path.dirname(__file__), "dados", "planilha_teste.xlsx"))
