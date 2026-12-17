"""Export public Telegram channel previews without API credentials."""
import argparse
import csv
import json
import re
import sys
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urljoin
from urllib.request import Request, urlopen

from bs4 import BeautifulSoup


def channel_name(value):
    match = re.fullmatch(r"(?:https?://t\.me/(?:s/)?)?@?([A-Za-z][A-Za-z0-9_]{3,31})/?", value.strip())
    if not match:
        raise argparse.ArgumentTypeError("Укажите @channel или https://t.me/channel")
    return match.group(1)


def parse_page(html, channel):
    soup = BeautifulSoup(html, "html.parser")
    posts = []
    for message in soup.select(".tgme_widget_message[data-post]"):
        key = message["data-post"]
        if not re.fullmatch(re.escape(channel) + r"/\d+", key):
            continue
        body = message.select_one(".tgme_widget_message_text")
        links = list(dict.fromkeys(urljoin("https://t.me", a["href"]) for a in body.select("a[href]"))) if body else []
        if body:
            for br in body.select("br"):
                br.replace_with("\n")
        date = message.select_one(".tgme_widget_message_date time[datetime]")
        views = message.select_one(".tgme_widget_message_views")
        media = []
        for photo in message.select(".tgme_widget_message_photo_wrap[style]"):
            match = re.search(r"url\(['\"]?(.*?)['\"]?\)", photo["style"])
            if match:
                media.append({"type": "photo", "url": urljoin("https://t.me", match.group(1))})
        for element in message.select("video[src], video source[src], audio[src], audio source[src]"):
            kind = "audio" if element.name == "audio" or element.find_parent("audio") else "video"
            media.append({"type": kind, "url": urljoin("https://t.me", element["src"])})
        posts.append({
            "id": int(key.rsplit("/", 1)[1]), "channel": channel,
            "url": "https://t.me/" + key,
            "date": date["datetime"] if date else None,
            "text": body.get_text().strip() if body else "",
            "views": views.get_text(strip=True) if views else None,
            "links": links, "media": media,
        })
    previous = soup.select_one('link[rel="prev"][href]')
    cursor = re.search(r"[?&]before=(\d+)", previous["href"]) if previous else None
    return posts, int(cursor.group(1)) if cursor else None


def fetch(url):
    for attempt in range(4):
        try:
            request = Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; PublicChannelExporter/1.0)"})
            with urlopen(request, timeout=30) as response:
                return response.read().decode("utf-8")
        except HTTPError as error:
            if error.code not in (429, 500, 502, 503, 504) or attempt == 3:
                raise
            retry = error.headers.get("Retry-After", "")
            time.sleep(min(int(retry), 300) if retry.isdigit() else 2 ** (attempt + 1))
        except (URLError, TimeoutError):
            if attempt == 3:
                raise
            time.sleep(2 ** (attempt + 1))


def export(posts, output):
    output.mkdir(parents=True, exist_ok=True)
    (output / "posts.json").write_text(json.dumps(posts, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    fields = ["id", "channel", "url", "date", "text", "views", "links", "media"]
    with (output / "posts.csv").open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        for post in posts:
            row = dict(post)
            for key in ("links", "media"):
                row[key] = json.dumps(row[key], ensure_ascii=False)
            # Keep channel text from becoming an Excel formula.
            for key in ("text", "views"):
                if row[key] and row[key].lstrip().startswith(("=", "+", "-", "@")):
                    row[key] = "'" + row[key]
            writer.writerow(row)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("channel", nargs="?", type=channel_name, default="sandbox_ru")
    parser.add_argument("--limit", type=int, default=100, help="Maximum posts; 0 = all accessible posts")
    parser.add_argument("--delay", type=float, default=1.5, help="Seconds between pages")
    parser.add_argument("--output", type=Path, default=Path("telegram-export"))
    parser.add_argument("--html", type=Path, help="Parse one saved preview page offline")
    args = parser.parse_args()
    if args.limit < 0 or args.delay < 0:
        parser.error("--limit and --delay must be nonnegative")
    posts, cursor, visited = {}, None, set()
    try:
        while True:
            url = f"https://t.me/s/{args.channel}"
            if cursor is not None:
                url += "?" + urlencode({"before": cursor})
            html = args.html.read_text(encoding="utf-8") if args.html else fetch(url)
            page, next_cursor = parse_page(html, args.channel)
            if not page and not posts:
                raise RuntimeError("Нет публичных постов: канал недоступен или Telegram изменил разметку")
            for post in page:
                posts.setdefault(post["id"], post)
            print(f"Получено постов: {len(posts)}", file=sys.stderr)
            if args.html or (args.limit and len(posts) >= args.limit) or not page or next_cursor is None:
                break
            if next_cursor in visited or (cursor is not None and next_cursor >= cursor):
                break
            visited.add(next_cursor)
            cursor = next_cursor
            time.sleep(args.delay)
    except (HTTPError, URLError, TimeoutError, OSError, RuntimeError) as error:
        if posts:
            export(sorted(posts.values(), key=lambda p: p["id"], reverse=True)[:args.limit or None], args.output)
            print("Частичная выгрузка сохранена.", file=sys.stderr)
        print(f"Ошибка: {error}", file=sys.stderr)
        return 1
    result = sorted(posts.values(), key=lambda p: p["id"], reverse=True)[:args.limit or None]
    export(result, args.output)
    print(f"Сохранено {len(result)} постов в {args.output.resolve()}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
