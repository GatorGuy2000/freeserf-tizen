#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Draw the original Serf City Mobile pixel castle with no external assets."""

from pathlib import Path
import struct
import zlib

OUTPUT = Path(__file__).resolve().parents[1] / "web" / "icons"
GRID = 48


def draw(maskable):
    background = (46, 73, 57)
    canvas = [[background] * GRID for _ in range(GRID)]

    def rectangle(x, y, w, h, color):
        for row in canvas[y:y + h]:
            row[x:x + w] = [color] * w

    dark = (39, 48, 39)
    shadow = (104, 90, 73)
    stone = (190, 163, 118)
    light = (224, 196, 141)
    wood = (128, 77, 51)
    if not maskable:
        rectangle(2, 2, 44, 44, (64, 92, 68))

    rectangle(11, 34, 26, 3, dark)
    rectangle(10, 22, 28, 13, dark)
    rectangle(11, 23, 26, 11, stone)
    rectangle(13, 29, 23, 1, shadow)
    rectangle(14, 25, 9, 1, light)
    for x in (11, 29):
        rectangle(x, 17, 8, 15, dark)
        rectangle(x + 1, 18, 6, 13, shadow)
        rectangle(x + 1, 18, 4, 12, stone)
        for offset in (0, 5):
            rectangle(x + offset, 15, 3, 4, dark)
            rectangle(x + offset + 1, 16, 2, 2, light)
        rectangle(x + 3, 21, 2, 4, dark)
    rectangle(19, 14, 10, 15, dark)
    rectangle(20, 15, 8, 13, stone)
    rectangle(20, 15, 8, 3, light)
    rectangle(23, 19, 2, 5, dark)
    rectangle(23, 9, 1, 6, light)
    rectangle(24, 9, 6, 3, (171, 97, 63))
    rectangle(21, 29, 6, 5, dark)
    rectangle(22, 28, 4, 2, dark)
    rectangle(23, 30, 3, 4, wood)
    return canvas


def chunk(kind, data):
    return (struct.pack(">I", len(data)) + kind + data
            + struct.pack(">I", zlib.crc32(kind + data)))


def save(name, size, maskable=False):
    canvas = draw(maskable)
    rows = bytes(component for y in range(size) for component in (
        0, *(component for x in range(size) for component in canvas[y * GRID // size][x * GRID // size]),
    ))
    header = struct.pack(">2I5B", size, size, 8, 2, 0, 0, 0)
    (OUTPUT / name).write_bytes(b"\x89PNG\r\n\x1a\n" +
        chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for name, size in (("apple-touch.png", 180), ("icon-192.png", 192),
                       ("icon-512.png", 512), ("favicon.png", 32)):
        save(name, size)
    save("maskable-512.png", 512, maskable=True)
