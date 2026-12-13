const ExcelJS = require('exceljs');
const JSZip = require('jszip');

const MAX_ROWS = 100;
const MAX_COLS = 26;
function invalid(message) { throw Object.assign(new Error(message), { status: 400 }); }
function checkCells(cells, rows, cols) {
  if (!cells || typeof cells !== 'object' || Array.isArray(cells) ||
      Buffer.byteLength(JSON.stringify(cells)) > 44000 ||
      !Object.entries(cells).every(([address, value]) => {
        const match = /^([A-Z])([1-9][0-9]{0,2})$/.exec(address);
        return match && Number(match[2]) <= rows && match[1].charCodeAt(0) - 64 <= cols &&
          typeof value === 'string' && value.length <= 500;
      })) invalid('Dữ liệu bảng tính vượt giới hạn hoặc không hợp lệ.');
  return cells;
}
function validateWorkbook(workbook) {
  if (!Array.isArray(workbook) || !workbook.length || workbook.length > 5 ||
      Buffer.byteLength(JSON.stringify(workbook)) > 48000) invalid('Mẫu cần từ 1 đến 5 trang tính, tối đa 48 KB dữ liệu ô.');
  return workbook.map((sheet) => {
    const { name, rows, cols, cells } = sheet || {};
    if (typeof name !== 'string' || !name.trim() || name.length > 31 ||
        !Number.isInteger(rows) || rows < 1 || rows > MAX_ROWS ||
        !Number.isInteger(cols) || cols < 1 || cols > MAX_COLS) invalid('Trang tính tối đa 100 dòng và 26 cột.');
    return { name, rows, cols, cells: checkCells(cells, rows, cols) };
  });
}
function validateEdits(workbook, answer) {
  if (!Array.isArray(answer) || answer.length !== workbook.length ||
      Buffer.byteLength(JSON.stringify(answer)) > 48000) invalid('Bài làm bảng tính không hợp lệ hoặc quá lớn.');
  const changes = answer.map((cells, index) => checkCells(cells, workbook[index].rows, workbook[index].cols));
  return changes.some(cells => Object.keys(cells).length) ? changes : null;
}
async function importWorkbook(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const entries = Object.values(zip.files);
  if (!zip.file('xl/workbook.xml') || entries.length > 200 ||
      entries.reduce((size, part) => size + (part._data?.uncompressedSize || 0), 0) > 8 * 1024 * 1024) {
    invalid('Tệp XLSX không hợp lệ hoặc quá lớn.');
  }
  const source = new ExcelJS.Workbook();
  await source.xlsx.load(buffer);
  return validateWorkbook(source.worksheets.map((sheet) => {
    if (sheet.rowCount > MAX_ROWS || sheet.columnCount > MAX_COLS) invalid('Trang tính tối đa 100 dòng và 26 cột.');
    const cells = {};
    sheet.eachRow(row => row.eachCell(cell => {
      cells[cell.address] = cell.formula ? '=' + cell.formula : cell.text;
    }));
    return { name: sheet.name, rows: Math.min(MAX_ROWS, Math.max(sheet.rowCount + 8, 16)),
      cols: Math.min(MAX_COLS, Math.max(sheet.columnCount + 3, 8)), cells };
  }));
}
module.exports = { importWorkbook, validateWorkbook, validateEdits };
