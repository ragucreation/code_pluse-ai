import ts from 'typescript'
import fs from 'node:fs'

const files = JSON.parse(fs.readFileSync(0, 'utf8'))
const rows = []
for (const [path, text] of Object.entries(files)) {
  const source = ts.createSourceFile(path,text,ts.ScriptTarget.Latest)
  function visit(node) {
    let spec
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) spec=node.moduleSpecifier
    if (ts.isCallExpression(node) && (node.expression.kind===ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text==='require'))) spec=node.arguments[0]
    if (spec && ts.isStringLiteral(spec) && spec.text.startsWith('.') && spec.text.length<=300 && rows.length<5000)
      rows.push([path,spec.text,source.getLineAndCharacterOfPosition(spec.getStart(source)).line+1])
    ts.forEachChild(node,visit)
  }
  visit(source)
}
process.stdout.write(JSON.stringify(rows))
