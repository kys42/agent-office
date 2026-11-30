"""Optimize synthetic renderer screenshots from capture-showcase.mjs for the static exhibits."""
from pathlib import Path
from PIL import Image

output = Path("website/assets/showcase")
output.mkdir(exist_ok=True)
for lang in ("en", "ko"):
    for name in ("flag", "row", "tiny", "pet", "chat", "reply", "terminal", "release"):
        image = Image.open(f".local/showcase/{name}-{lang}.png").convert("RGBA")
        if name in ("flag", "row", "tiny", "pet"):
            left, top, right, bottom = image.getchannel("A").getbbox()
            if name != "pet":
                left, right = 0, image.width
            image = image.crop((left, top, right, bottom))
        if name in ("chat", "reply"):
            paper = Image.new("RGBA", image.size, "#f3eee6")
            paper.alpha_composite(image)
            image = paper.convert("RGB")
        image.thumbnail((1840, 1400), Image.Resampling.LANCZOS)
        image.save(output / f"{name}-{lang}.webp", quality=89, method=6)
    for name, original in (("search", "palette"), ("lounge", "lounge")):
        image = Image.open(f"docs/images/{lang}/{original}.png")
        image.thumbnail((1100, 920), Image.Resampling.LANCZOS)
        image.save(output / f"{name}-{lang}.webp", quality=85, method=6)
for color in ("original", "mint", "lavender", "butter"):
    suffix = "" if color == "original" else "-"+color
    Image.open(f"public/sprites/devcat{suffix}.png").crop((0, 0, 32, 32)).save(output / f"cat-{color}.png")
