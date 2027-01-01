import type {Result} from './ScanCard'

export function buildScanContext(archiveName:string,result:Result,userQuestion:string,activeFile=''):string{
  const q=userQuestion.toLowerCase()
  const fileList=result.fileList??[...new Set([...result.findings.map(f=>f.file),...(result.excluded??[]).map(x=>x.file)])]
  const mentioned=new Set<string>()
  if(activeFile)mentioned.add(activeFile)

  const exact=fileList.filter(path=>path.includes('/')&&q.includes(path.toLowerCase()))
  const names=new Set(exact.map(path=>path.toLowerCase().split('/').pop()))
  for(const path of fileList){
    const low=path.toLowerCase(),base=low.split('/').pop()!
    if(exact.includes(path)||(!names.has(base)&&base.length>=4&&q.includes(base)))mentioned.add(path)
  }
  const sanitize=(f:Result['findings'][number])=>({
    file:f.file,
    line:f.line??null,
    tool:f.tool,
    rule:f.rule,
    severity:f.severity,
    originalSeverity:f.originalSeverity??null,
    category:f.category,
    message:f.tool==='Gitleaks'?'Possible secret detected (value hidden).':f.message.slice(0,240)
  })
  const severityCounts:Record<string,number>={}
  const toolCounts:Record<string,number>={}
  for(const f of result.findings){
    severityCounts[f.severity]=(severityCounts[f.severity]??0)+1
    toolCounts[f.tool]=(toolCounts[f.tool]??0)+1
  }
  const focusedFindings=mentioned.size
    ?result.findings.filter(f=>mentioned.has(f.file)).sort((a,b)=>a.file.localeCompare(b.file)||(a.line??0)-(b.line??0)).map(sanitize)
    :[]
  const focusedFiles=[...mentioned].map(path=>({
    file:path,
    excludedReason:result.excluded?.find(x=>x.file===path)?.reason??null,
    findingCount:result.findings.filter(f=>f.file===path).length,
    importedBy:(result.graph?.edges??[]).filter(e=>e.target===path).map(e=>e.source).slice(0,15),
    imports:(result.graph?.edges??[]).filter(e=>e.source===path).map(e=>e.target).slice(0,15),
  }))
  const otherFindings=result.findings.filter(f=>!mentioned.has(f.file)).map(sanitize)
  const payload:Record<string,unknown>={
    archive:archiveName,
    status:result.partial?'incomplete':'complete',
    scannedFiles:result.scanned,
    eligibleFiles:result.files,
    skippedFiles:result.skipped,
    totalFindings:result.findings.length,
    scannerCoverage:result.counts,
    scannerErrors:result.errors??{},
    severityCounts,
    toolCounts,
    languages:result.languages??{},
    ...(focusedFiles.length?{focusedFiles,focusedFindings}:{}),
    fileList:fileList.slice(0,250),
    excluded:(result.excluded??[]).slice(0,100),
    findings:otherFindings.slice(0,200),
  }

  const full=JSON.stringify(payload)
  if(full.length<=31000)return full
  const trimmed={...payload,focusedFiles:focusedFiles.slice(0,10).map(({file,findingCount})=>({file,findingCount})),focusedFindings:[] as typeof focusedFindings,fileList:[] as string[],excluded:[],findings:[] as typeof otherFindings,note:'Partial context. Counts cover all reported findings. Some details are omitted.'}
  const fit=<T,>(out:T[],values:T[])=>{
    for(const value of values){
      out.push(value)
      if(JSON.stringify(trimmed).length>31000){out.pop();break}
    }
  }
  fit(trimmed.focusedFindings,focusedFindings)
  fit(trimmed.findings,otherFindings)
  fit(trimmed.fileList,fileList)
  const text=JSON.stringify(trimmed)
  return text.length<=31000?text:JSON.stringify({severityCounts,toolCounts,totalFindings:result.findings.length,note:'Summary only. File details omitted.'})
}
