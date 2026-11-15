import json

with open('docs/research/spherex-viewer-3.json', 'r', encoding='utf-8') as f:
    d3 = json.load(f)

f3 = {x['path']: x['content'] for x in d3['files']}

# 1. Update app.py
with open('app.py', 'w', encoding='utf-8') as f:
    f.write(f3['app.py'])
print('Updated app.py')

# 2. Update static/app.js
with open('static/app.js', 'w', encoding='utf-8') as f:
    f.write(f3['static/app.js'])
print('Updated static/app.js')

# 3. Update static/index.html incorporating planet_x button
html3 = f3['static/index.html']
target_str = '<button data-preset="barnard">Barnard\'s Star</button>'
replacement_str = '<button data-preset="planet_x" class="cand" style="border-color:var(--accent);font-weight:600;color:var(--accent)">PX-001 (Planet X)</button>\n  <button data-preset="barnard">Barnard\'s Star</button>'
if target_str in html3:
    html3 = html3.replace(target_str, replacement_str)

with open('static/index.html', 'w', encoding='utf-8') as f:
    f.write(html3)
print('Updated static/index.html with planet_x button')
