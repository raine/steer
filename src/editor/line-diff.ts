export interface DiffLine {
  type: 'same' | 'added' | 'removed';
  text: string;
}

const MAX_MATRIX_CELLS = 250_000;

export function lineDiff(before: string, after: string): DiffLine[] {
  const left = before.split('\n');
  const right = after.split('\n');
  if (left.length * right.length > MAX_MATRIX_CELLS)
    return [
      ...left.map((text): DiffLine => ({ type: 'removed', text })),
      ...right.map((text): DiffLine => ({ type: 'added', text })),
    ];

  const widths = right.length + 1;
  const table = new Uint32Array((left.length + 1) * widths);
  for (let i = left.length - 1; i >= 0; i--)
    for (let j = right.length - 1; j >= 0; j--)
      table[i * widths + j] =
        left[i] === right[j]
          ? (table[(i + 1) * widths + j + 1] ?? 0) + 1
          : Math.max(
              table[(i + 1) * widths + j] ?? 0,
              table[i * widths + j + 1] ?? 0,
            );

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      result.push({ type: 'same', text: left[i] ?? '' });
      i++;
      j++;
    } else if (
      (table[(i + 1) * widths + j] ?? 0) >= (table[i * widths + j + 1] ?? 0)
    ) {
      result.push({ type: 'removed', text: left[i] ?? '' });
      i++;
    } else {
      result.push({ type: 'added', text: right[j] ?? '' });
      j++;
    }
  }
  while (i < left.length)
    result.push({ type: 'removed', text: left[i++] ?? '' });
  while (j < right.length)
    result.push({ type: 'added', text: right[j++] ?? '' });
  return result;
}
