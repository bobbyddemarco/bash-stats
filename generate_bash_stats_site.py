#!/usr/bin/env python3
"""
generate_bash_stats_site.py

Regenerates the entire "Bobby's Summer Bash" stats website from the files
in data/. When a change to data/ or this script reaches the main branch,
GitHub runs this automatically and publishes the result
(see .github/workflows/site.yml), so you don't have to run it yourself.

USAGE:
    python3 generate_bash_stats_site.py            # rebuild docs/
    python3 generate_bash_stats_site.py --check    # only check the data

DATA FILES:
    - data/games.csv       every game ever played, one row per game
    - data/people.csv      everyone who can appear in games.csv
    - data/game_types.csv  every game/sport that can appear in games.csv

WHAT IT PRODUCES (all in --outdir):
    - one <person>StatsAllTime.html per person
    - one <game>.html per game/sport
    - bashStatsNames.html   (overall rankings, all people, all games)
    - index.html            (identical copy of the above, the site homepage)
    - bashGamesSportsList.html (index of every game/sport)
    - allGames.html         (raw, unfiltered table of every game ever played)
    - bashPictures.html     (links to each year's photo album, from PICTURES)
    - style.css             (shared stylesheet used by every page)
    - live.html, admin.html + helpers (live entry and its admin page, built
                             from live/; not in the menu)

HOW TO ADD THINGS:
    - New game results: add rows to data/games.csv. Results from the live
      page come from "Download results" on the admin page; keep their
      "Live ID", which stops the live pages from counting them twice.
      Leave it blank for games typed in by hand.
    - New person: add a row to data/people.csv. "Show Stats" = no hides
      someone who only filled out teams (like Julie); their teammates
      still get full credit. "Page" is optional.
    - New game/sport: add a row to data/game_types.csv.
      "Display Name" and "Page" are optional.
    - New photo album: add a line to PICTURES below.

    The script stops without changing the site if it finds a problem in the
    data, such as an unknown name or a score that a spreadsheet turned into
    a date.

TODO:
    - Send to everyone to check out
    - Add a way for people to enter in the results of their games in real time and have the site update automatically (maybe a Google Form that writes to the CSV, then a GitHub Action that runs this script and pushes the changes to GitHub Pages)

    """

import argparse
import csv
import hashlib
import json
import os
import re
import sys
from collections import defaultdict
from difflib import get_close_matches

# ---------------------------------------------------------------------------
# CONFIG -- people and games live in data/, not here
# ---------------------------------------------------------------------------

DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
LIVE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "live")

# Games someone needs before they get a place in the overall rankings.
MIN_RANKED_GAMES = 10

# Footer years: the first Summer Bash, and the first year stats were kept.
FIRST_YEAR = 2009
STATS_YEAR = 2022

# Photo albums shown on the Pictures page: (year, link text, URL).
PICTURES = [
    (2023, "Saturday August 12, 2023",
     "https://drive.google.com/drive/folders/1JDYeij3OtU-3cq_du39yR9L5xE7Wfx7a"),
]

# Base URL of the published site. All internal links and the stylesheet
# link are built from this. For GitHub Pages project sites it's
# https://USERNAME.github.io/REPO/
BASE_URL = "https://bobbyddemarco.github.io/bash-stats/"

# Links are built as BASE_URL + filename, so the URL must end in "/".
# Add it automatically if it was left off, so a missing slash can't
# silently break every link.
if not BASE_URL.endswith("/"):
    BASE_URL += "/"

# ---------------------------------------------------------------------------
# SLUG GENERATION -- shouldn't need to touch this
# ---------------------------------------------------------------------------

def slugify_camel(name: str) -> str:
    """Turn 'Table Hockey' into 'tableHockey'. Used as the filename for any
    game/person without a Page in the data files."""
    words = re.findall(r"[A-Za-z0-9]+", name)
    if not words:
        return "unknown"
    first = words[0].lower()
    rest = "".join(w.capitalize() for w in words[1:])
    return first + rest


