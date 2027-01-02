import { Linter } from 'eslint'
import parser from '@typescript-eslint/parser'
import fs from 'node:fs'
const linter = new Linter()
const output = []
for (const [index, [extension, text]] of JSON.parse(fs.readFileSync(0,'utf8')).entries()) {
  const errors = linter.verify(text, {
    files:['**/*.{js,mjs,cjs,jsx,ts,tsx}'],
    languageOptions:{
      ...(extension.startsWith('ts') ? {parser} : {}),
      parserOptions:{ecmaFeatures:{jsx:true}},
      sourceType:extension==='cjs'?'commonjs':'module'
    },
    rules:{complexity:['warn',10],'no-debugger':'error','no-unreachable':'error','no-dupe-keys':'error',
           'no-constant-condition':'error','eqeqeq':'warn','no-duplicate-imports':'error'}
  },{filename:'source.'+extension,allowInlineConfig:false})
  for(const error of errors.slice(0,200)){
    output.push({index,line:error.line,originalSeverity:error.severity,rule:error.ruleId||'syntax',message:error.message})
    if(output.length>=2000)break
  }
  if(output.length>=2000)break
}
process.stdout.write(JSON.stringify(output))
