'use strict';
// Browser stand-in for node's `crypto` inside ExcelJS (see ../exceljsLean.ts). ExcelJS needs it only to hash the
// password of a protected sheet (`worksheet.protect(password)`), which Chartmaker never calls.
function unsupported() {
  throw new Error('Password-protected sheets are not supported in the browser build of the Excel export.');
}
module.exports = { createHash: unsupported, getHashes: () => [], randomBytes: unsupported };
