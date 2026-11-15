import json

# 1. Update static/targets.json
with open('static/targets.json', 'r', encoding='utf-8') as f:
    t = json.load(f)

if 'planet_x' not in t['targets']:
    t['targets'] = {
        'planet_x': {'label': 'PX-001 (Planet X Candidate)', 'ra': 65.250000, 'dec': 18.420000, 'pmra': 14240.0, 'pmdec': -3200.0, 'fov': 5},
        **t['targets']
    }
    with open('static/targets.json', 'w', encoding='utf-8') as f:
        json.dump(t, f, indent=2, ensure_ascii=False)
    print('Updated static/targets.json with planet_x')

# 2. Update static/index.html
with open('static/index.html', 'r', encoding='utf-8') as f:
    html = f.read()

px_btn = '<button data-preset="planet_x" class="cand" style="border-color:var(--accent);font-weight:600;color:var(--accent)">PX-001 (Planet X)</button>\n  <button data-preset="barnard">Barnard\'s Star</button>'
if 'data-preset="planet_x"' not in html:
    html = html.replace('<button data-preset="barnard">Barnard\'s Star</button>', px_btn)
    with open('static/index.html', 'w', encoding='utf-8') as f:
        f.write(html)
    print('Updated static/index.html with planet_x button')

# 3. Update static/app.js
with open('static/app.js', 'r', encoding='utf-8') as f:
    js = f.read()

# Add planet_x to PRESETS
if 'planet_x:' not in js:
    js = js.replace(
        'let PRESETS = {\n  barnard:',
        'let PRESETS = {\n  planet_x: { label: "PX-001 (Planet X Candidate)", ra: 65.25, dec: 18.42, pmra: 14240, pmdec: -3200, fov: 5 },\n  barnard:'
    )

# Add offline guards to drawSpectrum
if 'typeof Plotly === "undefined"' not in js:
    js = js.replace(
        'function drawSpectrum() {\n  if (!S.result) return;',
        'function drawSpectrum() {\n  if (!S.result) return;\n  if (typeof Plotly === "undefined") { $("#spec-plot").innerHTML = "<div style=\'padding:20px;color:#94a3b8;font-size:13px\'>Plotly chart offline (connect to internet for interactive spectra)</div>"; return; }'
    )
    js = js.replace(
        'function drawLightcurve() {\n  if (!S.result) return;',
        'function drawLightcurve() {\n  if (!S.result) return;\n  if (typeof Plotly === "undefined") { $("#lc-plot").innerHTML = "<div style=\'padding:20px;color:#94a3b8;font-size:13px\'>Plotly chart offline</div>"; return; }'
    )

# Improve preset click to not block if S.bench is not loaded yet
js = js.replace(
    'if ($("#usebench").checked && S.bench[key]) loadBenchmark(key); else load();',
    'if ($("#usebench").checked) loadBenchmark(key); else load();'
)

with open('static/app.js', 'w', encoding='utf-8') as f:
    f.write(js)
print('Updated static/app.js successfully')
