"""Interpolation for sculpt and pigment masks."""

import numpy as np


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(x, y, t):
    return x + (y - x) * t
