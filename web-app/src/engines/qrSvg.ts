// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room ISO/IEC 18004 Byte-mode QR Code (ECC Level L, Versions 1..14) -> crisp inline SVG.
// Zero external dependencies, zero CDN calls — works 100% offline for instant mobile sync pairing.

interface QrVersionSpec {
  version: number;
  ecPerBlock: number;
  g1Blocks: number;
  g1Data: number;
  g2Blocks: number;
  g2Data: number;
  alignment: number[];
}

// Exact ISO/IEC 18004 Table 9 (ECC Level L) + Annex E alignment pattern centers for Versions 1..14
const VERSION_SPECS: QrVersionSpec[] = [
  { version: 1, ecPerBlock: 7, g1Blocks: 1, g1Data: 19, g2Blocks: 0, g2Data: 0, alignment: [] },
  { version: 2, ecPerBlock: 10, g1Blocks: 1, g1Data: 34, g2Blocks: 0, g2Data: 0, alignment: [6, 18] },
  { version: 3, ecPerBlock: 15, g1Blocks: 1, g1Data: 55, g2Blocks: 0, g2Data: 0, alignment: [6, 22] },
  { version: 4, ecPerBlock: 20, g1Blocks: 1, g1Data: 80, g2Blocks: 0, g2Data: 0, alignment: [6, 26] },
  { version: 5, ecPerBlock: 26, g1Blocks: 1, g1Data: 108, g2Blocks: 0, g2Data: 0, alignment: [6, 30] },
  { version: 6, ecPerBlock: 18, g1Blocks: 2, g1Data: 68, g2Blocks: 0, g2Data: 0, alignment: [6, 34] },
  { version: 7, ecPerBlock: 20, g1Blocks: 2, g1Data: 78, g2Blocks: 0, g2Data: 0, alignment: [6, 22, 38] },
  { version: 8, ecPerBlock: 24, g1Blocks: 2, g1Data: 97, g2Blocks: 0, g2Data: 0, alignment: [6, 24, 42] },
  { version: 9, ecPerBlock: 30, g1Blocks: 2, g1Data: 116, g2Blocks: 0, g2Data: 0, alignment: [6, 26, 46] },
  { version: 10, ecPerBlock: 18, g1Blocks: 2, g1Data: 68, g2Blocks: 2, g2Data: 69, alignment: [6, 28, 50] },
  { version: 11, ecPerBlock: 20, g1Blocks: 4, g1Data: 81, g2Blocks: 0, g2Data: 0, alignment: [6, 30, 54] },
  { version: 12, ecPerBlock: 24, g1Blocks: 2, g1Data: 92, g2Blocks: 2, g2Data: 93, alignment: [6, 32, 58] },
  { version: 13, ecPerBlock: 26, g1Blocks: 4, g1Data: 107, g2Blocks: 0, g2Data: 0, alignment: [6, 34, 62] },
  { version: 14, ecPerBlock: 30, g1Blocks: 3, g1Data: 115, g2Blocks: 1, g2Data: 116, alignment: [6, 26, 46, 66] },
];

// GF(256) log / antilog tables with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) rem[j] = rem[j + 1];
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function computeFormatBits(mask: number): number {
  // ECC Level L = 01 (2 bits), mask = 3 bits
  const data = (0b01 << 3) | (mask & 0b111);
  let rem = data;
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  let rem = version;
  for (let i = 0; i < 12; i++) {
    rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  }
  return (version << 12) | rem;
}

function chooseVersion(byteLen: number): QrVersionSpec {
  for (const spec of VERSION_SPECS) {
    const totalDataBytes = spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data;
    const countBits = spec.version <= 9 ? 8 : 16;
    const headerBits = 4 + countBits;
    const capacityBytes = Math.floor((totalDataBytes * 8 - headerBits) / 8);
    if (byteLen <= capacityBytes) return spec;
  }
  throw new Error(`QR payload too large (${byteLen} bytes > 458 byte limit).`);
}

