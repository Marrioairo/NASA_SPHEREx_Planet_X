import json, re

# 1. Update static/targets.json - remove planet_x
with open('static/targets.json', 'r', encoding='utf-8') as f:
    t = json.load(f)

if 'planet_x' in t['targets']:
    del t['targets']['planet_x']
    with open('static/targets.json', 'w', encoding='utf-8') as f:
        json.dump(t, f, indent=2, ensure_ascii=False)
    print('Removed planet_x from static/targets.json')

# 2. Update static/index.html - remove planet_x button
with open('static/index.html', 'r', encoding='utf-8') as f:
    html = f.read()

html = re.sub(r'<button\s+data-preset=["\']planet_x["\'][^>]*>.*?</button>\s*', '', html)
with open('static/index.html', 'w', encoding='utf-8') as f:
    f.write(html)
print('Removed planet_x button from static/index.html')

# 3. Update static/app.js - remove planet_x from PRESETS
with open('static/app.js', 'r', encoding='utf-8') as f:
    js = f.read()

js = re.sub(r'planet_x:\s*\{[^}]+\},\s*', '', js)
with open('static/app.js', 'w', encoding='utf-8') as f:
    f.write(js)
print('Removed planet_x from PRESETS in static/app.js')
