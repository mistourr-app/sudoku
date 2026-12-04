/**
 * Logical sudoku techniques.
 *
 * CandidateState is { values: Uint8Array(81), masks: Uint16Array(81) }.
 * A step is data only: tier, technique, placements, eliminations, highlights,
 * an i18n key (sayKey) and params. No English sentences are produced here.
 */

import {
  CELLS,
  PEERS,
  UNITS,
  boxOf,
  candidates,
  colOf,
  digitsOf,
  popcount,
  rowOf,
  singleDigit,
} from './grid.js';

function unitMeta(unitIndex) {
  if (unitIndex < 9) return { type: 'row', number: unitIndex + 1 };
  if (unitIndex < 18) return { type: 'column', number: unitIndex - 8 };
  return { type: 'box', number: unitIndex - 17 };
}

function coords(index) {
  return { row: rowOf(index) + 1, col: colOf(index) + 1 };
}

function sortUnique(numbers) {
  return Array.from(new Set(numbers)).sort((a, b) => a - b);
}

function makeStep(tier, technique, sayKey, data = {}) {
  const placements = (data.placements || []).slice().sort((a, b) => a.index - b.index);
  const eliminations = (data.eliminations || [])
    .slice()
    .sort((a, b) => (a.index - b.index) || (a.digit - b.digit));
  const cells = [
    ...(data.cells || []),
    ...placements.map((item) => item.index),
    ...eliminations.map((item) => item.index),
  ];
  return {
    tier,
    technique,
    placements,
    eliminations,
    highlights: {
      cells: sortUnique(cells),
      units: sortUnique(data.units || []),
      digits: sortUnique(data.digits || []),
    },
    sayKey,
    params: data.params || {},
  };
}

function unitHasDigit(values, unit, digit) {
  const bit = 1 << digit;
  for (let i = 0; i < unit.length; i += 1) {
    if ((1 << values[unit[i]]) === bit) return true;
  }
  return false;
}

function candidateCells(values, masks, unit, digit) {
  const bit = 1 << digit;
  const result = [];
  for (let i = 0; i < unit.length; i += 1) {
    const cell = unit[i];
    if (values[cell] === 0 && (masks[cell] & bit) !== 0) result.push(cell);
  }
  return result;
}

function findNakedSingle(state) {
  const { values, masks } = state;
  for (let i = 0; i < CELLS; i += 1) {
    if (values[i] !== 0) continue;
    if (popcount(masks[i]) === 1) {
      const digit = singleDigit(masks[i]);
      const where = coords(i);
      return makeStep(1, 'nakedSingle', 'hint.nakedSingle', {
        placements: [{ index: i, digit }],
        cells: [i],
        units: [rowOf(i), 9 + colOf(i), 18 + boxOf(i)],
        digits: [digit],
        params: { index: i, row: where.row, col: where.col, digit },
      });
    }
  }
  return null;
}

function findHiddenSingle(state) {
  const { values, masks } = state;
  for (let u = 0; u < UNITS.length; u += 1) {
    const unit = UNITS[u];
    for (let digit = 1; digit <= 9; digit += 1) {
      if (unitHasDigit(values, unit, digit)) continue;
      const positions = candidateCells(values, masks, unit, digit);
      if (positions.length === 1) {
        const index = positions[0];
        const where = coords(index);
        const meta = unitMeta(u);
        return makeStep(2, 'hiddenSingle', 'hint.hiddenSingle', {
          placements: [{ index, digit }],
          cells: [index],
          units: [u],
          digits: [digit],
          params: {
            unitType: meta.type,
            unitNumber: meta.number,
            row: where.row,
            col: where.col,
            digit,
          },
        });
      }
    }
  }
  return null;
}

function lockedStep(mode, digit, sourceUnit, targetUnit, positions, eliminations) {
  const source = unitMeta(sourceUnit);
  const target = unitMeta(targetUnit);
  return makeStep(3, 'lockedCandidates', 'hint.lockedCandidates', {
    placements: [],
    eliminations,
    cells: [...positions, ...eliminations.map((item) => item.index)],
    units: [sourceUnit, targetUnit],
    digits: [digit],
    params: {
      mode,
      modeKey: `hint.lockedCandidates.${mode}`,
      digit,
      source: { type: source.type, number: source.number },
      target: { type: target.type, number: target.number },
    },
  });
}

