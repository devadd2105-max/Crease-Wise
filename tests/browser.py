"""Open every page in a real browser, click every tab, and fail on any error.
Usage: python3 tests/browser.py [screenshot folder]"""
import functools, http.server, socketserver, sys, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

SITE = Path(__file__).resolve().parent.parent / "site"
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(SITE)))
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{server.server_address[1]}/"

ROUTES = ["", "matches", "matches?view=calendar", "match/1535465", "seasons", "season/2026", "season/2009", "season-compare", "teams",
          "team/CSK", "team/DCH", "h2h/CSK/MI", "players", "player/{pid}", "compare?p={pid},{pid2}", "matchups?bat={pid}&bowl={bow}",
          "matchups?bat={pid}", "venues", "venue/wankhede-stadium", "records", "lab", "lab?kind=bowl&over1=17&over2=20&from=2024", "sim", "auction", "watchlist", "data",
          "match/nope", "player/nope", "nonsense"]

problems, checked = [], 0
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for label, size in (("desktop", (1360, 900)), ("mobile", (390, 844))):
        page = browser.new_page(viewport={"width": size[0], "height": size[1]})
        where = ["start"]
        page.on("console", lambda m: m.type == "error" and problems.append(f"{label} {where[0]}: {m.text}"))
        page.on("pageerror", lambda e: problems.append(f"{label} {where[0]}: {e}"))
        page.goto(BASE)
        page.wait_for_selector("h1", timeout=60000)
        ids = page.evaluate("""async () => { const c = await (await fetch('data/core.json')).json();
            const id = n => encodeURIComponent(c.pids[c.players.indexOf(n)]); return {pid: id('V Kohli'), pid2: id('RG Sharma'), bow: id('JJ Bumrah')}; }""")
        if label == "mobile":
            page.add_style_tag(content="body,button,select,input,kbd{font-family:monospace!important;letter-spacing:.06em}")
        for route in ROUTES:
            route = route.format(**ids)
            where[0] = route or "home"
            page.evaluate("h => { location.hash = h }", "#/" + route)
            page.wait_for_timeout(250)
            tabs = page.locator("main .tabs button")
            names = tabs.all_inner_texts() if "calendar" not in route else []
            for name in names or [None]:
                if name:
                    page.locator("main .tabs").get_by_role("button", name=name, exact=True).first.click()
                    page.wait_for_timeout(150)
                    where[0] = f"{route} [{name}]"
                checked += 1
                text = page.inner_text("main")
                for bad in ("NaN", "undefined", "[object", "Infinity", "failed to load", "\nnull"):
                    if bad in text:
                        at = text.index(bad)
                        problems.append(f"{label} {where[0]}: found {bad!r} near {text[max(0, at - 80):at + 40]!r}")
                wide = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
                if wide > 1:
                    problems.append(f"{label} {where[0]}: page is {wide}px wider than the screen")
                if SHOTS:
                    SHOTS.mkdir(parents=True, exist_ok=True)
                    safe = "".join(c if c.isalnum() else "_" for c in where[0])[:60]
                    page.screenshot(path=str(SHOTS / f"{label}_{safe}.png"), full_page=False)
        page.close()
    browser.close()
server.shutdown()
print(f"checked {checked} views")
for p in dict.fromkeys(problems):
    print("PROBLEM", p[:300])
sys.exit(1 if problems else 0)
