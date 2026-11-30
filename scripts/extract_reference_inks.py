"""Extract reference illustrations (Pillow, NumPy, OpenCV).

Run before generate_card_samples.py. Coordinates refer to the full 1640x2360
reference canvas, not the trimmed card. Never copies paper, labels or rarity.
"""

from html import escape
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'docs' / 'muestras-cartas' / 'tintas'
# Explicit crops keep the frame, king and lettering out of the extracted ink.
REFERENCES = (
    ('jugador-n12', 'imagen-20250831-093654-1302c687_1073.png',
     (665, 825, 995, 1345), 'Jugador nº12',
     'Árbitro de espaldas levantando un panel de cambio con el número 12.'),
    ('super-capitan', 'imagen-20250829-155052-55224915_2420.png',
     (620, 795, 1045, 1340), 'Super-Capitán',
     'Brazalete de capitán con emblema y cintas al viento.'),
    ('cheque-misterioso', 'imagen-20250829-161427-171ea3f9_3344.png',
     (600, 875, 1065, 1350), 'Cheque Misterioso',
     'Cheque inclinado con firma, dado y sombra.'),
    ('alineacion-congelada', 'imagen-20250829-213136-a8cd240f_4139.png',
     (645, 915, 1050, 1290), 'Alineación Congelada',
     'Bloque de hielo con una alineación de fútbol en su interior.'),
    ('jugador-prohibido', 'imagen-20250910-211218-6899ad26_0286.png',
     (605, 875, 1055, 1330), 'Jugador Prohibido',
     'Jugador reclinado en un asiento, con gafas y gorra.'),
    ('carta-espejo', 'imagen-20261129-181920-05fa36ae_6481.png',
     (635, 820, 1030, 1320), 'Carta Espejo',
     'Dos futbolistas superpuestos corriendo en direcciones opuestas.'),
    ('tragaperras', 'imagen-20261129-191343-0765f8c0_0423.png',
     (595, 940, 1050, 1270), 'Tragaperras',
     'Máquina de jackpot con palanca, dos reyes y una fruta en los rodillos.'),
    ('sobre-trucado', 'imagen-20261129-201654-6114de55_3571.png',
     (635, 865, 995, 1350), 'Sobre trucado',
     'Sobre de cromos inclinado con estrella y el rótulo Munchinking League Cards.'),
)


def extract_mask(image, box):
    """Keep neutral dark ink, with holes intact and without colored printing."""
    crop = image.convert('RGB').crop(box)
    # Trace at 4x: a one-pixel outline otherwise degenerates into a zero-area
    # contour, producing dashed limbs and missing details after SVG rendering.
    crop = crop.resize((crop.width*4, crop.height*4), Image.Resampling.LANCZOS)
    rgb = np.asarray(crop).astype(np.int16)
    dark = rgb.max(axis=2) < 160
    neutral = rgb.max(axis=2) - rgb.min(axis=2) < 50
    mask = ((dark & neutral) * 255).astype(np.uint8)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    for label in range(1, count):
        if stats[label, cv2.CC_STAT_AREA] < 3*16:
            mask[labels == label] = 0
    ys, xs = np.nonzero(mask)
    if not len(xs):
        raise ValueError('Reference crop contains no ink')
    if xs.min() == 0 or ys.min() == 0 or xs.max() == mask.shape[1]-1 or ys.max() == mask.shape[0]-1:
        raise ValueError('Reference ink touches crop boundary; expand the crop')
    return mask[ys.min():ys.max()+1, xs.min():xs.max()+1]


def svg_ink(mask, title, description, source):
    """Trace every contour and counter into one transparent even-odd path."""
    height, width = mask.shape
    scale = min(360 / width, 380 / height)
    dx, dy = (400-width*scale)/2, (420-height*scale)/2
    contours, _ = cv2.findContours(mask, cv2.RETR_TREE, cv2.CHAIN_APPROX_SIMPLE)
    paths = []
    for contour in contours:
        # A quarter output pixel preserves the thin lines and small lettering.
        points = cv2.approxPolyDP(contour, 0.25/scale, True).reshape(-1, 2)
        if len(points) < 3:
            continue
        points = [(x*scale+dx, y*scale+dy) for x, y in points]
        paths.append('M' + ' L'.join(f'{x:.2f},{y:.2f}' for x, y in points) + ' Z')
    if not paths:
        raise ValueError('Reference contains no closed contours')
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 420">\n'
            f'  <title>{escape(title)}</title>\n'
            f'  <desc>{escape(description)}</desc>\n'
            f'  <metadata>Source: references/{escape(source)}</metadata>\n'
            f'  <path fill="#000000" fill-rule="evenodd" d="{" ".join(paths)}"/>\n'
            '</svg>\n')


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for slug, filename, box, title, description in REFERENCES:
        with Image.open(ROOT / 'references' / filename) as image:
            if image.size != (1640, 2360):
                raise ValueError(f'{filename}: unexpected reference size {image.size}')
            mask = extract_mask(image, box)
        data = svg_ink(mask, title, description, filename)
        (OUT / f'{slug}.svg').write_text(data, encoding='utf-8', newline='\n')
        print(f'{slug}: {mask.shape[1]}x{mask.shape[0]}, {len(data)} SVG characters')


if __name__ == '__main__':
    main()