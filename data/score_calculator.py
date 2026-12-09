"""
ODIN PLATFORM - POSTO NOTA REAL (PERNAMBUCO)
Algoritmo Auditavel de Calculo do Score Nota Real (0.0 a 10.0).
"""

import json
import os

PFX = "** [ScoreCalculatorEngine] * "

def calculate_posto_score(posto):
    print(f"{PFX}[TRACE] calculando score para o posto: {posto.get('nome_fantasia')} (CNPJ: {posto.get('cnpj')})")

    # Pilar 1: Regularidade ANP (Max 3.0)
    pilar_anp_reg = 0.0
    status_anp = posto.get("status_anp", "").upper()
    if status_anp == "AUTORIZADO":
        pilar_anp_reg = 3.0
    elif status_anp == "INTERDITADO":
        pilar_anp_reg = 0.0

    # Pilar 2: Qualidade & Autuações ANP (Max 3.0)
    pilar_anp_qual = 3.0
    hist_anp = posto.get("historico_anp", {})
    autuacoes = hist_anp.get("autuacoes_24m", 0)
    interditado_qualidade = hist_anp.get("interdicoes_qualidade", False)

    if interditado_qualidade:
        pilar_anp_qual = -7.0
    elif autuacoes > 0:
        pilar_anp_qual -= (autuacoes * 1.0)
        pilar_anp_qual = max(0.0, pilar_anp_qual)

    # Pilar 3: IPEM Metrologia Bombas (Max 2.0)
    pilar_ipem = 2.0
    hist_ipem = posto.get("fiscalizacao_ipem", {})
    bombas_lacradas = hist_ipem.get("bombas_lacradas_erro", 0)
    if bombas_lacradas > 0:
        pilar_ipem -= (bombas_lacradas * 1.5)
        pilar_ipem = max(-4.0, pilar_ipem)

    # Pilar 4: Google Maps & NLP (Max 2.0)
    pilar_gmaps = 2.0
    gmaps = posto.get("google_maps", {})
    rating = gmaps.get("rating", 4.0)
    sentiment = gmaps.get("reviews_sentiment", "POSITIVO")
    
    pilar_gmaps_rating = (rating / 5.0) * 1.0
    pilar_gmaps_nlp = 1.0
    if sentiment == "CRITICO_NEGATIVO":
        pilar_gmaps_nlp = -1.5
    elif sentiment == "ATENCAO_ALERTAS":
        pilar_gmaps_nlp = 0.2
        
    pilar_gmaps = pilar_gmaps_rating + pilar_gmaps_nlp

    score_raw = pilar_anp_reg + pilar_anp_qual + pilar_ipem + pilar_gmaps
    score_final = round(max(0.0, min(10.0, score_raw)), 1)

    classificacao = "CONFIAVEL_EXCELENTE"
    if score_final < 4.0 or status_anp == "INTERDITADO":
        classificacao = "RISCO_INTERDITADO"
    elif score_final < 7.5:
        classificacao = "REGULAR_ATENCAO"

    print(f"{PFX}[TRACE] score calculado: {score_final}/10 - Classificacao: {classificacao}")
    return {
        "score_nota_real": score_final,
        "classificacao": classificacao,
        "detalhamento_pilares": {
            "pilar_anp_cadastro": pilar_anp_reg,
            "pilar_anp_qualidade": pilar_anp_qual,
            "pilar_ipem_metrologia": pilar_ipem,
            "pilar_google_nlp": round(pilar_gmaps, 2)
        }
    }

if __name__ == "__main__":
    with open(os.path.join(os.path.dirname(__file__), "seed_dataset.json"), "r", encoding="utf-8") as f:
        data = json.load(f)

    for item in data:
        res = calculate_posto_score(item)
        print(f"{item['nome_fantasia']}: {res['score_nota_real']} | {res['classificacao']}")
