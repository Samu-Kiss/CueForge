"""Pure-PyTorch neighborhood attention with dilation and relative position bias.

Drop-in replacement for the four NATTEN (<= 0.17) functions All-In-One uses:
natten1dqkrpb, natten1dav, natten2dqkrpb, natten2dav. NATTEN needs a compiled C++/CUDA
extension that no longer builds against current PyTorch and has to be compiled by hand on
Windows; this version needs nothing but torch, and runs on CPU or CUDA.

Semantics follow NATTEN: positions are split into `dilation` interleaved groups; inside a
group each query attends to `kernel_size` consecutive group members, the window shifted
(not padded) at the edges, and the bias is rpb[k - 1 + (key - query)] in group units.
"""

import torch


def _neighbors(length: int, kernel_size: int, dilation: int, device):
  i = torch.arange(length, device=device)
  group = i % dilation
  j = torch.div(i, dilation, rounding_mode='floor')
  group_len = torch.div(length - group + dilation - 1, dilation, rounding_mode='floor')
  start = torch.minimum(torch.clamp(j - kernel_size // 2, min=0), group_len - kernel_size)
  key_j = start[:, None] + torch.arange(kernel_size, device=device)[None, :]
  key = key_j * dilation + group[:, None]          # (L, k) absolute key positions
  bias = (kernel_size - 1) + (key_j - j[:, None])  # (L, k) index into the 2k-1 biases
  return key, bias


def natten1dqkrpb(query, key, rpb, kernel_size, dilation):
  # query, key: (B, H, L, D); rpb: (H, 2k-1) -> (B, H, L, k)
  L = query.shape[2]
  idx, bias = _neighbors(L, kernel_size, dilation, query.device)
  keys = key[:, :, idx, :]                                   # (B, H, L, k, D)
  scores = (query.unsqueeze(3) * keys).sum(-1)
  return scores + rpb[:, bias].unsqueeze(0)


def natten1dav(attn, value, kernel_size, dilation):
  # attn: (B, H, L, k); value: (B, H, L, D) -> (B, H, L, D)
  L = value.shape[2]
  idx, _ = _neighbors(L, kernel_size, dilation, value.device)
  values = value[:, :, idx, :]                               # (B, H, L, k, D)
  return (attn.unsqueeze(-1) * values).sum(3)


def natten2dqkrpb(query, key, rpb, kernel_size, dilation):
  # query, key: (B, H, X, Y, D); rpb: (H, 2k-1, 2k-1) -> (B, H, X, Y, k*k)
  B, H, X, Y, D = query.shape
  k = kernel_size
  ix, bx = _neighbors(X, k, dilation, query.device)
  iy, by = _neighbors(Y, k, dilation, query.device)
  keys = key[:, :, ix[:, None, :, None], iy[None, :, None, :], :]   # (B, H, X, Y, k, k, D)
  scores = (query[:, :, :, :, None, None, :] * keys).sum(-1)
  bias = rpb[:, bx[:, None, :, None], by[None, :, None, :]]        # (H, X, Y, k, k)
  return (scores + bias.unsqueeze(0)).reshape(B, H, X, Y, k * k)


def natten2dav(attn, value, kernel_size, dilation):
  # attn: (B, H, X, Y, k*k); value: (B, H, X, Y, D) -> (B, H, X, Y, D)
  B, H, X, Y, D = value.shape
  k = kernel_size
  ix, _ = _neighbors(X, k, dilation, value.device)
  iy, _ = _neighbors(Y, k, dilation, value.device)
  values = value[:, :, ix[:, None, :, None], iy[None, :, None, :], :]  # (B, H, X, Y, k, k, D)
  weights = attn.reshape(B, H, X, Y, k, k, 1)
  return (weights * values).sum((4, 5))
