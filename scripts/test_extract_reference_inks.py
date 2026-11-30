"""Regression checks: python -B -m unittest discover -s scripts -p test_*.py."""

import unittest
from xml.etree import ElementTree as ET

import cv2
import numpy as np
import pymupdf
from PIL import Image, ImageDraw

from extract_reference_inks import REFERENCES, ROOT, extract_mask, svg_ink


class ReferenceInkTests(unittest.TestCase):
    def test_removes_paper_and_colored_printing(self):
        image = Image.new('RGB', (40, 40), '#e4dfd0')
        draw = ImageDraw.Draw(image)
        draw.rectangle((5, 5, 15, 15), fill='black')
        draw.rectangle((20, 20, 30, 30), fill='#8a1464')
        mask = extract_mask(image, (0, 0, 40, 40))
        self.assertLess(mask.shape[0], 50)
        self.assertLess(mask.shape[1], 50)

    def test_rejects_empty_or_clipped_illustrations(self):
        image = Image.new('RGB', (40, 40), 'white')
        with self.assertRaisesRegex(ValueError, 'no ink'):
            extract_mask(image, (0, 0, 40, 40))
        ImageDraw.Draw(image).rectangle((0, 0, 10, 10), fill='black')
        with self.assertRaisesRegex(ValueError, 'boundary'):
            extract_mask(image, (0, 0, 40, 40))

    def test_thin_outlines_survive_as_closed_contours(self):
        image = Image.new('RGB', (40, 40), 'white')
        ImageDraw.Draw(image).rectangle((5, 5, 34, 34), outline='black', width=1)
        mask = extract_mask(image, (0, 0, 40, 40))
        _, _, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
        self.assertEqual(len(stats), 2)
        data = svg_ink(mask, 'Test & title', 'A <thin> outline', 'test.png')
        root = ET.fromstring(data)
        self.assertEqual(root.findtext('{http://www.w3.org/2000/svg}title'), 'Test & title')
        self.assertEqual(len(root.findall('{http://www.w3.org/2000/svg}path')), 1)
        with pymupdf.open(stream=data.encode(), filetype='svg') as doc:
            pix = doc[0].get_pixmap(alpha=True)
        pixels = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 4)
        self.assertEqual(pixels[pix.height//2, pix.width//2, 3], 0)
        self.assertGreater(np.count_nonzero(pixels[:, :, 3]), 100)
        self.assertEqual(pixels[0, 0, 3], 0)

    def test_sources_exist_and_slugs_are_unique(self):
        self.assertEqual(len({entry[0] for entry in REFERENCES}), len(REFERENCES))
        for slug, filename, *_ in REFERENCES:
            with self.subTest(slug=slug):
                self.assertTrue((ROOT / 'references' / filename).is_file())


if __name__ == '__main__':
    unittest.main()