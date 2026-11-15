import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import 'mathjax-full/js/input/tex/AllPackages.js';

RegisterHTMLHandler(liteAdaptor());
// Compile only: no network extensions, HTML commands, or SVG execution.
const math = mathjax.document('', { InputJax: new TeX({
  packages: ['base', 'ams', 'newcommand', 'mathtools', 'textmacros', 'boldsymbol', 'unicode'],
  maxBuffer: 20000, maxMacros: 1000
}) });
const markdown = unified().use(remarkParse).use(remarkMath).use(remarkGfm);
const error = message => Object.assign(new Error(message), { status: 422, code: 'EXPORT_MATH_UNSUPPORTED' });
const supers = Object.fromEntries([...'-+()=0123456789in'].map((c, i) => [c, [...'⁻⁺⁽⁾⁼⁰¹²³⁴⁵⁶⁷⁸⁹ⁱⁿ'][i]]));
const subs = Object.fromEntries([...'-+()=0123456789aehijklmnoprstuvx'].map((c, i) => [c, [...'₋₊₍₎₌₀₁₂₃₄₅₆₇₈₉ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ'][i]]));
function script(text, upper) {
  const map = upper ? supers : subs;
  const compact = text.replace(/\s/g, '');
  return [...compact].every(c => map[c]) ? [...compact].map(c => map[c]).join('') : (upper ? '^(' : '_(') + text + ')';
}
function mathText(node) {
  if (node.kind === 'merror') throw error('An equation could not be parsed. Correct it in the editor before exporting.');
  const c = (node.childNodes || []).map(mathText);
  switch (node.kind) {
    case 'text': return node.getText();
    case 'mi': {
      const value = c.join('');
      if (node.attributes?.get('mathvariant') === 'double-struck') return [...value].map(char => ({ C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' }[char] || char)).join('');
      return value;
    }
    case 'mfrac': return String(node.attributes?.get('linethickness')) === '0'
      ? 'binom(' + c[0] + ', ' + c[1] + ')' : '(' + c[0] + ')/(' + c[1] + ')';
    case 'msqrt': return '√(' + c.join('') + ')';
    case 'mroot': return 'root(' + c[1] + '; ' + c[0] + ')';
    case 'msup': return c[0] + script(c[1], true);
    case 'msub': return c[0] + script(c[1], false);
    case 'msubsup': return c[0] + script(c[1], false) + script(c[2], true);
    case 'munder': return c[0] + script(c[1], false);
    case 'mover': {
      if (c[1] === '→') return 'vec(' + c[0] + ')';
      if (['¯', '‾', '―'].includes(c[1])) return 'overline(' + c[0] + ')';
      if (['^', 'ˆ'].includes(c[1])) return 'hat(' + c[0] + ')';
      return c[0] + script(c[1], true);
    }
    case 'munderover': return c[0] + script(c[1], false) + script(c[2], true);
    case 'mtable': return c.join('; ');
    case 'mtr': case 'mlabeledtr': return '[' + c.join(', ') + ']';
    case 'mspace': return ' ';
    case 'mphantom': case 'annotation': case 'annotation-xml': return '';
    default: return c.join('');
  }
}

export function readableMath(source) {
  if (source.length > 20000) throw error('This equation is too long to export. Split it into smaller expressions.');
  try {
    return mathText(math.convert(source, { display: true, end: 20 })).replace(/[\u2061-\u2064]/g, '');
  } catch (cause) {
    if (cause.code === 'EXPORT_MATH_UNSUPPORTED') throw cause;
    throw error('An equation could not be parsed. Correct it in the editor before exporting.');
  }
}

// Balanced lexer protects TeX before Markdown consumes backslashes/underscores.
// MathJax parses each fragment, including nested groups and matrix environments.
function protectMath(source) {
  const values = [];
  const put = value => { const key = 'MATHLENSFORMULA' + values.length + 'TOKEN'; values.push(value); return key; };
  let out = '', i = 0;
  while (i < source.length) {
    if (!['\\', '$'].includes(source[i]) && !['_', '^'].includes(source[i + 1])) { out += source[i++]; continue; }
    const tail = source.slice(i);
    // A second price in a word problem is not a closing math delimiter.
    if (/^\$\d[\d,.]*(?:\s|$)/.test(tail)) { out += put('$'); i++; continue; }
    const delimiter = tail.startsWith('$$') ? '$$' : tail.startsWith('$') && !tail.startsWith('$ ') ? '$'
      : tail.startsWith('\\[') ? '\\]' : tail.startsWith('\\(') ? '\\)' : null;
    if (delimiter) {
      const open = delimiter === '$' ? 1 : 2;
      const end = source.indexOf(delimiter, i + open);
      if (end >= 0) { out += put(readableMath(source.slice(i + open, end))); i = end + delimiter.length; continue; }
      if (delimiter !== '$' || /\\[a-zA-Z]|[_^]/.test(tail)) throw error('An equation delimiter is incomplete.');
    }
    if (tail.startsWith('\\begin{')) {
      const env = tail.match(/^\\begin\{([a-zA-Z*]+)\}/)?.[1];
      const closing = '\\end{' + env + '}', end = source.indexOf(closing, i);
      if (!env || end < 0) throw error('A mathematical environment is incomplete.');
      out += put(readableMath(source.slice(i, end + closing.length))); i = end + closing.length; continue;
    }
    const token = tail.match(/^\\[a-zA-Z]+|^\\[%&#_{}$]|^[\p{L}\p{N}][_^]/u);
    if (token) {
      let end = i + token[0].length;
      if (/[_^]$/.test(token[0])) end--;
      for (;;) {
        const ws = source.slice(end).match(/^[ \t]*/)[0].length;
        const pos = end + ws;
        if ('{['.includes(source[pos] || '\0')) {
          const close = source[pos] === '{' ? '}' : ']';
          let depth = 1, k = pos + 1;
          while (k < source.length && depth) {
            if (source[k] === '\\') { k += 2; continue; }
            if (source[k] === source[pos]) depth++;
            if (source[k] === close) depth--;
            k++;
          }
          if (depth) throw error('An equation has an unmatched bracket.');
          end = k; continue;
        }
        if (source[pos] === '^' || source[pos] === '_') {
          end = pos + 1;
          if (source[end] !== '{') end++;
          continue;
        }
        break;
      }
      const raw = source.slice(i, end);
      if (/^\\(?:left|right|big|Big|bigg|Bigg)$/.test(raw)) { i = end; continue; }
      out += put(readableMath(raw)); i = end; continue;
    }
    out += source[i++];
  }
  return { source: out, values };
}

export function exportDocument(value) {
  const text = String(value || '');
  if (text.length > 500000) throw error('This export is too large. Split it into smaller documents.');
  const protectedText = protectMath(text);
  const restore = text => text.replace(/MATHLENSFORMULA(\d+)TOKEN/g, (_, i) => protectedText.values[Number(i)] ?? '');
  const tree = markdown.parse(protectedText.source);
  function inline(nodes, style = {}) {
    return nodes.flatMap(n => {
      if (n.type === 'strong' || n.type === 'emphasis') return inline(n.children, { ...style, [n.type === 'strong' ? 'bold' : 'italic']: true });
      if (n.children) return inline(n.children, style);
      if (n.type === 'break') return [{ text: '\n', ...style }];
      if (n.type === 'inlineMath') return [{ text: readableMath(n.value), ...style }];
      if (n.type === 'html') return [];
      return [{ text: restore(n.value || n.alt || ''), ...style }];
    });
  }
  function blocks(nodes) {
    return nodes.flatMap(n => {
      if (n.type === 'table') return [{ type: 'table', rows: n.children.map(row => row.children.map(cell => inline(cell.children))) }];
      if (n.type === 'list') return n.children.flatMap((item, index) => {
        const list = blocks(item.children);
        if (list[0]?.runs) list[0].runs.unshift({ text: n.ordered ? String((n.start || 1) + index) + '. ' : '• ' });
        return list;
      });
      if (n.type === 'blockquote') return blocks(n.children);
      if (n.type === 'thematicBreak' || n.type === 'html' || n.type === 'definition') return [];
      return [{ type: n.type === 'heading' ? 'heading' : 'paragraph', level: n.depth,
        runs: n.children ? inline(n.children) : [{ text: n.type === 'math' ? readableMath(n.value) : restore(n.value || '') }] }];
    });
  }
  return blocks(tree.children);
}
export const readableText = value => exportDocument(value).map(n => n.type === 'table'
  ? n.rows.map(r => r.map(c => c.map(v => v.text).join('')).join(' | ')).join('\n')
  : n.runs.map(r => r.text).join('')).join('\n\n');

export function blockContent(block, scan) {
  if (scan.exportRepresentation === 'latex' && block.edited && block.latex) {
    const prose = readableText(block.text || '');
    const before = readableText(block.originalLatex || '');
    const after = readableText(block.latex);
    if (before && prose.includes(before)) return prose.replace(before, after);
    return prose ? prose + '\n\nEdited equation: ' + after : after;
  }
  return block.text || block.markdown || block.latex || '';
}
