// Which stored documents the Mac app may hand to their program (F-065). Anyone with a login can upload a file of any
// kind; opening a script (.command, .sh …) or an app would run it with the rights of whoever clicks. Only these document
// kinds are opened; any other file is shown in the Finder instead.
const DOKUMENTARTEN = new Set(['pdf', 'png', 'jpg', 'jpeg', 'tif', 'tiff', 'heic', 'heif', 'webp', 'gif', 'bmp',
  'txt', 'csv', 'xml', 'md', 'rtf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'eml', 'ics', 'vcf']);

const oeffnenErlaubt = (name) => {
  const m = /\.([a-z0-9]+)$/i.exec(String(name ?? ''));
  return !!m && DOKUMENTARTEN.has(m[1].toLowerCase());
};

module.exports = { oeffnenErlaubt, DOKUMENTARTEN };
