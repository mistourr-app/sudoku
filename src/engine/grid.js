/**
 * Sudoku geometry and small bit helpers.
 *
 * Values are a Uint8Array(81): 0 means empty, 1..9 are digits.
 * Candidate masks use bits 1..9 (bit 0 unused). ALL_DIGITS is 0b1111111110.
 */

export const SIZE = 9;
export const CELLS = 81;
export const ALL_DIGITS = 0x3fe;

function makeUnits() {
  const units = [];
  for (let row = 0; row < SIZE; row += 1) {
    const unit = [];
    for (let col = 0; col < SIZE; col += 1) unit.push(row * SIZE + col);
    units.push(unit);
  }
  for (let col = 0; col < SIZE; col += 1) {
    const unit = [];
    for (let row = 0; row < SIZE; row += 1) unit.push(row * SIZE + col);
    units.push(unit);
  }
  for (let box = 0; box < SIZE; box += 1) {
    const startRow = Math.floor(box / 3) * 3;
    const startCol = (box % 3) * 3;
    const unit = [];
    for (let row = startRow; row < startRow + 3; row += 1) {
      for (let col = startCol; col < startCol + 3; col += 1) {
        unit.push(row * SIZE + col);
      }
    }
    units.push(unit);
  }
  return units;
}

export const UNITS = makeUnits();
export const ROW_UNITS = UNITS.slice(0, 9);
export const COL_UNITS = UNITS.slice(9, 18);
export const BOX_UNITS = UNITS.slice(18, 27);

export const PEERS = (() => {
  const peers = Array.from({ length: CELLS }, () => new Set());
  for (const unit of UNITS) {
    for (const cell of unit) {
      for (const other of unit) {
        if (other !== cell) peers[cell].add(other);
      }
    }
  }
  return peers.map((set) => Array.from(set).sort((a, b) => a - b));
})();

const POPCOUNT = new Uint8Array(1024);
for (let value = 1; value < POPCOUNT.length; value += 1) {
  POPCOUNT[value] = POPCOUNT[value >> 1] + (value & 1);
}

export function popcount(mask) {
  return POPCOUNT[mask & 0x3ff];
}

export function bitOf(digit) {
  return 1 << digit;
}

export function digitsOf(mask) {
  const digits = [];
  let rest = mask & ALL_DIGITS;
  while (rest !== 0) {
    const bit = rest & -rest;
    digits.push(31 - Math.clz32(bit));
    rest ^= bit;
  }
  return digits;
}

export function singleDigit(mask) {
  const bit = mask & -mask;
  return 31 - Math.clz32(bit);
}

export function rowOf(index) {
  return Math.floor(index / SIZE);
}

export function colOf(index) {
  return index % SIZE;
}

export function boxOf(index) {
  return Math.floor(rowOf(index) / 3) * 3 + Math.floor(colOf(index) / 3);
}

export function cellName(index) {
  return { row: rowOf(index) + 1, col: colOf(index) + 1 };
}

export function parseGrid(text) {
  if (typeof text !== 'string') {
    throw new TypeError('parseGrid expects an 81-character string');
  }
  if (text.length !== CELLS) {
    throw new RangeError(`parseGrid expects exactly ${CELLS} characters`);
  }
  const values = new Uint8Array(CELLS);
  for (let i = 0; i < CELLS; i += 1) {
    const ch = text[i];
    if (ch === '0' || ch === '.') {
      values[i] = 0;
    } else if (ch >= '1' && ch <= '9') {
      values[i] = ch.charCodeAt(0) - 48;
    } else {
      throw new TypeError(`invalid sudoku character at index ${i}: ${JSON.stringify(ch)}`);
    }
  }
  return values;
}

export function formatGrid(values) {
  let out = '';
  for (let i = 0; i < CELLS; i += 1) {
    out += String(values[i] | 0);
  }
  return out;
}

export function candidates(values, index) {
  if (values[index] !== 0) return 0;
  let mask = ALL_DIGITS;
  const peers = PEERS[index];
  for (let p = 0; p < peers.length; p += 1) {
    const digit = values[peers[p]];
    if (digit !== 0) mask &= ~(1 << digit);
  }
  return mask & ALL_DIGITS;
}

export function findConflicts(values) {
  const marked = new Uint8Array(CELLS);
  for (let u = 0; u < UNITS.length; u += 1) {
    const unit = UNITS[u];
    for (let digit = 1; digit <= SIZE; digit += 1) {
      const bit = 1 << digit;
      let first = -1;
      let count = 0;
      for (let k = 0; k < unit.length; k += 1) {
        const cell = unit[k];
        if ((1 << values[cell]) === bit) {
          if (first === -1) first = cell;
          count += 1;
        }
      }
      if (count > 1) {
        for (let k = 0; k < unit.length; k += 1) {
          const cell = unit[k];
          if ((1 << values[cell]) === bit) marked[cell] = 1;
        }
      }
    }
  }
  const result = [];
  for (let i = 0; i < CELLS; i += 1) {
    if (marked[i]) result.push(i);
  }
  return result;
}

export function isSolved(values) {
  for (let i = 0; i < CELLS; i += 1) {
    if (values[i] === 0) return false;
  }
  return findConflicts(values).length === 0;
}

export function validateGivens(values) {
  if (!values || values.length !== CELLS) {
    return { ok: false, conflicts: [] };
  }
  for (let i = 0; i < CELLS; i += 1) {
    const value = values[i];
    if (!Number.isInteger(value) || value < 0 || value > SIZE) {
      return { ok: false, conflicts: [] };
    }
  }
  const conflicts = findConflicts(values);
  return { ok: conflicts.length === 0, conflicts };
}

export function sameValues(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
