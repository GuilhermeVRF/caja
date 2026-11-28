"""Render the Cajá PWA icons (PNG) with Pillow."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

PUBLIC_DIR = Path(__file__).resolve().parent.parent / "public"
CREAM = (255, 248, 236, 255)
CAJA = (245, 184, 0, 255)
ORANGE = (240, 127, 26, 255)
LEAF = (46, 139, 87, 255)
STEM = (107, 74, 43, 255)
HIGHLIGHT = (255, 243, 196, 200)
SUPERSAMPLE = 4


def main() -> None:
    """Write the regular, maskable and Apple touch icons."""
    render(512, scale=0.86, rounded=True).save(PUBLIC_DIR / "icon-512.png")
    render(192, scale=0.86, rounded=True).save(PUBLIC_DIR / "icon-192.png")
    render(512, scale=0.62, rounded=False).save(PUBLIC_DIR / "icon-maskable-512.png")
    render(180, scale=0.78, rounded=False).convert("RGB").save(PUBLIC_DIR / "apple-touch-icon.png")


def render(size: int, scale: float, rounded: bool) -> Image.Image:
    """Draw the fruit centred on a cream tile; ``scale`` keeps maskable art in the safe zone."""
    canvas_size = size * SUPERSAMPLE
    image = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    radius = int(canvas_size * 0.22) if rounded else 0
    draw.rounded_rectangle((0, 0, canvas_size - 1, canvas_size - 1), radius=radius, fill=CREAM)

    unit = canvas_size * scale / 64
    offset = (canvas_size - 64 * unit) / 2

    def point(x: float, y: float) -> tuple[float, float]:
        return offset + x * unit, offset + y * unit

    draw.line([point(32, 18), point(30, 12), point(27, 8)], fill=STEM, width=int(3 * unit), joint="curve")
    image.alpha_composite(_leaf(canvas_size, point, unit))
    draw.ellipse([point(15, 17), point(49, 59)], fill=CAJA)

    blush = Image.new("RGBA", image.size, ORANGE[:3] + (0,))
    ImageDraw.Draw(blush).ellipse([point(28, 32), point(54, 62)], fill=ORANGE)
    blush = blush.filter(ImageFilter.GaussianBlur(7 * unit))
    fruit_mask = Image.new("L", image.size, 0)
    ImageDraw.Draw(fruit_mask).ellipse([point(15, 17), point(49, 59)], fill=255)
    blush_alpha = Image.eval(blush.getchannel("A"), lambda value: value * 0.55)
    blush.putalpha(Image.composite(blush_alpha, Image.new("L", image.size, 0), fruit_mask))
    image.alpha_composite(blush)

    draw = ImageDraw.Draw(image)
    draw.ellipse([point(21, 23), point(28, 36)], fill=HIGHLIGHT)
    return image.resize((size, size), Image.LANCZOS)


def _leaf(canvas_size: int, point, unit: float) -> Image.Image:
    """Draw a rotated elliptical leaf attached to the stem."""
    layer = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    leaf_draw = ImageDraw.Draw(layer)
    centre_x, centre_y = point(41, 12)
    half_length, half_width = 11 * unit, 4.5 * unit
    leaf_draw.ellipse(
        (centre_x - half_length, centre_y - half_width, centre_x + half_length, centre_y + half_width), fill=LEAF
    )
    return layer.rotate(18, center=(centre_x, centre_y), resample=Image.BICUBIC)


if __name__ == "__main__":
    main()
