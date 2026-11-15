import re

# 1. Update static/index.html
with open('static/index.html', 'r', encoding='utf-8') as f:
    html = f.read()

# Update Title and Header
html = html.replace('<title>SPHEREx Time-Domain Viewer</title>', '<title>Krishna X Space | SPHEREx Time-Domain Explorer</title>')

old_brand = '''    <div><h1>SPHEREx Time-Domain Viewer</h1><p>Blink the infrared sky · 102 bands · 0.75–5 µm</p></div>'''
new_brand = '''    <div>
      <div class="team-badge">KRISHNA X SPACE</div>
      <h1>SPHEREx Time-Domain Explorer</h1>
      <p>Infrared Blink Comparator & Planet X Discovery Engine · 102 Spectral Channels · 0.75–5 µm</p>
    </div>'''
html = html.replace(old_brand, new_brand)

# Replace emoji buttons in transport
html = html.replace('<button id="prev" title="Previous frame (←)">⏮</button>', '<button id="prev" title="Previous frame (←)">◀</button>')
html = html.replace('<button id="next" title="Next frame (→)">⏭</button>', '<button id="next" title="Next frame (→)">▶</button>')
html = html.replace('>📏 Measure</button>', '>Measure</button>')
html = html.replace('>🎯 Probe</button>', '>Probe</button>')
html = html.replace('>🔍 Find movers</button>', '>Find Movers</button>')
html = html.replace('>🎞 Export</button>', '>Export</button>')
html = html.replace('>★ Save candidate</button>', '>Save Candidate</button>')

# Panel headers and notes
html = html.replace('<b>🔍 Find movers</b>', '<b>Find Movers</b>')
html = html.replace('compruébalas con 📏 Medir', 'compruébalas con Medir')
html = html.replace('check them with 📏 Measure', 'check them with Measure')
html = html.replace('📏 Measure → ★ Save candidate', 'Measure → Save Candidate')

with open('static/index.html', 'w', encoding='utf-8') as f:
    f.write(html)
print("[OK] Updated static/index.html")

# 2. Update static/style.css with team-badge and btn-sm
with open('static/style.css', 'r', encoding='utf-8') as f:
    css = f.read()

if '.team-badge' not in css:
    extra_css = '''
.team-badge {
  display: inline-block;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--accent);
  background: rgba(255, 138, 61, 0.12);
  border: 1px solid rgba(255, 138, 61, 0.35);
  padding: 2px 7px;
  border-radius: 4px;
  margin-bottom: 3px;
}
.btn-sm {
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 4px;
}
'''
    css += extra_css
    with open('static/style.css', 'w', encoding='utf-8') as f:
        f.write(css)
    print("[OK] Updated static/style.css")

# 3. Update static/app.js
with open('static/app.js', 'r', encoding='utf-8') as f:
    app_js = f.read()

app_js = app_js.replace('<b>📏 Measure</b>', '<b>Measure</b>')
app_js = app_js.replace('<b>📏 Medir</b>', '<b>Medir</b>')
app_js = app_js.replace('`📏 Point 1:', '`[Measure] Point 1:')
app_js = app_js.replace('"📏 Both clicks', '"[Measure] Both clicks')
app_js = app_js.replace('<button data-act="show" title="Show">👁</button><button data-act="probe" title="Probe">🎯</button>', '<button data-act="show" class="btn-sm" title="Show">View</button><button data-act="probe" class="btn-sm" title="Probe">Probe</button>')
app_js = app_js.replace('`🎯 Measuring the star', '`[Probe] Measuring the star')
app_js = app_js.replace('`🎯 Star at', '`[Probe] Star at')
app_js = app_js.replace('`🎯 Could not measure', '`[Probe] Could not measure')
app_js = app_js.replace('🎯 ${t("starAt")}', '${t("starAt")}')
app_js = app_js.replace('<h4>🪐 ${c.id}', '<h4>${c.id}')
app_js = app_js.replace('No candidates yet. Use 📏 Measure', 'No candidates yet. Use Measure')

with open('static/app.js', 'w', encoding='utf-8') as f:
    f.write(app_js)
print("[OK] Updated static/app.js")
