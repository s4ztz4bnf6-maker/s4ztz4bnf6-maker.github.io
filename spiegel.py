#!/usr/bin/env python3
# SPDX-License-Identifier: LicenseRef-DJO2-Proprietary | Copyright (c) 2026 Ta-Yoshua Lubuimi
"""Copies the information pages of the DJO2 IA website into this folder. Orders, requests, checks and the app stay on the website itself."""
import concurrent.futures as cf, os, re, sys, urllib.request
G = "https://jarvis-gateway-production-c03df2bc.up.railway.app"
KEEP = re.compile(r"^/(|leistungen(/[\w-]+)?|unternehmen|impressum|datenschutz|loesungen/[\w-]+|ratgeber/[\w-]+|e-rechnung-pruefen)$")
# Runs in the browser only; its own script comes along, and nothing may be sent anywhere.
TOOL = "/e-rechnung-pruefen"
CSP = "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; script-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'\">"
def get(p):
    with urllib.request.urlopen(urllib.request.Request(G + p, headers={"accept-language": "de"}), timeout=25) as r: return r.read()
paths = sorted({u for u in re.findall(r"<loc>" + re.escape(G) + r"([^<]*)", get("/sitemap.xml").decode()) if KEEP.match(u or "/")} | {"/", "/impressum", "/datenschutz"})
with cf.ThreadPoolExecutor(6) as ex: pages = dict(zip(paths, (b.decode() for b in ex.map(get, paths))))
def plain(h): return not re.search(r"<form\b", h) and all("ld+json" in s for s in re.findall(r"<script[^>]*>", h))
def tool(p, h): return p == TOOL and re.findall(r"<script[^>]*>", h) == [f'<script src="{TOOL}/app.js">'] and len(re.findall(r"<form\b", h)) == 1 and '<form id="check">' in h
left = [p for p, h in pages.items() if not plain(h) and not tool(p, h)]
pages = {p: h for p, h in pages.items() if p not in left}
for need in ("/", "/impressum", "/datenschutz"):
    if need not in pages: sys.exit("fehlt: " + need)
assets = set()
def link(m):
    attr, q, url = m.group(1), m.group(2), m.group(3)
    if not url.startswith("/") or url.startswith("//"): return m.group(0)
    if url == TOOL + "/app.js": assets.add(url); return m.group(0)
    path, tail = re.match(r"([^?#]*)(.*)", url, re.S).groups()
    if re.fullmatch(r"/[\w./-]+\.(jpg|jpeg|png|svg|webp|ico|woff2)", path) and not tail and ".." not in path: assets.add(path); return m.group(0)
    if path in pages and not tail.startswith("?"): return f"{attr}={q}{path if path == '/' else path + '/'}{tail}{q}"
    return f"{attr}={q}{G}{url}{q}"
NOTE = """<h2>Diese Adresse (djo2ia.com.de)</h2><p>Die Infoseiten unter djo2ia.com.de liefert GitHub Pages aus, ein Dienst der GitHub, Inc., USA. Beim Aufruf verarbeitet GitHub technische Zugriffsdaten wie die IP-Adresse, um die Seiten auszuliefern und abzusichern. Rechtsgrundlage ist Art. 6 Abs. 1 f DSGVO. Mehr dazu in der <a href="https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement">Datenschutzerklärung von GitHub</a>. Die E-Rechnung-Prüfung läuft nur in Ihrem Browser, Ihre Datei wird nicht übertragen. Anfragen, Bestellungen und alle anderen Prüfungen laufen nicht hier, sondern auf unserer Website bei Railway.</p>"""
out = {}
for p, h in pages.items():
    h = re.sub(r'\b(href|src|poster)=(["\'])(.*?)\2', link, h, flags=re.S)
    h = re.sub(r"url\((['\"]?)(/[\w./-]+)\1\)", lambda m: (assets.add(m.group(2)), m.group(0))[1], h)
    if p == TOOL: h = h.replace('<meta charset="utf-8">', '<meta charset="utf-8">' + CSP, 1)
    if p == "/datenschutz":
        i = h.find("</main>"); i = h.rfind("</body>") if i < 0 else i
        if i < 0: sys.exit("Datenschutz: kein Platz für den Hinweis")
        h = h[:i] + NOTE + h[i:]
    if p == "/impressum":
        old = re.compile(r"Wir zählen Seitenaufrufe je Tag.{0,80}?ohne Profile\. Beim Aufruf verarbeitet unser Hoster Railway \(USA\) Ihre IP-Adresse", re.S)
        h, k = old.subn("Beim Aufruf verarbeitet GitHub Pages (GitHub, Inc., USA) Ihre IP-Adresse", h)
        if k != 1: sys.exit("Impressum: Hoster-Satz nicht gefunden")
    out[("" if p == "/" else p[1:] + "/") + "index.html"] = h.encode()
with cf.ThreadPoolExecutor(6) as ex:
    for a, b in zip(sorted(assets), ex.map(get, sorted(assets))): out[a[1:]] = b
HOME = "https://" + open("CNAME").read().strip()
at = lambda p: HOME + (p if p == "/" else p + "/")
out["sitemap.xml"] = ('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + "".join(f"<url><loc>{at(p)}</loc></url>" for p in sorted(pages)) + "</urlset>\n").encode()
out["robots.txt"] = f"User-agent: *\nAllow: /\n\nSitemap: {HOME}/sitemap.xml\n".encode()
wrong = [p for p, h in pages.items() if f'rel="canonical" href="{at(p)}"' not in h]
if wrong: print("Original-Adresse fehlt noch:", wrong)
n = 0
for f, b in out.items():
    if os.path.dirname(f): os.makedirs(os.path.dirname(f), exist_ok=True)
    if not os.path.exists(f) or open(f, "rb").read() != b: open(f, "wb").write(b); n += 1
print(f"{len(pages)} Seiten, {len(assets)} Dateien, {n} geändert, ausgelassen: {left}")
