import re

with open('static/i18n.js', 'r', encoding='utf-8') as f:
    text = f.read()

# Clean up emoji text in translations
text = text.replace('"📏 Medir"', '"Medir"')
text = text.replace('"📏 Mesurer"', '"Mesurer"')
text = text.replace('"📏 Misura"', '"Misura"')
text = text.replace('"📏 Messen"', '"Messen"')
text = text.replace('"📏 Измерить"', '"Измерить"')

text = text.replace('"🎯 Sondear"', '"Sondear"')
text = text.replace('"🎯 Sondar"', '"Sondar"')
text = text.replace('"🎯 Sonder"', '"Sonder"')
text = text.replace('"🎯 Sonda"', '"Sonda"')
text = text.replace('"🎯 Sonde"', '"Sonde"')
text = text.replace('"🎯 Зонд"', '"Зонд"')

text = text.replace('"🔍 Buscar móviles"', '"Buscar móviles"')
text = text.replace('"🔍 Buscar móveis"', '"Buscar móveis"')
text = text.replace('"🔍 Chercher les mobiles"', '"Chercher les mobiles"')
text = text.replace('"🔍 Trova oggetti mobili"', '"Trova oggetti mobili"')
text = text.replace('"🔍 Bewegte Objekte suchen"', '"Bewegte Objekte suchen"')
text = text.replace('"🔍 Найти движущиеся"', '"Найти движущиеся"')

text = text.replace('"🎞 Exportar"', '"Exportar"')
text = text.replace('"🎞 Exporter"', '"Exporter"')
text = text.replace('"🎞 Esporta"', '"Esporta"')
text = text.replace('"🎞 Exportieren"', '"Exportieren"')
text = text.replace('"🎞 Экспорт"', '"Экспорт"')

text = text.replace('"★ Guardar candidato"', '"Guardar candidato"')
text = text.replace('"★ Salvar candidato"', '"Salvar candidato"')
text = text.replace('"★ Enregistrer le candidat"', '"Enregistrer le candidat"')
text = text.replace('"★ Salva candidato"', '"Salva candidato"')
text = text.replace('"★ Kandidat speichern"', '"Kandidat speichern"')
text = text.replace('"★ Сохранить кандидата"', '"Сохранить кандидата"')

# Also add clean English source keys mapping in each language dict
translations_map = {
    'es': {
        '"Measure": "Medir"': ['"📏 Measure": "Medir"'],
        '"Probe": "Sondear"': ['"🎯 Probe": "Sondear"'],
        '"Find Movers": "Buscar móviles"': ['"🔍 Find movers": "Buscar móviles"'],
        '"Find movers": "Buscar móviles"': ['"🔍 Find movers": "Buscar móviles"'],
        '"Export": "Exportar"': ['"🎞 Export": "Exportar"'],
        '"Save Candidate": "Guardar candidato"': ['"★ Save candidate": "Guardar candidato"'],
        '"Save candidate": "Guardar candidato"': ['"★ Save candidate": "Guardar candidato"']
    },
    'pt': {
        '"Measure": "Medir"': ['"📏 Measure": "Medir"'],
        '"Probe": "Sondar"': ['"🎯 Probe": "Sondar"'],
        '"Find Movers": "Buscar móveis"': ['"🔍 Find movers": "Buscar móveis"'],
        '"Find movers": "Buscar móveis"': ['"🔍 Find movers": "Buscar móveis"'],
        '"Export": "Exportar"': ['"🎞 Export": "Exportar"'],
        '"Save Candidate": "Salvar candidato"': ['"★ Save candidate": "Salvar candidato"'],
        '"Save candidate": "Salvar candidato"': ['"★ Save candidate": "Salvar candidato"']
    },
    'fr': {
        '"Measure": "Mesurer"': ['"📏 Measure": "Mesurer"'],
        '"Probe": "Sonder"': ['"🎯 Probe": "Sonder"'],
        '"Find Movers": "Chercher les mobiles"': ['"🔍 Find movers": "Chercher les mobiles"'],
        '"Find movers": "Chercher les mobiles"': ['"🔍 Find movers": "Chercher les mobiles"'],
        '"Export": "Exporter"': ['"🎞 Export": "Exporter"'],
        '"Save Candidate": "Enregistrer le candidat"': ['"★ Save candidate": "Enregistrer le candidat"'],
        '"Save candidate": "Enregistrer le candidat"': ['"★ Save candidate": "Enregistrer le candidat"']
    },
    'it': {
        '"Measure": "Misura"': ['"📏 Measure": "Misura"'],
        '"Probe": "Sonda"': ['"🎯 Probe": "Sonda"'],
        '"Find Movers": "Trova oggetti mobili"': ['"🔍 Find movers": "Trova oggetti mobili"'],
        '"Find movers": "Trova oggetti mobili"': ['"🔍 Find movers": "Trova oggetti mobili"'],
        '"Export": "Esporta"': ['"🎞 Export": "Esporta"'],
        '"Save Candidate": "Salva candidato"': ['"★ Save candidate": "Salva candidato"'],
        '"Save candidate": "Salva candidato"': ['"★ Save candidate": "Salva candidato"']
    },
    'de': {
        '"Measure": "Messen"': ['"📏 Measure": "Messen"'],
        '"Probe": "Sonde"': ['"🎯 Probe": "Sonde"'],
        '"Find Movers": "Bewegte Objekte suchen"': ['"🔍 Find movers": "Bewegte Objekte suchen"'],
        '"Find movers": "Bewegte Objekte suchen"': ['"🔍 Find movers": "Bewegte Objekte suchen"'],
        '"Export": "Exportieren"': ['"🎞 Export": "Exportieren"'],
        '"Save Candidate": "Kandidat speichern"': ['"★ Save candidate": "Kandidat speichern"'],
        '"Save candidate": "Kandidat speichern"': ['"★ Save candidate": "Kandidat speichern"']
    },
    'ru': {
        '"Measure": "Измерить"': ['"📏 Measure": "Измерить"'],
        '"Probe": "Зонд"': ['"🎯 Probe": "Зонд"'],
        '"Find Movers": "Найти движущиеся"': ['"🔍 Find movers": "Найти движущиеся"'],
        '"Find movers": "Найти движущиеся"': ['"🔍 Find movers": "Найти движущиеся"'],
        '"Export": "Экспорт"': ['"🎞 Export": "Экспорт"'],
        '"Save Candidate": "Сохранить кандидата"': ['"★ Save candidate": "Сохранить кандидата"'],
        '"Save candidate": "Сохранить кандидата"': ['"★ Save candidate": "Сохранить кандидата"']
    }
}

for lang, mapping in translations_map.items():
    for new_pair, triggers in mapping.items():
        for trig in triggers:
            if trig in text and new_pair not in text:
                text = text.replace(trig, f"{trig}, {new_pair}")

# Also replace references in notes
text = text.replace('📏 Medir', 'Medir')
text = text.replace('📏 Measure', 'Measure')
text = text.replace('★ Save candidate', 'Save Candidate')

with open('static/i18n.js', 'w', encoding='utf-8') as f:
    f.write(text)
print("[OK] Updated static/i18n.js")
