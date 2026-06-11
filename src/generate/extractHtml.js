'use strict';

function extractHtml(text) {
  const fenced = text.match(/```html\s*\n([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();

  let start = text.search(/<!DOCTYPE html/i);
  if (start === -1) start = text.search(/<html[\s>]/i);
  const end = text.toLowerCase().lastIndexOf('</html>');
  if (start === -1 || end === -1 || end < start) {
    throw new Error('no complete HTML document found in model response');
  }
  return text.slice(start, end + '</html>'.length).trim();
}

module.exports = { extractHtml };
