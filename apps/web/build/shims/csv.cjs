'use strict';
// Browser stand-in for ExcelJS's CSV module (see ../exceljsLean.ts): Chartmaker writes CSV itself, so ExcelJS's
// `workbook.csv` (and its `fast-csv` dependency) is left out of the bundle.
class CSV {
  constructor(workbook) {
    this.workbook = workbook;
  }
  read() {
    throw new Error('CSV through ExcelJS is not included in this build.');
  }
  write() {
    throw new Error('CSV through ExcelJS is not included in this build.');
  }
}
module.exports = CSV;