function findLockedCandidates(state) {
  const { values, masks } = state;

  // Pointing: a digit in a box is confined to one row or one column.
  for (let box = 0; box < 9; box += 1) {
    const boxUnit = 18 + box;
    const cells = UNITS[boxUnit];
    for (let digit = 1; digit <= 9; digit += 1) {
      const bit = 1 << digit;
      const positions = [];
      let rows = 0;
      let cols = 0;
      for (let i = 0; i < cells.length; i += 1) {
        const cell = cells[i];
        if (values[cell] === 0 && (masks[cell] & bit) !== 0) {
          positions.push(cell);
          rows |= 1 << rowOf(cell);
          cols |= 1 << colOf(cell);
        }
      }
      if (positions.length < 2) continue;

      if (popcount(rows) === 1) {
        const row = rowOf(positions[0]);
        const eliminations = [];
        const rowUnit = UNITS[row];
        for (let i = 0; i < rowUnit.length; i += 1) {
          const cell = rowUnit[i];
          if (boxOf(cell) === box) continue;
          if (values[cell] === 0 && (masks[cell] & bit) !== 0) {
            eliminations.push({ index: cell, digit });
          }
        }
        if (eliminations.length > 0) {
          return lockedStep('pointing', digit, boxUnit, row, positions, eliminations);
        }
      }

      if (popcount(cols) === 1) {
        const col = colOf(positions[0]);
        const eliminations = [];
        const colUnit = UNITS[9 + col];
        for (let i = 0; i < colUnit.length; i += 1) {
          const cell = colUnit[i];
          if (boxOf(cell) === box) continue;
          if (values[cell] === 0 && (masks[cell] & bit) !== 0) {
            eliminations.push({ index: cell, digit });
          }
        }
        if (eliminations.length > 0) {
          return lockedStep('pointing', digit, boxUnit, 9 + col, positions, eliminations);
        }
      }
    }
  }

  // Claiming: a digit in a row/column is confined to one box.
  for (let line = 0; line < 18; line += 1) {
    const unit = UNITS[line];
    const isRow = line < 9;
    for (let digit = 1; digit <= 9; digit += 1) {
      const bit = 1 << digit;
      const positions = [];
      let boxes = 0;
      for (let i = 0; i < unit.length; i += 1) {
        const cell = unit[i];
        if (values[cell] === 0 && (masks[cell] & bit) !== 0) {
          positions.push(cell);
          boxes |= 1 << boxOf(cell);
        }
      }
      if (positions.length < 2 || popcount(boxes) !== 1) continue;
      const box = boxOf(positions[0]);
      const boxUnit = 18 + box;
      const eliminations = [];
      const boxCells = UNITS[boxUnit];
      for (let i = 0; i < boxCells.length; i += 1) {
        const cell = boxCells[i];
        const inLine = isRow ? rowOf(cell) === rowOf(positions[0]) : colOf(cell) === colOf(positions[0]);
        if (inLine) continue;
        if (values[cell] === 0 && (masks[cell] & bit) !== 0) {
          eliminations.push({ index: cell, digit });
        }
      }
      if (eliminations.length > 0) {
        return lockedStep('claiming', digit, line, boxUnit, positions, eliminations);
      }
    }
  }

  return null;
}

function findNakedPair(state) {
  const { values, masks } = state;
  for (let u = 0; u < UNITS.length; u += 1) {
    const unit = UNITS[u];
    const byMask = new Map();
    for (let i = 0; i < unit.length; i += 1) {
      const cell = unit[i];
      if (values[cell] !== 0) continue;
      const mask = masks[cell];
      if (popcount(mask) !== 2) continue;
      const list = byMask.get(mask);
      if (list) list.push(cell);
      else byMask.set(mask, [cell]);
    }

    for (const [mask, pair] of byMask) {
      if (pair.length !== 2) continue;
      const eliminations = [];
      for (let i = 0; i < unit.length; i += 1) {
        const cell = unit[i];
        if (cell === pair[0] || cell === pair[1] || values[cell] !== 0) continue;
        const overlap = masks[cell] & mask;
        if (overlap !== 0) {
          for (const digit of digitsOf(overlap)) {
            eliminations.push({ index: cell, digit });
          }
        }
      }
      if (eliminations.length > 0) {
        const meta = unitMeta(u);
        const digits = digitsOf(mask);
        return makeStep(4, 'nakedPair', 'hint.nakedPair', {
          eliminations,
          cells: pair,
          units: [u],
          digits,
          params: { unitType: meta.type, unitNumber: meta.number, digits },
        });
      }
    }
  }
  return null;
}

