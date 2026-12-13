import { useMemo, useRef, useState } from 'react';
import FormulaParser from 'fast-formula-parser';
import { Button, Form, Table } from 'react-bootstrap';

const columnName = (col) => String.fromCharCode(64 + col);

function calculate(workbook, edits) {
  const cache = new Map();
  const visiting = new Set();
  function read({ sheet, row, col }) {
    const address = columnName(col) + row;
    const index = workbook.findIndex(item => item.name.toUpperCase() === sheet?.toUpperCase());
    const page = workbook[index];
    if (!page || row < 1 || row > page.rows || col < 1 || col > page.cols) return null;
    const raw = edits?.[index]?.[address] ?? page.cells[address] ?? '';
    if (!raw.startsWith('=')) return raw === '' ? null : /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(raw) ? Number(raw) : raw;
    const key = index + ':' + address;
    if (cache.has(key)) return cache.get(key);
    if (visiting.has(key) || visiting.size >= 64) throw Error('Circular reference');
    visiting.add(key);
    try {
      // A new parser per recursive evaluation avoids reentering its grammar state.
      const parser = new FormulaParser({ onCell: read, onRange: ({ sheet: rangeSheet, from, to }) => {
        const height = Math.max(0, Math.min(to.row, 100) - from.row + 1);
        const width = Math.max(0, Math.min(to.col, 26) - from.col + 1);
        return Array.from({ length: height }, (_, r) =>
          Array.from({ length: width }, (_, c) => read({ sheet: rangeSheet || sheet, row: from.row + r, col: from.col + c })));
      } });
      const result = parser.parse(raw.slice(1), { sheet, row, col });
      cache.set(key, result);
      return result;
    } finally {
      visiting.delete(key);
    }
  }
  return read;
}

export default function LiveExamWorkbook({ workbook, value, onChange }) {
  const [index, setIndex] = useState(0);
  const [focused, setFocused] = useState(null);
  const grid = useRef(null);
  const sheet = workbook[index];
  const read = useMemo(() => calculate(workbook, value), [workbook, value]);
  function rawAt(address) {
    return value?.[index]?.[address] ?? sheet.cells[address] ?? '';
  }
  function change(address, text) {
    const edits = workbook.map((_, i) => ({ ...value?.[i] }));
    if (text === (sheet.cells[address] ?? '')) delete edits[index][address];
    else edits[index][address] = text;
    if (new TextEncoder().encode(JSON.stringify(edits)).length > 43000) return false;
    onChange(edits.some(cells => Object.keys(cells).length) ? edits : null);
    return true;
  }
  const [sizeError, setSizeError] = useState(false);
  return <section className="border rounded my-3 p-2" aria-label="Bảng tính bài làm">
    <div className="d-flex flex-wrap gap-2 mb-2" aria-label="Trang tính">
      {workbook.map(({ name }, i) => <Button key={i} type="button" size="sm"
        variant={index === i ? 'primary' : 'outline-secondary'} aria-pressed={index === i}
        onClick={() => { setIndex(i); setFocused(null); }}>{name}</Button>)}
    </div>
    <Form.Control className="mb-2" readOnly aria-label="Nội dung ô đang chọn"
      value={focused ? focused + '   ' + rawAt(focused) : ''} placeholder="Chọn một ô để xem nội dung hoặc công thức" />
    {sizeError && <p className="text-danger small" role="alert">Bài làm đã đạt giới hạn dữ liệu. Giảm nội dung trước khi nhập thêm.</p>}
    <div ref={grid} className="exam-workbook-grid">
      <Table size="sm" bordered className="mb-0">
        <thead><tr><th scope="col">#</th>{Array.from({ length: sheet.cols }, (_, i) =>
          <th key={i} scope="col">{columnName(i + 1)}</th>)}</tr></thead>
        <tbody>{Array.from({ length: sheet.rows }, (_, i) => <tr key={i}>
          <th scope="row">{i + 1}</th>
          {Array.from({ length: sheet.cols }, (_, j) => {
            const address = columnName(j + 1) + (i + 1), raw = rawAt(address);
            let display = raw;
            if (raw.startsWith('=') && focused !== address) {
              try { display = String(read({ sheet: sheet.name, row: i + 1, col: j + 1 }) ?? ''); }
              catch { display = '#ERROR!'; }
            }
            return <td key={j} className="p-0">
              <input className="exam-workbook-cell" aria-label={sheet.name + ' ' + address} data-cell={address}
                readOnly={!onChange} value={display} maxLength={500}
                onFocus={() => setFocused(address)} onBlur={() => setFocused(null)}
                onChange={event => setSizeError(!change(address, event.target.value))}
                onKeyDown={event => {
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  const row = i + 1 + (event.shiftKey ? -1 : 1);
                  grid.current?.querySelector('[data-cell="' + columnName(j + 1) + row + '"]')?.focus();
                }}
                onPaste={event => {
                  if (!onChange) return;
                  const text = event.clipboardData.getData('text/plain');
                  if (!text.includes('\t') && !text.includes('\n')) return;
                  event.preventDefault();
                  const edits = workbook.map((_, k) => ({ ...value?.[k] }));
                  text.replace(/\r/g, '').replace(/\n$/, '').split('\n').slice(0, sheet.rows - i).forEach((row, r) => {
                    row.split('\t').slice(0, sheet.cols - j).forEach((cell, c) => {
                      const key = columnName(j + c + 1) + (i + r + 1);
                      if (cell === (sheet.cells[key] ?? '')) delete edits[index][key];
                      else edits[index][key] = cell.slice(0, 500);
                    });
                  });
                  const tooLarge = new TextEncoder().encode(JSON.stringify(edits)).length > 43000;
                  setSizeError(tooLarge);
                  if (!tooLarge) onChange(edits.some(cells => Object.keys(cells).length) ? edits : null);
                }} />
            </td>;
          })}
        </tr>)}</tbody>
      </Table>
    </div>
    {onChange && <small className="text-body-secondary d-block mt-2">Nhập trực tiếp vào ô, nhập = để viết công thức, hoặc dán một vùng ô. Enter chuyển xuống dòng tiếp theo.</small>}
  </section>;
}
