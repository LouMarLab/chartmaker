'use strict';
// Minimal `process` (and `setImmediate`) for ExcelJS and readable-stream in the browser (see ../exceljsLean.ts).
function nextTick(fn) {
  const args = Array.prototype.slice.call(arguments, 1);
  queueMicrotask(() => fn.apply(null, args));
}
function setImmediate(fn) {
  const args = Array.prototype.slice.call(arguments, 1);
  return setTimeout(() => fn.apply(null, args), 0);
}
module.exports = {
  browser: true,
  env: {},
  argv: [],
  version: '',
  versions: {},
  platform: 'browser',
  nextTick,
  setImmediate,
  emitWarning() {},
  cwd: () => '/',
};