function encodeDataCodewords(bytes: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const totalDataBytes = spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data;
  const totalDataBits = totalDataBytes * 8;
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  // Byte mode indicator (0100)
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);

  // Terminator (up to 4 zero bits)
  const term = Math.min(4, totalDataBits - bits.length);
  pushBits(0, term);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = new Uint8Array(totalDataBytes);
  for (let i = 0; i < bits.length / 8; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
    codewords[i] = b;
  }
  let padIdx = 0;
  for (let i = bits.length / 8; i < totalDataBytes; i++) {
    codewords[i] = padIdx % 2 === 0 ? 0xec : 0x11;
    padIdx++;
  }

  // Split into RS blocks & interleave
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < spec.g1Blocks; i++) {
    const blk = codewords.slice(offset, offset + spec.g1Data);
    offset += spec.g1Data;
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, spec.ecPerBlock));
  }
  for (let i = 0; i < spec.g2Blocks; i++) {
    const blk = codewords.slice(offset, offset + spec.g2Data);
    offset += spec.g2Data;
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, spec.ecPerBlock));
  }

  const maxDataLen = Math.max(spec.g1Data, spec.g2Data);
  const out: number[] = [];
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) out.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const ec of ecBlocks) {
      out.push(ec[i]);
    }
  }
  return new Uint8Array(out);
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function computePenalty(grid: Uint8Array, size: number): number {
  let penalty = 0;
  const at = (r: number, c: number) => grid[r * size + c];

  // N1: 5+ consecutive same-color modules in row/col
  for (let r = 0; r < size; r++) {
    let runColor = at(r, 0);
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      const cur = at(r, c);
      if (cur === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = cur;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = at(0, c);
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      const cur = at(r, c);
      if (cur === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = cur;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // N2: 2x2 same-color blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = at(r, c);
      if (v === at(r, c + 1) && v === at(r + 1, c) && v === at(r + 1, c + 1)) {
        penalty += 3;
      }
    }
  }

  // N3: 1:1:3:1:1 finder-like pattern (10111010000 or 00001011101)
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 11; c++) {
      const p1 =
        at(r, c) === 1 && at(r, c + 1) === 0 && at(r, c + 2) === 1 && at(r, c + 3) === 1 &&
        at(r, c + 4) === 1 && at(r, c + 5) === 0 && at(r, c + 6) === 1 &&
        at(r, c + 7) === 0 && at(r, c + 8) === 0 && at(r, c + 9) === 0 && at(r, c + 10) === 0;
      const p2 =
        at(r, c) === 0 && at(r, c + 1) === 0 && at(r, c + 2) === 0 && at(r, c + 3) === 0 &&
        at(r, c + 4) === 1 && at(r, c + 5) === 0 && at(r, c + 6) === 1 &&
        at(r, c + 7) === 1 && at(r, c + 8) === 1 && at(r, c + 9) === 0 && at(r, c + 10) === 1;
      if (p1 || p2) penalty += 40;
    }
  }
  for (let c = 0; c < size; c++) {
    for (let r = 0; r <= size - 11; r++) {
      const p1 =
        at(r, c) === 1 && at(r + 1, c) === 0 && at(r + 2, c) === 1 && at(r + 3, c) === 1 &&
        at(r + 4, c) === 1 && at(r + 5, c) === 0 && at(r + 6, c) === 1 &&
        at(r + 7, c) === 0 && at(r + 8, c) === 0 && at(r + 9, c) === 0 && at(r + 10, c) === 0;
      const p2 =
        at(r, c) === 0 && at(r + 1, c) === 0 && at(r + 2, c) === 0 && at(r + 3, c) === 0 &&
        at(r + 4, c) === 1 && at(r + 5, c) === 0 && at(r + 6, c) === 1 &&
        at(r + 7, c) === 1 && at(r + 8, c) === 1 && at(r + 9, c) === 0 && at(r + 10, c) === 1;
      if (p1 || p2) penalty += 40;
    }
  }

  // N4: dark ratio deviation from 50%
  let dark = 0;
  for (let i = 0; i < grid.length; i++) dark += grid[i];
  const pct = (dark * 100) / grid.length;
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;
  return penalty;
}