# ---------------------------------------------------------------------------
# DATA LOADING + STATS
# ---------------------------------------------------------------------------

def load_rows(csv_path):
    with open(csv_path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def load_list(csv_path, page_suffix):
    """Read people.csv or game_types.csv.
    Returns {name: (display name, page filename, show stats?)}."""
    result = {}
    pages = {"index.html", "bashStatsNames.html", "bashGamesSportsList.html",
             "allGames.html", "bashPictures.html", "live.html", "admin.html"}
    for r in load_rows(csv_path):
        name = (r["Name"] or "").strip()
        if not name:
            continue
        show = (r.get("Show Stats", "yes") or "").strip().lower()
        if show not in ("yes", "no"):
            raise ValueError(f"{csv_path}: {name}: 'Show Stats' must be yes or no")
        page = (r["Page"] or "").strip() or slugify_camel(name) + page_suffix
        if name in result:
            raise ValueError(f"{csv_path}: {name} is listed twice")
        if page in pages:
            raise ValueError(f"{csv_path}: {name}: page {page} is already used")
        pages.add(page)
        result[name] = ((r.get("Display Name") or "").strip() or name, page, show == "yes")
    return result


def team(value):
    return [x.strip() for x in (value or "").split(",") if x.strip()]


def find_problems(rows, people, games):
    """Return a list of plain-English problems found in the games data."""
    problems = []
    live_ids = set()

    def check_known(where, name, known, filename):
        if name not in known:
            guess = get_close_matches(name, known, n=1)
            hint = f" Did you mean {guess[0]!r}?" if guess else ""
            problems.append(f"{where}: {name!r} is not in data/{filename}.{hint}")

    for i, r in enumerate(rows, start=2):  # row 1 is the header
        where = f"games.csv row {i}"
        year, time = (r["Year"] or "").strip(), (r["Time"] or "").strip()
        score = (r["Score"] or "").strip()
        winners, losers = team(r["Winning Team"]), team(r["Losing Team"])
        if not re.fullmatch(r"20\d\d", year):
            problems.append(f"{where}: year {year!r} is not a 4-digit year")
        if not re.fullmatch(r"([01]?\d|2[0-3]):[0-5]\d", time):
            problems.append(f"{where}: time {time!r} should look like 14:05")
        if score and not re.fullmatch(r"\d+(\s*-\s*\d+)+", score):
            problems.append(f"{where}: score {score!r} should look like 21-15 "
                            "(spreadsheets can turn scores into dates)")
        check_known(where, (r["Game"] or "").strip(), games, "game_types.csv")
        if not winners or not losers:
            problems.append(f"{where}: needs at least one winner and one loser")
        for name in winners + losers:
            check_known(where, name, people, "people.csv")
        for name in sorted({n for n in winners + losers if (winners + losers).count(n) > 1}):
            problems.append(f"{where}: {name!r} is listed more than once")
        live_id = (r.get("Live ID") or "").strip()
        if live_id and live_id in live_ids:
            problems.append(f"{where}: this live result is already in the file")
        live_ids.add(live_id)
        if None in r:
            problems.append(f"{where}: too many columns")
    return problems


def compute_stats(rows, people):
    """Returns (pg, person_total, game_person, person_years, game_years)."""
    pg = defaultdict(lambda: [0, 0])                      # (person, game) -> [W, L]
    person_total = defaultdict(lambda: [0, 0])             # person -> [W, L]
    game_person = defaultdict(lambda: defaultdict(lambda: [0, 0]))  # game -> person -> [W, L]
    person_years = defaultdict(set)
    game_years = defaultdict(set)

    for r in rows:
        game = r["Game"].strip()
        year = int(r["Year"])
        winners = team(r["Winning Team"])
        losers = team(r["Losing Team"])
        game_years[game].add(year)
        for w in winners:
            if not people[w][2]:
                continue
            pg[(w, game)][0] += 1
            person_total[w][0] += 1
            game_person[game][w][0] += 1
            person_years[w].add(year)
        for l in losers:
            if not people[l][2]:
                continue
            pg[(l, game)][1] += 1
            person_total[l][1] += 1
            game_person[game][l][1] += 1
            person_years[l].add(year)

    return pg, person_total, game_person, person_years, game_years


def pct(w, l):
    total = w + l
    return (w / total) if total > 0 else 0.0


def sort_key(name, w, l):
    """Sort by win% desc. Ties broken by games played: more games is
    'better' at/above 50%, fewer games is 'better' below 50%. Final tie
    broken alphabetically."""
    p = pct(w, l)
    games = w + l
    secondary = -games if p >= 0.5 else games
    return (-p, secondary, name)


# ---------------------------------------------------------------------------
# HTML TEMPLATES
# ---------------------------------------------------------------------------

NAV_HTML = f"""  <nav class="bash-nav">
    <ul>
      <li><strong>Bobby's Summer Bash</strong></li>
    </ul>
    <ul>
      <li><a href="{BASE_URL}bashStatsNames.html">Overall Stats</a></li>
      <li><a href="{BASE_URL}bashGamesSportsList.html">Games / Sports</a></li>
      <li><a href="{BASE_URL}bashPictures.html">Pictures</a></li>
      <li><a href="{BASE_URL}allGames.html">All Games</a></li>
    </ul>
  </nav>
"""

PAGE_TEMPLATE = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>{title}</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@picocss/pico@2/css/pico.min.css">
  <link rel="stylesheet" href="{base}style.css?v={version}">
  <script type="module" src="{base}banner.js?v={version}"></script>
{head}</head>
<body>
{nav}
  <div id="toConfirm" role="status"></div>
{body}
  <footer>
    <small>Bobby's Summer Bash &middot; Est. {first_year} &middot; Stats Era Est. {stats_year}</small>  </footer>
</body>
</html>
"""


def site_version():
    """Short code that changes whenever a script or stylesheet changes. It's
    added to their links so browsers never mix new files with saved old ones."""
    digest = hashlib.sha256(STYLE_CSS.encode())
    for name in sorted(os.listdir(LIVE_DIR)):
        if name.endswith((".css", ".js")):
            with open(os.path.join(LIVE_DIR, name), "rb") as f:
                digest.update(name.encode() + f.read())
    return digest.hexdigest()[:8]


def render_page(title, body_html, head=""):
    return PAGE_TEMPLATE.format(title=title, base=BASE_URL, nav=NAV_HTML, body=body_html, head=head,
                                version=site_version(),
                                first_year=FIRST_YEAR, stats_year=STATS_YEAR)


def format_years(years):
    """Turn {2024, 2022} into '2022, 2024'."""
    return ", ".join(str(y) for y in sorted(years))


def render_person_page(display, slug_for_game, entries, tot_w, tot_l, years):
    rows_html = ""
    for g, w, l, p in entries:
        gdisplay, gslug = slug_for_game(g)
        rows_html += (
            f"      <tr><td><a href=\"{BASE_URL}{gslug}\">{gdisplay}</a></td>"
            f"<td>{w}</td><td>{l}</td><td>{round(p*100)}%</td></tr>\n"
        )
    tot_pct = pct(tot_w, tot_l)
    body = f"""  <hgroup>
    <h1>{display}</h1>
    <p>{format_years(years)}</p>
  </hgroup>

  <table>
    <thead>
      <tr><th>Game</th><th>Wins</th><th>Losses</th><th>Win %</th></tr>
    </thead>
    <tbody>
{rows_html}    </tbody>
    <tfoot>
      <tr><td><strong>Total</strong></td><td><strong>{tot_w}</strong></td>
      <td><strong>{tot_l}</strong></td><td><strong>{round(tot_pct*100)}%</strong></td></tr>
    </tfoot>
  </table>
"""
    return render_page(f"Bash Stats — {display}", body)


def render_game_page(display, slug_for_person, entries, years):
    rows_html = ""
    for p2, w, l, pc in entries:
        pdisplay, pslug = slug_for_person(p2)
        rows_html += (
            f"      <tr><td><a href=\"{BASE_URL}{pslug}\">{pdisplay}</a></td>"
            f"<td>{w}-{l}</td><td>{round(pc*100)}%</td></tr>\n"
        )
    body = f"""  <hgroup>
    <h1>{display}</h1>
    <p>{format_years(years)}</p>
  </hgroup>

  <table>
    <thead>
      <tr><th>Name</th><th>Record</th><th>Win %</th></tr>
    </thead>
    <tbody>
{rows_html}    </tbody>
  </table>
"""
    return render_page(f"Bash Stats — {display}", body)


MEDALS = {0: "\U0001F947", 1: "\U0001F948", 2: "\U0001F949"}


def render_overall_page(slug_for_person, overall):
    def row(rank_cell, entry, row_class=""):
        p, w, l, pc = entry
        pdisplay, pslug = slug_for_person(p)
        return (
            f"      <tr{row_class}><td>{rank_cell}</td>"
            f"<td><a href=\"{BASE_URL}{pslug}\">{pdisplay}</a></td>"
            f"<td>{w}-{l}</td><td>{round(pc*100)}%</td></tr>\n"
        )

    ranked = [e for e in overall if e[1] + e[2] >= MIN_RANKED_GAMES]
    unranked = [e for e in overall if e[1] + e[2] < MIN_RANKED_GAMES]
    rows_html = "".join(
        row(MEDALS.get(i, str(i + 1)), e, ' class="top3"' if i < 3 else "")
        for i, e in enumerate(ranked))
    unranked_html = ""
    if unranked:
        unranked_html = f"""
  <h2>Unranked</h2>
  <p>Fewer than {MIN_RANKED_GAMES} games played</p>
  <table>
    <thead>
      <tr><th>#</th><th>Name</th><th>Record</th><th>Win %</th></tr>
    </thead>
    <tbody>
{"".join(row("&ndash;", e) for e in unranked)}    </tbody>
  </table>
"""
    body = f"""  <hgroup>
    <h1>Overall rankings</h1>
    <p>All games and sports combined</p>
  </hgroup>

  <table>
    <thead>
      <tr><th>#</th><th>Name</th><th>Record</th><th>Win %</th></tr>
    </thead>
    <tbody>
{rows_html}    </tbody>
  </table>
{unranked_html}"""
    return render_page("Bash Stats — Overall Rankings", body)


def render_sports_list_page(games_sorted, slug_for_game):
    rows_html = ""
    for g in games_sorted:
        gdisplay, gslug = slug_for_game(g)
        rows_html += f"      <tr><td><a href=\"{BASE_URL}{gslug}\">{gdisplay}</a></td></tr>\n"
    body = f"""  <hgroup>
    <h1>Games / Sports</h1>
  </hgroup>

  <table>
    <tbody>
{rows_html}    </tbody>
  </table>
"""
    return render_page("Bash Stats — Games / Sports", body)


def render_all_games_page(rows):
    thead = (
        "      <tr><th>#</th><th>Year</th><th>Time</th><th>Game</th>"
        "<th>Winning Team</th><th>Losing Team</th><th>Score</th><th>Notes</th></tr>\n"
    )
    body_rows = ""
    for i, r in enumerate(rows):
        body_rows += (
            f"      <tr><td>{i}</td><td>{r['Year']}</td><td>{r['Time']}</td>"
            f"<td>{r['Game']}</td><td>{r['Winning Team']}</td>"
            f"<td>{r['Losing Team']}</td><td>{r.get('Score','')}</td>"
            f"<td>{r.get('Notes','')}</td></tr>\n"
        )
    body = f"""  <hgroup>
    <h1>All games</h1>
    <p>Complete unfiltered history, every game ever played</p>
  </hgroup>

  <div class="overflow-auto">
  <table>
    <thead>
{thead}    </thead>
    <tbody>
{body_rows}    </tbody>
  </table>
  </div>
"""
    return render_page("Bash Stats — All Games", body)


def render_pictures_page():
    rows_html = ""
    for year, text, url in sorted(PICTURES, reverse=True):
        rows_html += f"      <tr><td>{year}</td><td><a href=\"{url}\">{text}</a></td></tr>\n"
    body = f"""  <hgroup>
    <h1>Pictures</h1>
    <p>Photo albums by year</p>
  </hgroup>

  <table>
    <thead>
      <tr><th>Year</th><th>Album</th></tr>
    </thead>
    <tbody>
{rows_html}    </tbody>
  </table>
"""
    return render_page("Bash Stats — Pictures", body)


def write_live_pages(outdir, rows, people, games):
    """Live entry and admin pages: their files from live/, plus the data they
    start from."""
    for name, title in (("live", "Enter a Result"), ("admin", "Admin")):
        with open(os.path.join(LIVE_DIR, f"{name}.html"), encoding="utf-8") as f:
            body = f.read()
        head = (f'  <meta name="robots" content="noindex">\n'
                f'  <link rel="stylesheet" href="{BASE_URL}live.css?v={site_version()}">\n'
                f'  <script type="module" src="{BASE_URL}{name}.js?v={site_version()}"></script>\n')
        with open(os.path.join(outdir, f"{name}.html"), "w") as f:
            f.write(render_page(f"Bash Stats — {title}", body, head))
    for name in sorted(os.listdir(LIVE_DIR)):
        if name.endswith((".css", ".js")):
            with open(os.path.join(LIVE_DIR, name), encoding="utf-8") as f:
                text = f.read()
            # The scripts load each other, so those links need the version too.
            text = re.sub(r'"(\./\w+\.js)"', rf'"\1?v={site_version()}"', text)
            with open(os.path.join(outdir, name), "w", encoding="utf-8") as f:
                f.write(text)
    data = {
        "minGames": MIN_RANKED_GAMES,
        "people": [n for n, p in people.items() if p[2]],
        "games": [{"name": n, "label": g[0]} for n, g in games.items()],
        "results": [[r["Game"].strip()] + [[n for n in team(r[side]) if people[n][2]]
                                           for side in ("Winning Team", "Losing Team")]
                    for r in rows],
        # Live results that are official now, so the live pages skip them.
        "official": [r["Live ID"].strip() for r in rows if (r.get("Live ID") or "").strip()],
    }
    with open(os.path.join(outdir, "liveData.json"), "w") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))


STYLE_CSS = """body { max-width: 900px; margin: 0 auto; padding: 1rem; }
nav.bash-nav ul { gap: 1.5rem; }
@media (max-width: 700px) {
  nav.bash-nav { flex-direction: column; align-items: flex-start; margin-bottom: 1rem; }
  nav.bash-nav ul { flex-wrap: wrap; gap: 0 1.25rem; margin: 0; }
  nav.bash-nav li { padding: 0; }
  nav.bash-nav li a { margin: 0; padding-inline: 0; }
  table td, table th { padding-inline: 0.5rem; }
}
#toConfirm:not(:empty) { border: 2px solid orange; border-radius: 0.5rem; padding: 0.75rem 1rem;
  margin-bottom: 1.5rem; }
