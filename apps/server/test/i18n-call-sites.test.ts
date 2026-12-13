// UI i18n guard (call sites): every key the web app hands to a translator exists in the dictionaries.
// The parity guard next to this file only looks at the dictionaries, so a key that is asked for but never defined (the Network
// tab's `network.task.design`, a power room's `power.rooms.conflict.room`) reached the interface as the raw key. This guard
// resolves each translator call with the TypeScript checker:
//   · literal keys (`t('shell.title')`) must exist;
//   · template keys whose parts are literal unions (`t(`network.task.${tab}`)`) are expanded and each key must exist;
//   · a key built from a plain `string` cannot be checked statically. What is static of it (`energy.warning.`) must lead to at
//     least one defined key, and the sites are counted against a budget: a new one fails here, so it is either given a
//     literal-union type or the budget is raised deliberately;
//   · keys kept in tables and variables (`{ label: 'shell.nav.layout' }`, a core `messageKey`) cannot be followed to a call:
//     every string literal in the web and core sources that is shaped like a key has to be one.
// Only translators are followed: the result of `useT()` / a binding of `useI18n()`, an import of `t` from the i18n module, an
// alias of one of those, and local wrappers of the form `(key) => t('prefix.' + key)`.
import ts from 'typescript';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const REPO = resolve(import.meta.dirname, '../../..');
const WEB = join(REPO, 'apps/web');
const SRC = join(WEB, 'src');
const CORE = join(REPO, 'packages/core/src');
const I18N_MODULE = join(SRC, 'i18n', 'index.ts');
/**
 * Dynamic keys built from a plain `string` that the checker cannot expand (122 sites when this guard was written: values that
 * reach a `string`-typed parameter from core unions). Lower it when a site is given a literal-union type; raise it only with a
 * reason in the commit.
 */
const UNRESOLVED_BUDGET = 122;
/** String literals shaped like a key that are not keys. Add one only with a reason. */
const NON_KEY_LITERALS = [
  // field paths reported by validateProjectFile (packages/core/src/model/projectFile.ts)
  'network.scaleOut.closWiring', 'network.scaleOut.fabric',
];

/** A translator: the key is wrapped in `prefix` / `suffix`, and it is the `keyArg`-th argument. */
type Translator = { prefix: string; suffix: string; keyArg: number };
let program: ts.Program;
let checker: ts.TypeChecker;
let en: Record<string, string>;

const callTo = (node: ts.Expression | undefined, name: string) => !!node && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name;

/** Module file an import declaration resolves to. */
const importedFile = (declaration: ts.ImportDeclaration): string | undefined => {
  const symbol = checker.getSymbolAtLocation(declaration.moduleSpecifier);
  const target = symbol && (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol);
  return target?.declarations?.[0]?.getSourceFile().fileName;
};

/**
 * The translator an identifier stands for, or undefined when the identifier is an unrelated function (modules define their own
 * `t(label)` lookups). A wrapper adds its prefix / suffix around the key it is given.
 */