export interface QrMatrix {
  version: number;
  size: number;
  modules: boolean[][];
}

export function generateQrMatrix(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const spec = chooseVersion(bytes.length);
  const size = 17 + spec.version * 4;
  const isFunc = new Uint8Array(size * size);
  const base = new Uint8Array(size * size);

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    isFunc[r * size + c] = 1;
    base[r * size + c] = dark ? 1 : 0;
  };

  // Finder patterns + 1-module white separator
  const drawFinder = (cr: number, cc: number) => {
    for (let dr = -4; dr <= 4; dr++) {
      for (let dc = -4; dc <= 4; dc++) {
        const dist = Math.max(Math.abs(dr), Math.abs(dc));
        const dark = dist !== 2 && dist !== 4;
        setFunc(cr + dr, cc + dc, dark);
      }
    }
  };
  drawFinder(3, 3);
  drawFinder(3, size - 4);
  drawFinder(size - 4, 3);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = spec.alignment;
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === centers.length - 1) || (i === centers.length - 1 && j === 0)) {
        continue;
      }
      const cr = centers[i];
      const cc = centers[j];
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          setFunc(cr + dr, cc + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
      }
    }
  }

  // Reserve format info strips + dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = size - 8; i < size; i++) {
    setFunc(8, i, false);
    setFunc(i, 8, false);
  }
  setFunc(4 * spec.version + 9, 8, true);

  // Version info bits (version >= 7)
  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version);
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // Place interleaved codewords in upward/downward 2-column zigzag
  const codewords = encodeDataCodewords(bytes, spec);
  const totalBits = codewords.length * 8;
  let bitIdx = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (isFunc[r * size + c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx++;
        }
        base[r * size + c] = dark ? 1 : 0;
      }
    }
  }

  // Evaluate all 8 masks & pick minimum ISO penalty
  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestGrid = base;

  const applyFormat = (grid: Uint8Array, mask: number) => {
    const fBits = computeFormatBits(mask);
    // Around top-left finder
    for (let i = 0; i <= 5; i++) grid[8 * size + i] = (fBits >>> (14 - i)) & 1;
    grid[8 * size + 7] = (fBits >>> 8) & 1;
    grid[8 * size + 8] = (fBits >>> 7) & 1;
    grid[7 * size + 8] = (fBits >>> 6) & 1;
    for (let i = 9; i < 15; i++) grid[(14 - i) * size + 8] = (fBits >>> (14 - i)) & 1;
    // Bottom-left & top-right strips
    for (let i = 0; i < 7; i++) grid[(size - 1 - i) * size + 8] = (fBits >>> (14 - i)) & 1;
    for (let i = 0; i < 8; i++) grid[8 * size + (size - 8 + i)] = (fBits >>> (7 - i)) & 1;
  };

  for (let mask = 0; mask < 8; mask++) {
    const candidate = new Uint8Array(base);
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r * size + c] && maskBit(mask, r, c)) {
          candidate[r * size + c] ^= 1;
        }
      }
    }
    applyFormat(candidate, mask);
    const pen = computePenalty(candidate, size);
    if (pen < bestPenalty) {
      bestPenalty = pen;
      bestMask = mask;
      bestGrid = candidate;
    }
  }
  void bestMask;

  const modules: boolean[][] = [];
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) {
      row.push(bestGrid[r * size + c] === 1);
    }
    modules.push(row);
  }
  return { version: spec.version, size, modules };
}

export function renderQrSvg(text: string, quietZone = 4): { svg: string; size: number; version: number } {
  const { modules, size, version } = generateQrMatrix(text);
  const full = size + quietZone * 2;
  const parts: string[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) {
        parts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" shape-rendering="crispEdges" role="img" aria-label="Scientifica Sync Pairing QR Code">` +
    `<rect width="${full}" height="${full}" fill="#ffffff"/>` +
    `<path d="${parts.join("")}" fill="#111419"/>` +
    `</svg>`;
  return { svg, size, version };
}
