"""A plain sweep of paper to stand on, for a character who has no place of their own yet."""
from clay import clay, mesh


def build(time):
    paper = clay("paper sweep", (0.62, 0.66, 0.70), 0.95, 0)
    line = [(-9, 0), (1.6, 0), (2.4, 0.15), (3.0, 0.6), (3.2, 1.3), (3.3, 9)]
    mesh("sweep", [(x, y, z) for y, z in line for x in (-20, 20)], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(line) - 1)], paper)