const translatorOf = (id: ts.Identifier, seen = new Set<ts.Declaration>()): Translator | undefined => {
  const symbol = checker.getSymbolAtLocation(id);
  const declaration = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
  if (!declaration || seen.has(declaration)) return undefined;
  seen.add(declaration);
  if (ts.isVariableDeclaration(declaration) && declaration.initializer) {
    const init = declaration.initializer;
    if (callTo(init, 'useT')) return { prefix: '', suffix: '', keyArg: 0 };
    if (ts.isIdentifier(init)) return translatorOf(init, seen);
    const fn = ts.isArrowFunction(init) || ts.isFunctionExpression(init) ? init : undefined;
    const [parameter] = fn?.parameters ?? [];
    if (fn && parameter && ts.isIdentifier(parameter.name)) {
      const key = parameter.name.text;
      const statement = ts.isBlock(fn.body) ? fn.body.statements : [];
      const body = ts.isBlock(fn.body) ? (statement.length === 1 && ts.isReturnStatement(statement[0]) ? statement[0].expression : undefined) : fn.body;
      const argument = body && ts.isCallExpression(body) ? body.arguments[0] : undefined;
      if (argument) {
        const inner = body && ts.isCallExpression(body) && ts.isIdentifier(body.expression) ? translatorOf(body.expression, seen) : undefined;
        const around = inner && keyAround(argument, key);
        if (inner && around) return { prefix: inner.prefix + around.prefix, suffix: around.suffix + inner.suffix, keyArg: 0 };
      }
    }
  }
  if (ts.isBindingElement(declaration) && ts.isObjectBindingPattern(declaration.parent)) {
    const owner = declaration.parent.parent;
    // `const { t } = useI18n()` — the other bindings (num, date, …) are formatters, not translators
    const bound = [declaration.propertyName, declaration.name].find((name): name is ts.Identifier => !!name && ts.isIdentifier(name));
    if (ts.isVariableDeclaration(owner) && callTo(owner.initializer, 'useI18n') && bound?.text === 't') return { prefix: '', suffix: '', keyArg: 0 };
  }
  if (ts.isImportSpecifier(declaration) || ts.isImportClause(declaration)) {
    let node: ts.Node = declaration;
    while (node.parent && !ts.isImportDeclaration(node)) node = node.parent;
    if (ts.isImportDeclaration(node) && importedFile(node) === I18N_MODULE) {
      // `t(key, params)` takes the key first; `translate(locale, key, params)` takes it second. The module's formatters take none.
      const imported = ts.isImportSpecifier(declaration) ? (declaration.propertyName ?? declaration.name).text : declaration.name?.text;
      if (imported === 't') return { prefix: '', suffix: '', keyArg: 0 };
      if (imported === 'translate') return { prefix: '', suffix: '', keyArg: 1 };
    }
  }
  return undefined;
};

/** How a wrapper's argument wraps its parameter: `'prefix.' + key`, `key + '.suffix'`, `` `prefix.${key}` ``. */
const keyAround = (arg: ts.Expression | undefined, key: string): { prefix: string; suffix: string } | undefined => {
  if (!arg) return undefined;
  const isKey = (node: ts.Expression) => ts.isIdentifier(node) && node.text === key;
  if (ts.isBinaryExpression(arg) && arg.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    if (ts.isStringLiteral(arg.left) && isKey(arg.right)) return { prefix: arg.left.text, suffix: '' };
    if (isKey(arg.left) && ts.isStringLiteral(arg.right)) return { prefix: '', suffix: arg.right.text };
  }
  if (ts.isTemplateExpression(arg) && arg.templateSpans.length === 1 && isKey(arg.templateSpans[0].expression)) {
    return { prefix: arg.head.text, suffix: arg.templateSpans[0].literal.text };
  }
  return undefined;
};

/** The string values a type can take when it is a finite union of string / number literals; otherwise undefined. */
const literalValues = (type: ts.Type): string[] | undefined => {
  const out: string[] = [];
  for (const part of type.isUnion() ? type.types : [type]) {
    if (part.isStringLiteral()) out.push(part.value);
    else if (part.isNumberLiteral()) out.push(String(part.value));
    else return undefined;
  }
  return out;
};

/**
 * String values of `IDENT[key]` and `IDENT[key].member` when IDENT is a const initialised with an object literal whose values
 * (or whose values' `member`) are all string literals — the label tables the interface keeps (DOMAIN_KEY, palette, …).
 */
