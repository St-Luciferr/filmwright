"""A plain sweep of paper, for looking at one character or thing."""
from clay import clay, mesh


def build(time):
    paper = clay("paper sweep", (0.62, 0.66, 0.70), 0.95, 0)
    line = [(-9, 0), (1.2, 0), (1.9, 0.12), (2.4, 0.5), (2.6, 1.1), (2.7, 6)]
    mesh("sweep", [(x, y, z) for y, z in line for x in (-9, 9)], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(line) - 1)], paper)
