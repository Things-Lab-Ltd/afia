// CSV that opens cleanly in Excel and Google Sheets.
// - UTF-8 with a BOM so ₦ and names with accents show right in Excel.
// - Cells starting with = + - @ (or tab/CR) are prefixed with ' so a customer named "=HYPERLINK(...)"
//   can't run as a formula on the owner's computer.
const BOM = "﻿";

const cell = (value) => {
  if (value === null || value === undefined) return "";
  let s = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const row = (values) => `${values.map(cell).join(",")}\r\n`;

module.exports = { BOM, cell, row };
