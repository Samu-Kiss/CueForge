"""Checks the shim against a literal port of NATTEN 0.14's CPU index formulas."""
import torch
from cueforge_analysis.natten_shim import natten1dqkrpb, natten1dav, natten2dqkrpb, natten2dav


def window_start(index, length, k, nh, d):
  if d <= 1:
    return max(index - nh, 0) + (index + nh >= length) * (length - index - nh - 1)
  ni = index - nh * d
  if ni < 0:
    return index % d
  if index + nh * d >= length:
    imodd = index % d
    a = (length // d) * d
    b = length - a
    if imodd < b:
      return length - b + imodd - 2 * nh * d
    return a + imodd - k * d
  return ni


def pb_start(index, length, k, nh, d):
  if d <= 1:
    return nh + (index < nh) * (nh - index) + (index + nh >= length) * (length - index - 1 - nh)
  if index - nh * d < 0:
    return k - 1 - (index // d)
  if index + nh * d >= length:
    return (length - index - 1) // d
  return nh


def ref_1d(q, kk, rpb, k, d):
  B, H, L, D = q.shape
  nh = k // 2
  out = torch.zeros(B, H, L, k)
  for i in range(L):
    ws, pb = window_start(i, L, k, nh, d), pb_start(i, L, k, nh, d)
    for ki in range(k):
      out[:, :, i, ki] = (q[:, :, i] * kk[:, :, ws + ki * d]).sum(-1) + rpb[:, pb + ki]
  return out


def test_1d_matches_natten_indexing():
  torch.manual_seed(0)
  for L, k, d in [(20, 5, 1), (37, 5, 3), (64, 5, 8), (41, 5, 7), (30, 3, 2)]:
    q, kk, v = torch.randn(2, 2, L, 4), torch.randn(2, 2, L, 4), torch.randn(2, 2, L, 4)
    rpb = torch.randn(2, 2 * k - 1)
    assert torch.allclose(natten1dqkrpb(q, kk, rpb, k, d), ref_1d(q, kk, rpb, k, d), atol=1e-5), (L, k, d)
    attn = torch.softmax(natten1dqkrpb(q, kk, rpb, k, d), -1)
    nh = k // 2
    ref = torch.zeros_like(v)
    for i in range(L):
      ws = window_start(i, L, k, nh, d)
      for ki in range(k):
        ref[:, :, i] += attn[:, :, i, ki, None] * v[:, :, ws + ki * d]
    assert torch.allclose(natten1dav(attn, v, k, d), ref, atol=1e-5)


def test_2d_is_separable_1d():
  torch.manual_seed(1)
  X, Y, k, d = 11, 23, 5, 2  # NATTEN needs each side >= kernel * dilation
  q, kk, v = torch.randn(1, 2, X, Y, 3), torch.randn(1, 2, X, Y, 3), torch.randn(1, 2, X, Y, 3)
  rpb = torch.randn(2, 2 * k - 1, 2 * k - 1)
  s = natten2dqkrpb(q, kk, rpb, k, d)
  nh = k // 2
  for x in range(X):
    for y in range(Y):
      wx, px = window_start(x, X, k, nh, d), pb_start(x, X, k, nh, d)
      wy, py = window_start(y, Y, k, nh, d), pb_start(y, Y, k, nh, d)
      for a in range(k):
        for b in range(k):
          expect = (q[:, :, x, y] * kk[:, :, wx + a * d, wy + b * d]).sum(-1) + rpb[:, px + a, py + b]
          assert torch.allclose(s[:, :, x, y, a * k + b], expect, atol=1e-5)
  attn = torch.softmax(s, -1)
  out = natten2dav(attn, v, k, d)
  x, y = 3, 22
  wx, wy = window_start(x, X, k, nh, d), window_start(y, Y, k, nh, d)
  expect = sum(attn[:, :, x, y, a * k + b, None] * v[:, :, wx + a * d, wy + b * d] for a in range(k) for b in range(k))
  assert torch.allclose(out[:, :, x, y], expect, atol=1e-5)