const literalMapValues = (arg: ts.Expression): string[] | undefined => {
  const members: string[] = [];
  let node: ts.Expression = arg;
  while (ts.isPropertyAccessExpression(node)) { members.unshift(node.name.text); node = node.expression; }
  if (!ts.isElementAccessExpression(node) || !ts.isIdentifier(node.expression)) return undefined;
  const declaration = checker.getSymbolAtLocation(node.expression)?.valueDeclaration;
  if (!declaration || !ts.isVariableDeclaration(declaration) || !declaration.initializer || !ts.isObjectLiteralExpression(declaration.initializer)) return undefined;
  const unwrap = (value: ts.Expression): ts.Expression => ts.isParenthesizedExpression(value) || ts.isAsExpression(value) || ts.isSatisfiesExpression(value) ? unwrap(value.expression) : value;
  const out: string[] = [];
  for (const property of declaration.initializer.properties) {
    if (!ts.isPropertyAssignment(property)) return undefined;
    let value = unwrap(property.initializer);
    for (const member of members) {
      if (!ts.isObjectLiteralExpression(value)) return undefined;
      const next = value.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText().replace(/^['"]|['"]$/g, '') === member);
      if (!next) return undefined;
      value = unwrap(next.initializer);
    }
    if (ts.isStringLiteral(value)) out.push(value.text); else return undefined;
  }
  return out;
};

/** Keys a translator argument can evaluate to: each alternative is a list of parts; undefined when it cannot be resolved. */
const keyAlternatives = (arg: ts.Node): string[][][] | undefined => {
  if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) return [[[arg.text]]];
  if (ts.isTemplateExpression(arg)) {
    const parts: string[][] = [[arg.head.text]];
    for (const span of arg.templateSpans) {
      const values = literalValues(checker.getTypeAtLocation(span.expression)) ?? literalMapValues(span.expression);
      if (!values) return undefined;
      parts.push(values, [span.literal.text]);
    }
    return [parts];
  }
  if (ts.isParenthesizedExpression(arg) || ts.isAsExpression(arg) || ts.isSatisfiesExpression(arg) || ts.isNonNullExpression(arg) || ts.isTypeAssertionExpression(arg)) return keyAlternatives(arg.expression);
  const either = (left: ts.Node, right: ts.Node) => {
    const a = keyAlternatives(left), b = keyAlternatives(right);
    return a && b ? [...a, ...b] : undefined;
  };
  if (ts.isConditionalExpression(arg)) return either(arg.whenTrue, arg.whenFalse);
  if (ts.isBinaryExpression(arg) && (arg.operatorToken.kind === ts.SyntaxKind.BarBarToken || arg.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)) return either(arg.left, arg.right);
  const values = literalValues(checker.getTypeAtLocation(arg)) ?? (ts.isExpression(arg) ? literalMapValues(arg) : undefined);
  return values ? values.map((value) => [[value]]) : undefined;
};

/**
 * The leading text of a key that could not be resolved, when it has one (`` `a.b.${x}` ``, `'a.b.' + x`, or either branch of a
 * conditional / fallback): a dictionary key has to exist under it. Empty when nothing of the key is static.
 */
const staticPrefixes = (arg: ts.Node): string[] => {
  if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) return [arg.text];
  if (ts.isTemplateExpression(arg)) return [arg.head.text];
  if (ts.isParenthesizedExpression(arg) || ts.isAsExpression(arg) || ts.isSatisfiesExpression(arg) || ts.isNonNullExpression(arg) || ts.isTypeAssertionExpression(arg)) return staticPrefixes(arg.expression);
  if (ts.isConditionalExpression(arg)) return [...staticPrefixes(arg.whenTrue), ...staticPrefixes(arg.whenFalse)];
  if (ts.isBinaryExpression(arg)) {
    if (arg.operatorToken.kind === ts.SyntaxKind.BarBarToken || arg.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) return [...staticPrefixes(arg.left), ...staticPrefixes(arg.right)];
    if (arg.operatorToken.kind === ts.SyntaxKind.PlusToken && ts.isStringLiteral(arg.left)) return [arg.left.text];
  }
  return [];
};
const expand = (parts: string[][]) => parts.reduce((keys, part) => keys.flatMap((key) => part.map((piece) => key + piece)), ['']);

beforeAll(async () => {
  const configPath = join(WEB, 'tsconfig.json');
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, WEB, { noEmit: true, skipLibCheck: true }, configPath);
  program = ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options });
  checker = program.getTypeChecker();
  en = {};
  for (const file of readdirSync(join(SRC, 'i18n', 'locales', 'en')).filter((f) => f.endsWith('.ts')).sort()) {
    Object.assign(en, (await import(pathToFileURL(join(SRC, 'i18n', 'locales', 'en', file)).href) as { default: Record<string, string> }).default);
  }
}, 120000);

