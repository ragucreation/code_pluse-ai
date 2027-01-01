import type {Result} from './ScanCard'

type Step={file:number,line:number,name:string,kind:string}
type Link={a:number,b:number,line:number,kind:string}
export function workflow(list:string[],result:Result){
  const steps:Step[]=[], links:Link[]=[]
  const definitions=new Map<string,number[]>(),routes=new Map<string,number[]>()
  const calls:{a:number,line:number,key:string,kind:string}[]=[]
  const imports=new Set(result.graph?.edges.map(e=>JSON.stringify([e.source,e.target])))
  let limited=false,read=0
  const put=(m:Map<string,number[]>,k:string,i:number)=>m.set(k,[...(m.get(k)??[]),i])
  for(const [file,path] of list.entries()){
    const code=result.sourceFiles?.[path]
    if(!code||!/[.](py|[jt]sx?|mjs|cjs)$/i.test(path))continue
    read++
    const py=path.endsWith('.py')
    let current=-1,indent=0,depth=0,base=0,route=''
    const rows=code.split('\n')
    for(let n=0;n<rows.length;n++){
      if(steps.length>=240){limited=true;break}
      const raw=rows[n].slice(0,3000),s=raw.trim()
      if(!s||/^(#|\/\/|\/\*|\*)/.test(s))continue
      if(current>=0&&(py?raw.search(/\S/)<=indent:depth<=base))current=-1
      const endpoint=s.match(/^@(?:app|api|router)\.(get|post|put|patch|delete|route)\(\s*["']([^"']+)["']/i)
      if(endpoint){route=endpoint[2];continue}
      const def=s.match(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:def|function)\s+(\w+)\s*\(/)||s.match(/^(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>/)
      const add=(name:string,kind:string)=>steps.push({name,kind,file,line:n+1})-1
      if(def){
        current=add(def[1],route?'Request handler':'Function')
        put(definitions,def[1],current)
        if(route)put(routes,route,current)
        route='';indent=raw.search(/\S/);base=depth
      }
      const body=(def?s.slice(s.indexOf('(')+1):s)
      const clean=body.replace(/"[^"]*"|'[^']*'|`[^`]*`/g,' ').replace(/\/\/.*$|#.*$/,'')
      const origin=()=>current<0?(current=add('Module execution','Entry')):current
      const request=body.match(/\b(?:fetch|axios\.(?:get|put|post|patch|delete))\s*\(\s*["'](\/[^"'?]*)[?"']/)
      if(request&&/\b(fetch|axios)\b/.test(clean))calls.push({a:origin(),key:request[1],line:n+1,kind:'HTTP match'})
      for(const m of clean.matchAll(/\b(on[A-Z]\w*)\s*=\s*\{\s*(\w+)\s*\}/g)){
        const a=add(m[1],'UI event')
        if(current>=0)links.push({a:current,b:a,line:n+1,kind:'binds'})
        calls.push({a,key:m[2],line:n+1,kind:'triggers'})
      }
      for(const m of clean.matchAll(/(?:^|[^.\w])([A-Za-z_]\w*)\s*\(|<([A-Z]\w*)\b/g)){
        const key=m[1]||m[2]
        if(/^(if|for|while|return|catch|switch|function|import)$/.test(key))continue
        if(calls.length<16000)calls.push({a:origin(),key,line:n+1,kind:m[2]?'renders':'calls'})
        else limited=true
      }
      const action=/\.(?:execute|executemany|query)\s*\(/.test(clean)?'Database query':/\.(?:commit|save|insert|persist)\s*\(/.test(clean)?'Save data':/\b(?:writeFile|write_text|write_bytes)\s*\(/.test(clean)?'Write file':/\b(?:readFile|read_text|read_bytes)\s*\(/.test(clean)?'Read file':/\b(?:res\.json|jsonify|JSONResponse)\s*\(/.test(clean)?'JSON response':''
      if(action)links.push({a:origin(),b:add(action,'Operation'),line:n+1,kind:'performs'})
      depth+=((clean.match(/\{/g)||[]).length-(clean.match(/\}/g)||[]).length)
    }
  }
  for(const c of calls){
    const http=c.kind==='HTTP match',file=steps[c.a].file
    const matches=http?routes.get(c.key):definitions.get(c.key)?.filter(i=>steps[i].file===file||imports.has(JSON.stringify([list[file],list[steps[i].file]])))
    if(matches?.length===1&&matches[0]!==c.a)links.push({...c,b:matches[0]})
    else if(http&&steps.length<240)links.push({a:c.a,b:steps.push({file,line:c.line,name:'HTTP request',kind:'Operation'})-1,line:c.line,kind:'sends'})
  }
  const used=new Set(links.flatMap(l=>[l.a,l.b]))
  const keep=steps.map((_,i)=>i).filter(i=>used.has(i)||steps[i].kind!=='Entry')
  const index=new Map(keep.map((i,k)=>[i,k]))
  return {steps:keep.map(i=>steps[i]),links:links.map(({a,b,line,kind})=>({a:index.get(a)!,b:index.get(b)!,line,kind})),limited,read}
}
