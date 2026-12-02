'use strict';
// Browser stand-in for node's `fs` inside ExcelJS (see ../exceljsLean.ts): file I/O is node-only; the export writes
// the workbook to a buffer (`workbook.xlsx.writeBuffer`).
function unsupported() {
  throw new Error('File-system access is not available in the browser.');
}
module.exports = {
  readFile: unsupported,
  createReadStream: unsupported,
  createWriteStream: unsupported,
  exists: (_path, cb) => cb(false),
};