#toConfirm p { margin-bottom: 0.5rem; }
#toConfirm .confirm-buttons { display: flex; gap: 0.75rem; margin-bottom: 0.75rem; }
#toConfirm button { margin: 0; padding: 0.5rem 1rem; }
tr.top3 td { background: var(--pico-mark-background-color); }
table td, table th { text-align: center; }
table td:first-child, table th:first-child { text-align: left; }
"""


# ---------------------------------------------------------------------------
# MAIN
# ---------------------------------------------------------------------------

def main():
    parser = argparse.ArgumentParser(description="Regenerate the Bash Stats site from data/.")
    parser.add_argument("--outdir", default="docs", help="Output directory (default: docs)")
    parser.add_argument("--check", action="store_true", help="Check the data without building")
    args = parser.parse_args()

    try:
        people = load_list(os.path.join(DATA_DIR, "people.csv"), "StatsAllTime.html")
        games = load_list(os.path.join(DATA_DIR, "game_types.csv"), ".html")
    except ValueError as e:
        sys.exit(str(e))
    rows = load_rows(os.path.join(DATA_DIR, "games.csv"))
    problems = find_problems(rows, people, games)
    if problems:
        sys.exit("Site not built. Fix these first:\n  " + "\n  ".join(problems))
    print(f"Data looks good: {len(rows)} games.")
    if args.check:
        return

    pg, person_total, game_person, person_years, game_years = compute_stats(rows, people)

    os.makedirs(args.outdir, exist_ok=True)

    slug_for_game = lambda g: games[g][:2]
    slug_for_person = lambda p: people[p][:2]

    print("Generating person pages...")
    for person in sorted(set(p for (p, g) in pg)):
        display, slug = slug_for_person(person)
        entries = [(g, w, l, pct(w, l)) for (p, g), (w, l) in pg.items() if p == person]
        entries.sort(key=lambda x: sort_key(x[0], x[1], x[2]))
        tot_w, tot_l = person_total[person]
        html = render_person_page(display, slug_for_game, entries, tot_w, tot_l, person_years[person])
        with open(os.path.join(args.outdir, slug), "w") as f:
            f.write(html)

    print("Generating game pages...")
    for game in sorted(game_person.keys()):
        display, slug = slug_for_game(game)
        entries = [(p2, w, l, pct(w, l)) for p2, (w, l) in game_person[game].items()]
        entries.sort(key=lambda x: sort_key(x[0], x[1], x[2]))
        html = render_game_page(display, slug_for_person, entries, game_years[game])
        with open(os.path.join(args.outdir, slug), "w") as f:
            f.write(html)

    print("Generating overall rankings page...")
    overall = [(p, w, l, pct(w, l)) for p, (w, l) in person_total.items()]
    overall.sort(key=lambda x: sort_key(x[0], x[1], x[2]))
    html = render_overall_page(slug_for_person, overall)
    with open(os.path.join(args.outdir, "bashStatsNames.html"), "w") as f:
        f.write(html)
    # GitHub Pages (and most web servers) serve index.html at the bare site
    # URL, so the overall rankings page is also written as the homepage.
    with open(os.path.join(args.outdir, "index.html"), "w") as f:
        f.write(html)

    print("Generating games/sports index page...")
    games_sorted = sorted(game_person.keys(), key=lambda g: slug_for_game(g)[0])
    html = render_sports_list_page(games_sorted, slug_for_game)
    with open(os.path.join(args.outdir, "bashGamesSportsList.html"), "w") as f:
        f.write(html)

    print("Generating raw all-games page...")
    html = render_all_games_page(rows)
    with open(os.path.join(args.outdir, "allGames.html"), "w") as f:
        f.write(html)

    print("Generating pictures page...")
    html = render_pictures_page()
    with open(os.path.join(args.outdir, "bashPictures.html"), "w") as f:
        f.write(html)

    print("Generating live entry pages...")
    write_live_pages(args.outdir, rows, people, games)

    with open(os.path.join(args.outdir, "style.css"), "w") as f:
        f.write(STYLE_CSS)

    print(f"\nDone. {len(os.listdir(args.outdir))} files written to '{args.outdir}/'.")
    print(f"Links point at: {BASE_URL}")
    print("Commit and push to publish.")


if __name__ == "__main__":
    main()