function findHiddenPair(state) {
  const { values, masks } = state;
  for (let u = 0; u < UNITS.length; u += 1) {
    const unit = UNITS[u];
    const positions = Array.from({ length: 10 }, () => []);
    for (let i = 0; i < unit.length; i += 1) {
      const cell = unit[i];
      if (values[cell] !== 0) continue;
      for (const digit of digitsOf(masks[cell])) positions[digit].push(cell);
    }
    for (let d1 = 1; d1 <= 8; d1 += 1) {
      const p1 = positions[d1];
      if (p1.length !== 2) continue;
      for (let d2 = d1 + 1; d2 <= 9; d2 += 1) {
        const p2 = positions[d2];
        if (p2.length !== 2) continue;
        if (p1[0] !== p2[0] || p1[1] !== p2[1]) continue;
        const keep = (1 << d1) | (1 << d2);
        const eliminations = [];
        for (const cell of p1) {
          const extra = masks[cell] & ~keep;
          for (const digit of digitsOf(extra)) {
            eliminations.push({ index: cell, digit });
          }
        }
        if (eliminations.length > 0) {
          const meta = unitMeta(u);
          return makeStep(4, 'hiddenPair', 'hint.hiddenPair', {
            eliminations,
            cells: p1,
            units: [u],
            digits: [d1, d2],
            params: { unitType: meta.type, unitNumber: meta.number, digits: [d1, d2] },
          });
        }
      }
    }
  }
  return null;
}

function findNakedTriple(state) {
  const { values, masks } = state;
  for (let u = 0; u < UNITS.length; u += 1) {
    const unit = UNITS[u];
    const spots = [];
    for (let i = 0; i < unit.length; i += 1) {
      const cell = unit[i];
      if (values[cell] !== 0) continue;
      const count = popcount(masks[cell]);
      if (count >= 2 && count <= 3) spots.push(cell);
    }
    for (let a = 0; a < spots.length - 2; a += 1) {
      for (let b = a + 1; b < spots.length - 1; b += 1) {
        const ab = masks[spots[a]] | masks[spots[b]];
        if (popcount(ab) > 3) continue;
        for (let c = b + 1; c < spots.length; c += 1) {
          const union = ab | masks[spots[c]];
          if (popcount(union) !== 3) continue;
          const triple = [spots[a], spots[b], spots[c]];
          const eliminations = [];
          for (let i = 0; i < unit.length; i += 1) {
            const cell = unit[i];
            if (triple.includes(cell) || values[cell] !== 0) continue;
            const overlap = masks[cell] & union;
            for (const digit of digitsOf(overlap)) {
              eliminations.push({ index: cell, digit });
            }
          }
          if (eliminations.length > 0) {
            const meta = unitMeta(u);
            const digits = digitsOf(union);
            return makeStep(5, 'nakedTriple', 'hint.nakedTriple', {
              eliminations,
              cells: triple,
              units: [u],
              digits,
              params: { unitType: meta.type, unitNumber: meta.number, digits },
            });
          }
        }
      }
    }
  }
  return null;
}

function findHiddenTriple(state) {
  const { values, masks } = state;
  for (let u = 0; u < UNITS.length; u += 1) {
    const unit = UNITS[u];
    const positions = Array.from({ length: 10 }, () => []);
    for (let i = 0; i < unit.length; i += 1) {
      const cell = unit[i];
      if (values[cell] !== 0) continue;
      for (const digit of digitsOf(masks[cell])) positions[digit].push(cell);
    }
    const digitsAvailable = [];
    for (let digit = 1; digit <= 9; digit += 1) {
      if (positions[digit].length > 0) digitsAvailable.push(digit);
    }
    for (let a = 0; a < digitsAvailable.length - 2; a += 1) {
      for (let b = a + 1; b < digitsAvailable.length - 1; b += 1) {
        for (let c = b + 1; c < digitsAvailable.length; c += 1) {
          const d1 = digitsAvailable[a];
          const d2 = digitsAvailable[b];
          const d3 = digitsAvailable[c];
          const union = new Set([
            ...positions[d1],
            ...positions[d2],
            ...positions[d3],
          ]);
          if (union.size !== 3) continue;
          const keep = (1 << d1) | (1 << d2) | (1 << d3);
          const cells = Array.from(union);
          const eliminations = [];
          for (const cell of cells) {
            const extra = masks[cell] & ~keep;
            for (const digit of digitsOf(extra)) {
              eliminations.push({ index: cell, digit });
            }
          }
          if (eliminations.length > 0) {
            const meta = unitMeta(u);
            return makeStep(5, 'hiddenTriple', 'hint.hiddenTriple', {
              eliminations,
              cells,
              units: [u],
              digits: [d1, d2, d3],
              params: {
                unitType: meta.type,
                unitNumber: meta.number,
                digits: [d1, d2, d3],
              },
            });
          }
        }
      }
    }
  }
  return null;
}

