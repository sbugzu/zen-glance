import urllib.request
import urllib.parse
html = urllib.request.urlopen(urllib.request.Request("https://html.duckduckgo.com/html/?q=" + urllib.parse.quote("Chrome network Status blocked:other iframe document 184kb"), headers={"User-Agent": "Mozilla/5.0"})).read().decode("utf-8")
print(html[:1000])
