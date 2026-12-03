from itertools import combinations
from math import cos, pi, sin
from pathlib import Path

from PIL import Image, ImageDraw


SIZE = 128
SUPERSAMPLE = 4
OUTPUT_DIR = Path(__file__).resolve().parents[1] / 'src' / 'assets' / 'decals'


def scale_coordinates(coordinates):
    return tuple(value * SUPERSAMPLE for value in coordinates)


class SupersampledDraw:
    def __init__(self, image):
        self.draw = ImageDraw.Draw(image)

    def line(self, points, fill, width=1, joint=None):
        self.draw.line([scale_coordinates(point) for point in points],
                       fill=fill, width=width * SUPERSAMPLE, joint=joint)

    def polygon(self, points, fill, outline=None, width=1):
        self.draw.polygon([scale_coordinates(point) for point in points],
                          fill=fill, outline=outline, width=width * SUPERSAMPLE)

    def ellipse(self, bounds, fill, outline=None, width=1):
        self.draw.ellipse(scale_coordinates(bounds), fill=fill, outline=outline,
                          width=width * SUPERSAMPLE)

    def arc(self, bounds, start, end, fill, width=1):
        self.draw.arc(scale_coordinates(bounds), start, end, fill=fill,
                      width=width * SUPERSAMPLE)

    def rounded_rectangle(self, bounds, radius, fill, outline, width=1):
        self.draw.rounded_rectangle(scale_coordinates(bounds), radius=radius * SUPERSAMPLE,
                                    fill=fill, outline=outline, width=width * SUPERSAMPLE)


def downsample(image):
    fills = sorted(color[:3] for _, color in image.getcolors() if color[3] == 255)
    edge_colors = [tuple(round((start * (4 - step) + end * step) / 4)
                         for start, end in zip(first, second))
                   for first, second in combinations(fills, 2) for step in range(1, 4)]
    palette = Image.new('P', (1, 1))
    palette.putpalette([channel for color in fills + edge_colors for channel in color])
    resized = image.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
    rgb = resized.convert('RGB').quantize(palette=palette, dither=Image.Dither.NONE).convert('RGB')
    rgb.putalpha(resized.getchannel('A'))
    return rgb


def draw_crack(draw):
    dark, rim, light = '#42362e', '#806b59', '#a68d72'
    trunks = (
        [(63, 63), (55, 51), (49, 48), (44, 31), (34, 20)],
        [(63, 63), (69, 49), (66, 36), (76, 17)],
        [(63, 63), (78, 56), (91, 57), (107, 42), (114, 41)],
        [(63, 63), (73, 72), (89, 73), (99, 88), (112, 94)],
        [(63, 63), (61, 77), (67, 92), (62, 110)],
        [(63, 63), (50, 68), (38, 63), (24, 73), (13, 72)],
    )
    branches = (
        [(49, 48), (35, 46), (28, 37)], [(44, 31), (49, 24), (47, 15)],
        [(69, 49), (79, 43), (84, 32)], [(91, 57), (101, 63), (111, 61)],
        [(89, 73), (96, 70), (107, 74)], [(67, 92), (78, 100), (79, 109)],
        [(61, 77), (50, 85), (47, 98)], [(38, 63), (28, 54), (18, 55)],
        [(50, 68), (39, 82), (30, 84)],
    )
    for trunk in trunks:
        draw.line(trunk, fill=rim, width=6, joint='curve')
    for branch in branches:
        draw.line(branch, fill=rim, width=3)
    for trunk in trunks:
        draw.line(trunk, fill=dark, width=3, joint='curve')
    for branch in branches:
        draw.line(branch, fill=dark, width=1)
    draw.polygon([(53, 57), (60, 57), (65, 51), (71, 59), (69, 66),
                  (73, 71), (62, 76), (57, 70), (51, 67)], fill=dark)
    draw.line([(51, 67), (57, 71), (62, 76), (69, 72)], fill=light, width=2)