function xWingStep(orientation, digit, baseA, baseB, cover, corners, eliminations) {
  return makeStep(6, 'xWing', 'hint.xWing', {
    eliminations,
    cells: [...corners, ...eliminations.map((item) => item.index)],
    units: orientation === 'row'
      ? [baseA, baseB, 9 + cover[0], 9 + cover[1]]
      : [9 + baseA, 9 + baseB, cover[0], cover[1]],
    digits: [digit],
    params: {
      digit,
      orientation,
      base: [baseA + 1, baseB + 1],
      cover: [cover[0] + 1, cover[1] + 1],
    },
  });
}

function findXWing(state) {
  const { values, masks } = state;
  for (let digit = 1; digit <= 9; digit += 1) {
    const bit = 1 << digit;

    // Row-based X-Wing: two rows, the same two columns.
    const rows = [];
    for (let row = 0; row < 9; row += 1) {
      const cols = [];
      for (let col = 0; col < 9; col += 1) {
        const cell = row * 9 + col;
        if (values[cell] === 0 && (masks[cell] & bit) !== 0) cols.push(col);
      }
      if (cols.length === 2) rows.push({ index: row, cols });
    }
    for (let a = 0; a < rows.length - 1; a += 1) {
      for (let b = a + 1; b < rows.length; b += 1) {
        const ra = rows[a];
        const rb = rows[b];
        if (ra.cols[0] !== rb.cols[0] || ra.cols[1] !== rb.cols[1]) continue;
        const eliminations = [];
        for (let row = 0; row < 9; row += 1) {
          if (row === ra.index || row === rb.index) continue;
          for (const col of ra.cols) {
            const cell = row * 9 + col;
            if (values[cell] === 0 && (masks[cell] & bit) !== 0) {
              eliminations.push({ index: cell, digit });
            }
          }
        }
        if (eliminations.length > 0) {
          const corners = [
            ra.index * 9 + ra.cols[0],
            ra.index * 9 + ra.cols[1],
            rb.index * 9 + rb.cols[0],
            rb.index * 9 + rb.cols[1],
          ];
          return xWingStep('row', digit, ra.index, rb.index, ra.cols, corners, eliminations);
        }
      }
    }

    // Column-based X-Wing: two columns, the same two rows.
    const cols = [];
    for (let col = 0; col < 9; col += 1) {
      const rowsForCol = [];
      for (let row = 0; row < 9; row += 1) {
        const cell = row * 9 + col;
        if (values[cell] === 0 && (masks[cell] & bit) !== 0) rowsForCol.push(row);
      }
      if (rowsForCol.length === 2) cols.push({ index: col, rows: rowsForCol });
    }
    for (let a = 0; a < cols.length - 1; a += 1) {
      for (let b = a + 1; b < cols.length; b += 1) {
        const ca = cols[a];
        const cb = cols[b];
        if (ca.rows[0] !== cb.rows[0] || ca.rows[1] !== cb.rows[1]) continue;
        const eliminations = [];
        for (let col = 0; col < 9; col += 1) {
          if (col === ca.index || col === cb.index) continue;
          for (const row of ca.rows) {
            const cell = row * 9 + col;
            if (values[cell] === 0 && (masks[cell] & bit) !== 0) {
              eliminations.push({ index: cell, digit });
            }
          }
        }
        if (eliminations.length > 0) {
          const corners = [
            ca.rows[0] * 9 + ca.index,
            ca.rows[1] * 9 + ca.index,
            cb.rows[0] * 9 + cb.index,
            cb.rows[1] * 9 + cb.index,
          ];
          return xWingStep('column', digit, ca.index, cb.index, ca.rows, corners, eliminations);
        }
      }
    }
  }
  return null;
}

