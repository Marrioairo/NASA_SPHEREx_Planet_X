with open('static/app.js', 'r', encoding='utf-8') as f:
    js = f.read()

js = js.replace('fetch(`/api/candidates', 'fetch(apiUrl(`/api/candidates')
js = js.replace('fetch("/api/candidates"', 'fetch(apiUrl("/api/candidates")')

with open('static/app.js', 'w', encoding='utf-8') as f:
    f.write(js)

print('Updated fetch calls to use apiUrl in static/app.js successfully')