def draw_crater(draw):
    dark, earth, dust = '#514138', '#80654e', '#b59877'
    draw.polygon([(26, 51), (36, 46), (33, 35), (46, 37), (48, 25), (57, 30),
                  (65, 20), (71, 31), (83, 27), (83, 37), (95, 36), (92, 48),
                  (102, 54), (96, 63), (101, 71), (93, 76), (96, 90), (84, 87),
                  (80, 101), (71, 96), (61, 106), (55, 97), (45, 101), (44, 91),
                  (31, 90), (36, 79), (25, 73), (32, 65), (27, 59), (33, 55)], fill=dust)
    draw.polygon([(38, 48), (49, 40), (61, 35), (74, 38), (86, 45), (92, 56),
                  (91, 70), (86, 82), (76, 88), (66, 94), (54, 92), (44, 85),
                  (36, 75), (34, 62)], fill=earth)
    draw.polygon([(44, 54), (53, 47), (62, 43), (73, 45), (83, 53), (86, 63),
                  (83, 74), (74, 81), (64, 86), (54, 83), (45, 77), (41, 67)], fill=dark)
    rocks = (
        (24, 19, 9, 7), (85, 13, 10, 7), (105, 45, 9, 7),
        (104, 88, 10, 8), (67, 111, 10, 6), (15, 87, 9, 7),
    )
    for left, top, width, height in rocks:
        draw.polygon([(left, top + height - 2), (left + 2, top + 1),
                      (left + width - 3, top), (left + width, top + height // 2),
                      (left + width - 2, top + height), (left + 3, top + height)], fill=earth)
        draw.line([(left + 2, top + 1), (left + width - 3, top),
                   (left + width, top + height // 2)], fill=dust)


def draw_nest(draw):
    shadow, straw, pale = '#64503e', '#a4865e', '#dbcaab'
    draw.ellipse((16, 24, 111, 103), fill=shadow)
    draw.ellipse((22, 28, 105, 94), fill=straw)
    draw.ellipse((35, 39, 92, 87), fill=shadow)

    for index in range(20):
        angle = index * 2 * pi / 20
        outer_x = 63 + (47 + index % 3) * cos(angle)
        outer_y = 63 + (37 + index % 3) * sin(angle)
        bend_x = 63 + 41 * cos(angle + 0.22)
        bend_y = 63 + 34 * sin(angle + 0.22)
        inner_x = 63 + 31 * cos(angle + 0.43)
        inner_y = 63 + 26 * sin(angle + 0.43)
        draw.line([(round(outer_x), round(outer_y)), (round(bend_x), round(bend_y)),
                   (round(inner_x), round(inner_y))],
                  fill=pale if index % 3 == 0 else straw, width=2 if index % 3 == 0 else 3)

    eggs = (
        [(48, 48), (53, 47), (58, 50), (61, 56), (62, 63), (58, 68),
         (51, 69), (46, 65), (44, 60), (45, 54)],
        [(73, 45), (78, 47), (82, 53), (83, 59), (80, 64), (74, 65),
         (68, 63), (65, 58), (66, 53), (69, 48)],
        [(62, 61), (67, 62), (72, 66), (74, 72), (72, 78), (66, 81),
         (59, 80), (55, 76), (54, 71), (57, 65)],
    )
    for egg in eggs:
        draw.polygon(egg, fill=pale, outline=shadow, width=1)
        draw.line(egg[3:8], fill=straw, width=2, joint='curve')


def draw_anchor(draw):
    brass, navy = '#c7a462', '#223746'
    for start in range(18, 360, 60):
        draw.arc((12, 12, 115, 115), start, start + 41, fill=navy, width=8)
        draw.arc((14, 14, 113, 113), start, start + 41, fill=brass, width=4)

    draw.arc((35, 45, 92, 96), 0, 180, fill=navy, width=11)
    draw.arc((38, 48, 89, 93), 0, 180, fill=brass, width=5)
    draw.polygon([(40, 63), (27, 80), (51, 77)], fill=brass, outline=navy, width=2)
    draw.polygon([(87, 63), (100, 80), (76, 77)], fill=brass, outline=navy, width=2)
    draw.rounded_rectangle((57, 43, 70, 95), radius=5, fill=brass, outline=navy, width=2)
    draw.rounded_rectangle((45, 49, 82, 59), radius=4, fill=brass, outline=navy, width=2)
    draw.ellipse((52, 27, 75, 49), fill=brass, outline=navy, width=2)
    draw.ellipse((59, 34, 68, 42), fill=(0, 0, 0, 0), outline=navy, width=2)


def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    render_size = SIZE * SUPERSAMPLE
    for name, draw_decal in (
        ('crack', draw_crack), ('crater', draw_crater),
        ('nest', draw_nest), ('anchor', draw_anchor),
    ):
        image = Image.new('RGBA', (render_size, render_size))
        draw_decal(SupersampledDraw(image))
        image = downsample(image)
        image.save(OUTPUT_DIR / f'decal-{name}.png', optimize=True)


if __name__ == '__main__':
    main()