function commonPeers(a, b) {
  const first = new Set(PEERS[a]);
  return PEERS[b].filter((cell) => first.has(cell));
}

function findXYWing(state) {
  const { values, masks } = state;
  for (let pivot = 0; pivot < CELLS; pivot += 1) {
    if (values[pivot] !== 0 || popcount(masks[pivot]) !== 2) continue;
    const pivotDigits = digitsOf(masks[pivot]);
    const [a, b] = pivotDigits;

    for (const wing1 of PEERS[pivot]) {
      if (values[wing1] !== 0 || popcount(masks[wing1]) !== 2) continue;
      const mask1 = masks[wing1];
      if ((mask1 & (1 << a)) === 0) continue;
      const c = singleDigit(mask1 & ~(1 << a));
      if (c === b || c === a) continue;
      const expected1 = (1 << a) | (1 << c);
      if (mask1 !== expected1) continue;

      for (const wing2 of PEERS[pivot]) {
        if (wing2 === wing1 || values[wing2] !== 0) continue;
        const expected2 = (1 << b) | (1 << c);
        if (masks[wing2] !== expected2) continue;

        const common = commonPeers(wing1, wing2);
        const eliminations = [];
        for (const cell of common) {
          if (cell === pivot || cell === wing1 || cell === wing2) continue;
          if (values[cell] !== 0) continue;
          if ((masks[cell] & (1 << c)) !== 0) {
            eliminations.push({ index: cell, digit: c });
          }
        }
        if (eliminations.length > 0) {
          const p = coords(pivot);
          const w1 = coords(wing1);
          const w2 = coords(wing2);
          return makeStep(7, 'xyWing', 'hint.xyWing', {
            eliminations,
            cells: [pivot, wing1, wing2, ...eliminations.map((item) => item.index)],
            units: [],
            digits: [a, b, c],
            params: {
              digit: c,
              pivot: p,
              wings: [w1, w2],
            },
          });
        }
      }
    }
  }
  return null;
}

function swordfishStep(orientation, digit, base, cover, corners, eliminations) {
  return makeStep(8, 'swordfish', 'hint.swordfish', {
    eliminations,
    cells: [...corners, ...eliminations.map((item) => item.index)],
    units: orientation === 'row'
      ? [...base, ...cover.map((col) => 9 + col)]
      : [...base.map((col) => 9 + col), ...cover],
    digits: [digit],
    params: {
      digit,
      orientation,
      base: base.map((value) => value + 1),
      cover: cover.map((value) => value + 1),
    },
  });
}

