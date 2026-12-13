"""
Writes the made-up Journey exports the tests read:

  tests/fixtures/journey-sample.zip  three entries as Journey's JSON, two photos
  tests/fixtures/journey-sample.pdf  the same three entries printed as Journey prints them

Everything in them is invented. Run from the repository root:

  python3 scripts/make-journey-fixtures.py

Needs Pillow and ReportLab. The output is fixed for a given input, so the
files only change when this script does.
"""

import io
import json
import zipfile

from PIL import Image, ImageDraw
from reportlab.lib.pagesizes import letter
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

OUT = "tests/fixtures"
MS = 1000

# 2026-11-02 12:45, 2026-11-20 22:40 and 2026-12-01 07:35, India time (UTC+5:30).
ENTRIES = [
    {
        "id": "1793603700000-0a1b2c3d4e5f6a7b",
        "date_journal": 1793603700 * MS,
        "printed": ("Monday, November 2, 2026", "12:45 PM"),
        "text": "<p>Woke before the bell and walked to the lake.</p><p>The water was <em>very</em> still &amp; grey.</p>",
        "tags": ["morning", "lake"],
        "address": "Lakeside Road, Sample Town",
        "weather": {"degree_c": 18.4, "description": "Light mist", "place": "Sample Town", "icon": "fog", "id": 701},
        "photos": ["lake-one.jpg"],
        "favourite": True,
    },
    {
        "id": "1795194600000-1b2c3d4e5f6a7b8c",
        "date_journal": 1795194600 * MS,
        "printed": ("Friday, November 20, 2026", "10:40 PM"),
        "text": "<p>Three things from today:</p><ol><li>Finished the long chapter</li><li>Called home</li><li>Cooked kichri for six</li></ol>",
        "tags": ["gratitude"],
        "address": "",
        "weather": {"degree_c": 1.7976931348623157e308, "description": "", "place": "", "icon": "", "id": 0},
        "photos": [],
        "favourite": False,
    },
    {
        "id": "1796090700000-2c3d4e5f6a7b8c9d",
        "date_journal": 1796090700 * MS,
        "printed": ("Tuesday, December 1, 2026", "7:35 AM"),
        "text": "<p>Garden after the rain.</p>",
        "tags": ["garden", "rain"],
        "address": "",
        "weather": {"degree_c": 21.0, "description": "Broken clouds", "place": "Hill Station", "icon": "cloud", "id": 803},
        "photos": ["garden-a.jpeg", "garden-b.jpg"],
        "favourite": False,
    },
]


def photo(name: str, size=(1600, 1200)) -> bytes:
    """A gradient with a label: big enough that the app makes a smaller copy."""
    w, h = size
    img = Image.new("RGB", size)
    seed = sum(map(ord, name))
    px = img.load()
    for y in range(0, h, 4):
        for x in range(0, w, 4):
            c = ((x * 255 // w + seed) % 256, (y * 255 // h) % 256, (seed * 7) % 256)
            for dy in range(4):
                for dx in range(4):
                    px[x + dx, y + dy] = c
    d = ImageDraw.Draw(img)
    d.rectangle([w // 3, h // 3, 2 * w // 3, 2 * h // 3], outline=(255, 255, 255), width=12)
    d.text((w // 3 + 30, h // 3 + 30), name, fill=(255, 255, 255))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=70)
    return out.getvalue()


PHOTOS = {
    "lake-one.jpg": photo("lake-one.jpg"),
    "garden-a.jpeg": photo("garden-a.jpeg", (1200, 1600)),
    "garden-b.jpg": photo("garden-b.jpg"),
}


def entry_json(e):
    return {
        "text": e["text"],
        "preview_text": "",
        "id": e["id"],
        "date_journal": e["date_journal"],
        "date_modified": e["date_journal"] + 60 * MS,
        "timezone": "Asia/Kolkata",
        "lat": 1.7976931348623157e308,
        "lon": 1.7976931348623157e308,
        "address": e["address"],
        "weather": e["weather"],
        "tags": e["tags"],
        "photos": e["photos"],
        "favourite": e["favourite"],
        "folder": "",
        "mood": 0,
        "sentiment": 0,
        "music_title": "",
        "music_artist": "",
        "label": "",
        "type": "html",
    }


def write_zip():
    with zipfile.ZipFile(f"{OUT}/journey-sample.zip", "w", zipfile.ZIP_DEFLATED) as z:
        for e in ENTRIES:
            info = zipfile.ZipInfo(f"{e['id']}.json", date_time=(2026, 12, 13, 0, 0, 0))
            z.writestr(info, json.dumps(entry_json(e), indent=1))
        for name, data in PHOTOS.items():
            z.writestr(zipfile.ZipInfo(name, date_time=(2026, 12, 13, 0, 0, 0)), data)


def body_lines(e):
    if e["id"].startswith("1793"):
        return [[("Woke before the bell and walked to the lake.", 0)], [("The water was very still & grey.", 0)]]
    if e["id"].startswith("1795"):
        return [[("Three things from today:", 0)], [("1. Finished the long chapter", 5), ("2. Called home", 5), ("3. Cooked kichri for six", 5)]]
    return [[("Garden after the rain.", 0)]]


def write_pdf():
    icon = Image.new("RGBA", (64, 64), (200, 200, 200, 255))
    c = canvas.Canvas(f"{OUT}/journey-sample.pdf", pagesize=letter, invariant=1)
    # Journey prints the newest entry first.
    for e in reversed(ENTRIES):
        date, time = e["printed"]
        c.setFont("Helvetica", 10)
        c.drawString(43, 722, date)
        c.drawRightString(572, 722, time)
        w = e["weather"]
        if e["address"] or w["place"]:
            c.drawString(43, 700, e["address"] or w["place"])
            if w["degree_c"] < 1e300:
                c.drawRightString(572, 700, f"{round(w['degree_c'])}°C")
                c.drawImage(ImageReader(icon), 533, 697, 16, 16, mask="auto")
        y = 670
        c.setFont("Helvetica", 12)
        for para in body_lines(e):
            for text, indent in para:
                c.drawString(43 + indent, y, text)
                y -= 18
            y -= 12
        photos = e["photos"]
        if len(photos) > 1:
            # The tags close the text; a second photo runs over to a page of its own.
            c.setFont("Helvetica", 10)
            c.drawString(43, y, " ".join("#" + t for t in e["tags"]))
            c.drawImage(ImageReader(io.BytesIO(PHOTOS[photos[0]])), 128, 120, 300, 400)
            c.showPage()
            c.drawImage(ImageReader(io.BytesIO(PHOTOS[photos[1]])), 128, 256, 360, 270)
        else:
            c.setFont("Helvetica", 10)
            c.drawString(43, y, " ".join("#" + t for t in e["tags"]))
            for name in photos:
                c.drawImage(ImageReader(io.BytesIO(PHOTOS[name])), 43, 200, 360, 270)
        c.showPage()
    c.save()


if __name__ == "__main__":
    write_zip()
    write_pdf()