describe('UI i18n call sites', () => {
  it('the dictionaries were loaded and the web sources are part of the program', () => {
    expect(Object.keys(en).length).toBeGreaterThan(6000);
  });

  it('every string literal shaped like a key is one — keys kept in tables and variables, in the web and in core', () => {
    const namespaces = new Set(Object.keys(en).map((key) => key.split('.')[0]));
    const sources = (root: string) => (readdirSync(root, { recursive: true }) as string[]).map((name) => join(root, name)).filter((path) => /\.tsx?$/.test(path));
    const files = [...sources(SRC).filter((path) => !path.startsWith(join(SRC, 'i18n') + '/')), ...sources(CORE)];
    const notKeys: string[] = [];
    let shaped = 0;
    for (const path of files) {
      const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
      const visit = (node: ts.Node) => {
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
          const text = node.text;
          const parts = text.split('.');
          // a namespace and at least two more segments (`shell.nav.layout`); never a command id (`drawings.next`), a form path or a key prefix (`cabling.map.`)
          if (parts.length >= 3 && namespaces.has(parts[0]) && /^[\w.-]+$/.test(text) && !text.endsWith('.')) {
            shaped++;
            if (!(text in en) && !NON_KEY_LITERALS.includes(text)) notKeys.push(`${text}  (${path.slice(REPO.length + 1)}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1})`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(file);
    }
    expect(shaped, 'key-shaped literals seen').toBeGreaterThan(1000);
    expect(notKeys, `string literals shaped like a key that the dictionaries do not define:\n${notKeys.join('\n')}`).toEqual([]);
    for (const allowed of NON_KEY_LITERALS) expect(allowed in en, `${allowed} is a key now: drop it from NON_KEY_LITERALS`).toBe(false);
  });

  it('every key handed to a translator exists (literal keys and template keys with literal-union parts)', () => {
    const missing: string[] = [];
    const unresolved: string[] = [];
    const deadPrefix: string[] = [];
    const dictionaryKeys = Object.keys(en);
    let literal = 0, templated = 0;
    const location = (node: ts.Node) => {
      const file = node.getSourceFile();
      return `${file.fileName.slice(SRC.length + 1)}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
    };
    for (const file of program.getSourceFiles()) {
      if (!file.fileName.startsWith(SRC + '/') || file.fileName.startsWith(join(SRC, 'i18n') + '/')) continue;
      // wrappers first: their own translator call has the parameter as its key and is not a call site
      const wrapperBodies = new Set<ts.Node>();
      const wrappers = (node: ts.Node) => {
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) {
          const inner = translatorOf(node.name);
          if (inner && (inner.prefix || inner.suffix)) wrapperBodies.add(node.initializer.body);
        }
        ts.forEachChild(node, wrappers);
      };
      wrappers(file);
      const insideWrapper = (node: ts.Node) => { for (let p: ts.Node | undefined = node; p; p = p.parent) if (wrapperBodies.has(p)) return true; return false; };
      const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && !insideWrapper(node)) {
          const translator = translatorOf(node.expression);
          if (translator && node.arguments[translator.keyArg]) {
            const arg = node.arguments[translator.keyArg];
            const alternatives = keyAlternatives(arg);
            const where = `${location(node)}  ${arg.getText().slice(0, 80)}`;
            if (!alternatives) {
              unresolved.push(where);
              // what is static of the key must at least lead to a defined key
              for (const prefix of staticPrefixes(arg)) {
                const under = translator.prefix + prefix + translator.suffix;
                if (!dictionaryKeys.some((key) => key.startsWith(under))) { deadPrefix.push(`${where}  →  no key under "${under}"`); break; }
              }
            } else {
              const template = ts.isTemplateExpression(arg) || ts.isConditionalExpression(arg) || !(ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg));
              for (const parts of alternatives) for (const key of expand(parts)) {
                if (template) templated++; else literal++;
                if (!(translator.prefix + key + translator.suffix in en)) missing.push(`${where}  →  ${translator.prefix + key + translator.suffix}`);
              }
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(file);
    }
    expect(literal, 'literal keys checked').toBeGreaterThan(4000);
    expect(templated, 'template keys checked').toBeGreaterThan(1500);
    expect(missing, `keys asked for but not defined in en:\n${missing.join('\n')}`).toEqual([]);
    expect(deadPrefix, `no dictionary key under the static part of a dynamic key:\n${deadPrefix.join('\n')}`).toEqual([]);
    expect(unresolved.length, `dynamic keys built from a plain string (cannot be checked statically):\n${unresolved.join('\n')}`).toBeLessThanOrEqual(UNRESOLVED_BUDGET);
  });
});