function findSwordfish(state) {
  const { values, masks } = state;
  for (let digit = 1; digit <= 9; digit += 1) {
    const bit = 1 << digit;

    const baseRows = [];
    for (let row = 0; row < 9; row += 1) {
      const cols = [];
      for (let col = 0; col < 9; col += 1) {
        const cell = row * 9 + col;
        if (values[cell] === 0 && (masks[cell] & bit) !== 0) cols.push(col);
      }
      if (cols.length >= 2 && cols.length <= 3) baseRows.push({ index: row, cross: cols });
    }
    for (let a = 0; a < baseRows.length - 2; a += 1) {
      for (let b = a + 1; b < baseRows.length - 1; b += 1) {
        for (let c = b + 1; c < baseRows.length; c += 1) {
          const base = [baseRows[a], baseRows[b], baseRows[c]];
          const coverSet = new Set();
          for (const item of base) for (const col of item.cross) coverSet.add(col);
          if (coverSet.size !== 3) continue;
          const cover = Array.from(coverSet).sort((x, y) => x - y);
          const baseSet = new Set(base.map((item) => item.index));
          const eliminations = [];
          for (let row = 0; row < 9; row += 1) {
            if (baseSet.has(row)) continue;
            for (const col of cover) {
              const cell = row * 9 + col;
              if (values[cell] === 0 && (masks[cell] & bit) !== 0) {
                eliminations.push({ index: cell, digit });
              }
            }
          }
          if (eliminations.length > 0) {
            const corners = [];
            for (const item of base) for (const col of item.cross) corners.push(item.index * 9 + col);
            return swordfishStep(
              'row',
              digit,
              base.map((item) => item.index),
              cover,
              corners,
              eliminations,
            );
          }
        }
      }
    }

    const baseCols = [];
    for (let col = 0; col < 9; col += 1) {
      const rows = [];
      for (let row = 0; row < 9; row += 1) {
        const cell = row * 9 + col;
        if (values[cell] === 0 && (masks[cell] & bit) !== 0) rows.push(row);
      }
      if (rows.length >= 2 && rows.length <= 3) baseCols.push({ index: col, cross: rows });
    }
    for (let a = 0; a < baseCols.length - 2; a += 1) {
      for (let b = a + 1; b < baseCols.length - 1; b += 1) {
        for (let c = b + 1; c < baseCols.length; c += 1) {
          const base = [baseCols[a], baseCols[b], baseCols[c]];
          const coverSet = new Set();
          for (const item of base) for (const row of item.cross) coverSet.add(row);
          if (coverSet.size !== 3) continue;
          const cover = Array.from(coverSet).sort((x, y) => x - y);
          const baseSet = new Set(base.map((item) => item.index));
          const eliminations = [];
          for (let col = 0; col < 9; col += 1) {
            if (baseSet.has(col)) continue;
            for (const row of cover) {
              const cell = row * 9 + col;
              if (values[cell] === 0 && (masks[cell] & bit) !== 0) {
                eliminations.push({ index: cell, digit });
              }
            }
          }
          if (eliminations.length > 0) {
            const corners = [];
            for (const item of base) for (const row of item.cross) corners.push(row * 9 + item.index);
            return swordfishStep(
              'column',
              digit,
              base.map((item) => item.index),
              cover,
              corners,
              eliminations,
            );
          }
        }
      }
    }
  }
  return null;
}

const TECHNIQUES = [
  { name: 'nakedSingle', tier: 1, find: findNakedSingle },
  { name: 'hiddenSingle', tier: 2, find: findHiddenSingle },
  { name: 'lockedCandidates', tier: 3, find: findLockedCandidates },
  { name: 'nakedPair', tier: 4, find: findNakedPair },
  { name: 'hiddenPair', tier: 4, find: findHiddenPair },
  { name: 'nakedTriple', tier: 5, find: findNakedTriple },
  { name: 'hiddenTriple', tier: 5, find: findHiddenTriple },
  { name: 'xWing', tier: 6, find: findXWing },
  { name: 'xyWing', tier: 7, find: findXYWing },
  { name: 'swordfish', tier: 8, find: findSwordfish },
];

export function createCandidateState(values) {
  const outValues = Uint8Array.from(values);
  const masks = new Uint16Array(CELLS);
  for (let i = 0; i < CELLS; i += 1) {
    if (outValues[i] === 0) masks[i] = candidates(outValues, i);
  }
  return { values: outValues, masks };
}

export function findStep(state, options = {}) {
  let list = TECHNIQUES;
  if (options.only) {
    const wanted = new Set(Array.isArray(options.only) ? options.only : [options.only]);
    list = list.filter((item) => wanted.has(item.name));
  }
  if (Number.isFinite(options.minTier)) {
    list = list.filter((item) => item.tier >= options.minTier);
  }
  if (Number.isFinite(options.maxTier)) {
    list = list.filter((item) => item.tier <= options.maxTier);
  }
  for (const technique of list) {
    const step = technique.find(state);
    if (step) return step;
  }
  return null;
}

export function applyStep(state, step) {
  const { values, masks } = state;
  for (const elimination of step.eliminations || []) {
    masks[elimination.index] &= ~(1 << elimination.digit);
  }
  for (const placement of step.placements || []) {
    const { index, digit } = placement;
    if (values[index] !== 0) continue;
    values[index] = digit;
    masks[index] = 0;
    const bit = 1 << digit;
    for (const peer of PEERS[index]) {
      if (values[peer] === 0) masks[peer] &= ~bit;
    }
  }
  return state;
}

export const TECHNIQUE_TIERS = Object.freeze(
  Object.fromEntries(TECHNIQUES.map((item) => [item.name, item.tier])),
);

export const TECHNIQUE_NAMES = Object.freeze(TECHNIQUES.map((item) => item.name));
