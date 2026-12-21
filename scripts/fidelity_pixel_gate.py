"""Exact RGB per-page acceptance; caller must pin raster DPI and physical bounds."""
from PIL import ImageChops

# An RGB pixel changes if any channel differs by at least one 8-bit level.
COLOR_TOLERANCE_8BIT = 0


def changed_pixels(reference, actual):
    reference, actual = reference.convert("RGB"), actual.convert("RGB")
    total = reference.width * reference.height
    if total == 0 or reference.size != actual.size:
        return {"same_raster_size": False, "changed_pixels": None,
                "total_pixels": total, "strict_changed_pixels_pass": False}
    red, green, blue = ImageChops.difference(reference, actual).split()
    maximum_delta = ImageChops.lighter(ImageChops.lighter(red, green), blue)
    changed = sum(maximum_delta.histogram()[COLOR_TOLERANCE_8BIT + 1:])
    return {"same_raster_size": True, "changed_pixels": changed,
            "total_pixels": total, "changed_fraction": changed / total,
            "strict_changed_pixels_pass": changed * 10 < total}
