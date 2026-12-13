/**
 * A source where every `s` except the last is a local binding that shadows the
 * CSS module import, not the import itself (#116). The passes over a file
 * must count only `s.inClosure`.
 */
export const SHADOWED = `import s from './x.module.css';
const join = (s) => s.join(' ');
function f({ s }) { return s.fromDestructured; }
try {} catch (s) { s.message; }
{ const s = []; s.fromBlock; s['fromBlockBracket']; s[key]; fn(s); }
class K { m(s) { return s.fromMethod; } }
const real = () => s.inClosure;`;
