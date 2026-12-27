// Source checks compare code, not layout: returns the file without the optional whitespace outside strings,
// so the same check passes for dense and for formatted source files.
import fs from 'node:fs';
export const tight = source => source.split(/('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`|\/\/.*|\/\*[\s\S]*?\*\/)/)
  .map((part, i) => i % 2 ? part : part.replace(/\s+/g, ' ').replace(/ ?([^\w$\s]) ?/g, '$1')).join('');
export const tightFile = path => tight(fs.readFileSync(path, 'utf8'));
