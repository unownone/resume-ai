import unittest

from PIL import Image
from fidelity_pixel_gate import changed_pixels


class ExactPixelGateTests(unittest.TestCase):
    def test_threshold_is_strict_and_counts_pixel_not_channels(self):
        baseline = Image.new("RGB", (1000, 1), "white")
        for count, passes in ((0, True), (99, True), (100, False), (101, False)):
            with self.subTest(changed=count):
                other = baseline.copy()
                for i in range(count):
                    other.putpixel((i, 0), (254, 254, 254))
                result = changed_pixels(baseline, other)
                self.assertEqual(result["changed_pixels"], count)
                self.assertEqual(result["strict_changed_pixels_pass"], passes)

    def test_other_sizes_and_empty_pages_are_rejected(self):
        self.assertFalse(changed_pixels(Image.new("RGB", (2, 1)),
                                       Image.new("RGB", (1, 1)))["strict_changed_pixels_pass"])
        blank = Image.new("RGB", (0, 0))
        self.assertFalse(changed_pixels(blank, blank)["strict_changed_pixels_pass"])

    def test_a_bad_page_is_not_averaged_away(self):
        source = Image.new("RGB", (100, 1), "white")
        bad = source.copy()
        for i in range(10):
            bad.putpixel((i, 0), (255, 254, 255))
        by_page = [changed_pixels(source, page) for page in (source, bad)]
        self.assertFalse(all(item["strict_changed_pixels_pass"] for item in by_page))
