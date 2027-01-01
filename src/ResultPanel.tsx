import {remember} from './GuidedTour'
import {useContext} from 'react'
import {ScanIdentity} from './Marks'
import {SaveItem} from './Marks'
import {useEffect,useMemo,useState} from 'react'
import {
  AlertTriangle,ArrowLeft,ArrowRight,BrainCircuit,Check,CheckCircle2,ChevronDown,Download,
  FileArchive,FileCode2,Info,KeyRound,Lightbulb,ListChecks,Loader2,PartyPopper,Search,ShieldAlert,ShieldCheck,
  SlidersHorizontal,Sparkles,X
} from 'lucide-react'
import AIOrbFace from '@/components/smoothui/ai-orb-face'
import {CelebrationModal,type CelebrationData} from './CelebrationModal'
import type {Result} from './ScanCard'
import type {Answer} from './conversations'
import type {GatePolicy} from './SettingsPages'
import {cleanName} from './lib/utils'

type Preview={hidden:string}|{start:number,lines:string[]}
type Props={
  initialBucket?:string
  name:string
  result:Result
  answers:Answer[]
  checked:number[]
  setChecked:(ids:number[])=>void
  done:number[]
  pending:string
  tool:string
  setTool:(t:string)=>void
  level:string
  setLevel:(l:string)=>void
  category:string
  setCategory:(c:string)=>void
  query:string
  setQuery:(q:string)=>void
  gate:string
  policy?:GatePolicy
  onDownload:()=>void
  onOpenAI:(action:string,index?:number,context?:boolean)=>void
  onOpenFile:(path:string)=>void
  renderSource:(preview:Preview|undefined,line:number)=>React.ReactNode
  renderFixes:(finding:Result['findings'][number])=>React.ReactNode
}

type BucketKey='Secret'|'Critical'|'High'|'Error'|'Medium'|'Warning'|'Low'|'Info'|'Unrated'
const BUCKET_ORDER:BucketKey[]=['Secret','Critical','High','Error','Medium','Warning','Low','Info','Unrated']
const BUCKET_META:Record<BucketKey,{label:string,desc:string,color:string,bg:string,border:string,Icon:typeof AlertTriangle}>={
  Secret:{label:'Secret',desc:'Possible exposed keys or tokens — verify privately first',color:'#881337',bg:'#fdf2f4',border:'#f2cdd6',Icon:KeyRound},
  Critical:{label:'Critical',desc:'Highest-impact issues needing immediate action',color:'#881337',bg:'#fdf2f4',border:'#f2cdd6',Icon:ShieldAlert},
  High:{label:'High',desc:'Serious issues that should be resolved soon',color:'#9a3412',bg:'#fff5ee',border:'#f5d0b5',Icon:AlertTriangle},
  Error:{label:'Error',desc:'Code errors or blocked lint rules to fix',color:'#7f1d1d',bg:'#fdf3f3',border:'#efd0d0',Icon:AlertTriangle},
  Medium:{label:'Medium',desc:'Moderate risks worth reviewing carefully',color:'#92400e',bg:'#fdf8ee',border:'#eedbb3',Icon:AlertTriangle},
  Warning:{label:'Warning',desc:'Potential problems or style warnings',color:'#854d0e',bg:'#fcf9ee',border:'#ece0b0',Icon:Info},
  Low:{label:'Low',desc:'Minor security or hardening suggestions',color:'#115e59',bg:'#f1faf8',border:'#c3e6df',Icon:ShieldCheck},
  Info:{label:'Info',desc:'Informational hints and redundant logic notices',color:'#1e40af',bg:'#f2f6fd',border:'#c8daf6',Icon:Info},
  Unrated:{label:'Unrated',desc:'Reported findings without a scanner severity',color:'#334155',bg:'#f5f7f9',border:'#d2dae3',Icon:Info}
}

const PLAIN_GUIDE:Record<string,{title:string,why:string,fix:string,repro:string[]}>={
  F401:{
    title:'Unused import left in Python file',
    why:'Extra imports clutter the file and can slow startup or confuse readers.',
    fix:'Remove the import line after checking the module has no needed side effects.',
    repro:['Open the flagged file at the reported import line.','Confirm the imported symbol is not referenced or re-exported.','Remove the import and run `ruff check <file>` plus tests.']
  },
  F821:{
    title:'Name used before it is defined',
    why:'This can crash at runtime with a NameError when the code path executes.',
    fix:'Check spelling, add the missing import, or define the variable before use.',
    repro:['Execute the function or branch reaching the flagged line.','Expected: symbol resolves cleanly. Actual (static estimate): `NameError` risk.','Define or import the symbol and re-run `ruff check <file>` and tests.']
  },
  'no-debugger':{
    title:'Debugger statement left in code',
    why:'Browsers pause execution whenever DevTools is open, breaking user experience.',
    fix:'Remove the debugger statement before shipping.',
    repro:['Open browser DevTools and trigger the code path containing the flagged line.','Execution will pause on the `debugger;` statement.','Remove the line and verify with `npx eslint <file>`.']
  },
  'no-unused-vars':{
    title:'Variable declared but never used',
    why:'Unused variables often indicate dead code or a typo in logic.',
    fix:'Delete the unused declaration or connect it where intended.',
    repro:['Inspect the flagged declaration and trace references in its scope.','Confirm whether the value was meant to be returned or passed onward.','Remove or wire it up, then re-run ESLint and tests.']
  },
  B101:{
    title:'Assert used for runtime check',
    why:'Python removes assert statements when run with optimization (-O).',
    fix:'Replace security or validation checks with explicit if/raise exceptions.',
    repro:['Run Python with `python -O` on the module exercising the flagged line.','The `assert` condition is completely skipped under `-O`.','Replace with `if not cond: raise ValueError(...)` and re-run Bandit (`-t B101`).']
  },
  'github-pat':{
    title:'Possible GitHub token detected',
    why:'Exposed tokens allow unauthorized access to repositories or accounts.',
    fix:'Verify privately. If real, revoke/rotate it immediately and remove from code.',
    repro:['Inspect the flagged line privately (never paste the token into chat).','Confirm whether it is a real credential or a harmless test string.','If real: revoke/rotate it, move to env vars, and re-scan with Gitleaks.']
  },
  'redundant-branch':{
    title:'Both branches give the same result',
    why:'The condition has no effect and may hide a copy-paste bug.',
    fix:'Check the intended logic and simplify the redundant if/else branch.',
    repro:['Call the function with inputs making the condition `true` and `false`.','Both paths produce the same outcome (static Semgrep finding).','Confirm intended behavior, simplify the branch, and re-run tests.']
  },
  'redundant-js-branch':{
    title:'Both branches give the same result',
    why:'The condition has no effect and may hide a copy-paste bug.',
    fix:'Check the intended logic and simplify the redundant if/else branch.',
    repro:['Exercise the condition with both truthy and falsy values.','Both branches execute identical outcomes (static Semgrep finding).','Update or simplify the branch and re-run tests.']
  },
  'duplicate-file':{
    title:'Duplicate file content found',
    why:'Maintaining identical copies leads to mismatched bug fixes later.',
    fix:'Consolidate into a shared module and import it where needed.',
    repro:['Compare both files side-by-side (`diff` or editor compare).','Trimmed source contents share the same SHA-256 digest.','Extract shared logic into one module and verify imports & tests.']
  }
}

function getReproSteps(f:Result['findings'][number]):string[]{
  const guide=PLAIN_GUIDE[f.rule]
  if(guide?.repro)return guide.repro
  return [
    `Inspect ${f.file} around line ${f.line??'—'} (reported by ${f.tool} / ${f.rule}).`,
    'Review whether the condition applies to runtime inputs or is a false positive.',
    `Apply a minimal fix and re-run ${f.tool} plus unit tests to verify.`
  ]
}

function getBucket(f:Result['findings'][number]):BucketKey{
  if(f.tool==='Gitleaks')return 'Secret'
  return (BUCKET_ORDER.includes(f.severity as BucketKey)?f.severity:'Unrated') as BucketKey
}

export function ResultPanel({
  initialBucket,name,result:r,answers,done,checked,setChecked,pending,
  tool,setTool,level,setLevel,category,setCategory,query,setQuery,gate,policy,
  onDownload,onOpenAI,onOpenFile,renderSource,renderFixes
}:Props){
  const [opened,setOpened]=useState<BucketKey|null>(BUCKET_ORDER.find(x=>x===initialBucket)??null)
  const uid=useContext(ScanIdentity)
  useEffect(()=>{remember(uid,{tool,level,category,query,bucket:opened??undefined})},[uid,tool,level,category,query,opened])
  const [expanded,setExpanded]=useState<Record<number,boolean>>({})

  const [learned,setLearned]=useState<Record<string,string>>({})
  const [celebrate,setCelebrate]=useState<CelebrationData|null>(null)
  const [learnTarget,setLearnTarget]=useState<{rule:string,tool:string,file:string}|null>(null)
  const [learnKind,setLearnKind]=useState<'ignore'|'rule'|'preference'>('ignore')
  const [learnNote,setLearnNote]=useState('')
  const [learnBusy,setLearnBusy]=useState(false)
  const [learnErr,setLearnErr]=useState('')

  useEffect(()=>{
    if(!learnTarget)return
    const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!learnBusy)setLearnTarget(null)}
    window.addEventListener('keydown',onKey)
    return ()=>window.removeEventListener('keydown',onKey)
  },[learnTarget,learnBusy])

  function openLearning(rule:string,tool:string,file:string){
    setLearnTarget({rule,tool,file})
    setLearnKind('ignore')
    setLearnNote('')
    setLearnErr('')
  }

  async function submitLearning(){
    if(!learnTarget||learnBusy)return
    const trimmed=learnNote.trim()
    if(trimmed.length<2){
      setLearnErr('Enter a short note (at least 2 characters).')
      return
    }
    setLearnBusy(true);setLearnErr('')
    try{
      const res=await fetch('/api/learnings',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({kind:learnKind,rule:learnTarget.rule,note:trimmed})
      })
      if(!res.ok)throw Error('Could not save learning. Try again.')
      setLearned(prev=>({...prev,[learnTarget.rule]:'Saved'}))
      setLearnTarget(null)
      setLearnNote('')
    }catch(e){
      setLearnErr(e instanceof Error?e.message:'Could not save learning.')
    }finally{
      setLearnBusy(false)
    }
  }

  // Respect external filter jump (e.g. from ProjectOverview click)
  const activeBucket:BucketKey|null=opened
    ||(tool==='Gitleaks'?'Secret':null)
    ||(level&&BUCKET_ORDER.includes(level as BucketKey)?level as BucketKey:null)

  const reviewedSet=useMemo(()=>new Set([...done,...checked]),[done,checked])
  const toggleCheck=(i:number)=>{
    const adding=!checked.includes(i)
    const next=adding?[...checked,i]:checked.filter(x=>x!==i)
    setChecked(next)
    if(!adding)return
    const nextSet=new Set([...done,...next])
    if(r.findings.length>0&&reviewedSet.size<r.findings.length&&nextSet.size===r.findings.length){
      setCelebrate({
        tone:'grand',
        kicker:'Result Review Complete',
        title:'Successfully checklist is all!',
        message:`All ${r.findings.length} findings across ${new Set(r.findings.map(f=>f.file)).size} files have been reviewed.`,
        stats:[
          {label:'Findings',value:r.findings.length},
          {label:'Reviewed',value:nextSet.size},
          {label:'Gate',value:gate},
        ],
        ctaLabel:'Celebrate & continue',
      })
    }else{
      const bKey=getBucket(r.findings[i])
      const bItems=r.findings.map((f,idx)=>({f,idx})).filter(x=>getBucket(x.f)===bKey)
      const prevDone=bItems.filter(x=>reviewedSet.has(x.idx)).length
      const nextDone=bItems.filter(x=>nextSet.has(x.idx)).length
      if(bItems.length>0&&prevDone<bItems.length&&nextDone===bItems.length){
        setCelebrate({
          tone:'success',
          kicker:`${bKey} Review Complete`,
          title:`${bKey} checklist cleared!`,
          message:`You finished reviewing all ${bItems.length} ${bKey.toLowerCase()} findings.`,
          stats:[
            {label:bKey,value:`${nextDone}/${bItems.length}`},
            {label:'Overall',value:`${nextSet.size}/${r.findings.length}`},
            {label:'Remaining',value:Math.max(0,r.findings.length-nextSet.size)},
          ],
          ctaLabel:'Awesome, continue',
        })
      }
    }
  }

  const cleanFiles=Math.max(0,r.scanned-new Set(r.findings.filter(f=>f.tool==='Ruff'||f.tool==='ESLint').map(f=>f.file)).size)
  const gateState=gate==='Passed'?'Available':gate==='Incomplete'||gate==='Checking'?'Checking':'Offline'
  const affectedCount=new Set(r.findings.map(f=>f.file)).size

  // Top affected files for the useful section below the category boxes
  const topFiles=useMemo(()=>{
    const map=new Map<string,{count:number,top:BucketKey}>()
    for(const f of r.findings){
      const b=getBucket(f)
      const cur=map.get(f.file)
      if(!cur)map.set(f.file,{count:1,top:b})
      else{
        cur.count+=1
        if(BUCKET_ORDER.indexOf(b)<BUCKET_ORDER.indexOf(cur.top))cur.top=b
      }
    }
    return [...map.entries()].sort((a,b)=>b[1].count-a[1].count||BUCKET_ORDER.indexOf(a[1].top)-BUCKET_ORDER.indexOf(b[1].top)).slice(0,5)
  },[r])

  // Top actionable fix items (grouped by rule)
  const topActions=useMemo(()=>{
    const map=new Map<string,{rule:string,tool:string,bucket:BucketKey,count:number,files:Set<string>}>()
    for(const f of r.findings){
      const key=f.tool+'::'+f.rule
      const cur=map.get(key)??{rule:f.rule,tool:f.tool,bucket:getBucket(f),count:0,files:new Set<string>()}
      cur.count+=1;cur.files.add(f.file);map.set(key,cur)
    }
    return [...map.values()].sort((a,b)=>BUCKET_ORDER.indexOf(a.bucket)-BUCKET_ORDER.indexOf(b.bucket)||b.count-a.count).slice(0,4)
  },[r])

  const buckets=useMemo(()=>{
    const map=new Map<BucketKey,{f:Result['findings'][number],i:number}[]>()
    r.findings.forEach((f,i)=>{
      const key=getBucket(f)
      const list=map.get(key)??[]
      list.push({f,i})
      map.set(key,list)
    })
    return BUCKET_ORDER.filter(k=>map.has(k)).map(k=>{
      const items=map.get(k)!
      const files=new Set(items.map(x=>x.f.file))
      return {key:k,items,fileCount:files.size,doneCount:items.filter(x=>reviewedSet.has(x.i)).length}
    })
  },[r,reviewedSet])

  const reviewedTotal=reviewedSet.size
  const reviewPct=r.findings.length?Math.round((100*reviewedTotal)/r.findings.length):100

  function closeBucket(){
    setOpened(null)
    setTool('')
    if(level)setLevel('')
    setQuery('')
    setCategory('')
  }

  // Detail window when a severity rectangle is clicked
  if(level==='Clean'){
    const flagged=new Set(r.findings.filter(f=>['Ruff','ESLint'].includes(f.tool)).map(f=>f.file))
    const paths=r.fileList?.filter(path=>/\.(?:py|[jt]sx?|[mc]js)$/i.test(path)&&!flagged.has(path)&&!r.excluded?.some(x=>x.file===path))
    return <div className="rs-shell rise-in">
      <header className="cp-subhead">
        <div className="cp-subhead-top">
          <button type="button" className="cp-back" onClick={closeBucket}><ArrowLeft size={14}/><span>All categories</span></button>
        </div>
        <div className="cp-subhead-main">
          <span className="cp-subhead-ico" style={{background:'#ecfdf5',color:'#047857',borderColor:'#a7f3d0'}}><CheckCircle2 size={20}/></span>
          <div className="cp-subhead-copy">
            <div className="cp-subhead-title"><h2>Clean files</h2><span className="cp-subhead-pill">{paths?.length??0}</span></div>
            <p>No Ruff or ESLint findings · Other checks may still have findings</p>
          </div>
        </div>
      </header>
      {r.partial?'Incomplete scan. Clean files cannot be confirmed.':!paths||paths.length!==cleanFiles?'Full file list unavailable. Rescan this ZIP.':!paths.length?'No matching files.':paths.map(path=><button key={path} className="block py-2 hover:underline" onClick={()=>onOpenFile(path)}>{path}</button>)}
    </div>
  }
  if(activeBucket||level||tool){
    const meta=activeBucket?BUCKET_META[activeBucket]:{...BUCKET_META.Info,label:level||tool,desc:'Filtered findings'}
    const Icon=meta.Icon
    const rawItems=r.findings.map((f,i)=>({f,i})).filter(({f})=>{
      if(opened)return getBucket(f)===opened
      const secret=f.tool==='Gitleaks',urgent=['Critical','High','Error'].includes(f.severity)
      if(level==='Priority')return urgent||secret
      if(level==='Errors')return urgent&&!secret
      if(level==='Advisories')return !urgent&&!secret
      if(level)return f.severity===level
      return f.tool===tool
    })
    const q=query.trim().toLowerCase()
    const items=rawItems.filter(({f})=>{
      if(tool&&tool!=='Gitleaks'&&f.tool!==tool)return false
      if(category&&f.category!==category)return false
      if(q){
        if(tool&&r.findings.some(item=>item.tool===tool&&item.rule.toLowerCase()===q))return f.rule.toLowerCase()===q
        const guide=PLAIN_GUIDE[f.rule]
        const hay=[f.file,f.rule,f.tool,f.message,guide?.title].filter(Boolean).join(' ').toLowerCase()
        if(!hay.includes(q))return false
      }
      return true
    }).sort((a,b)=>a.f.file.localeCompare(b.f.file)||(a.f.line??0)-(b.f.line??0))

    // Group files in ascending line order
    const byFile=new Map<string,{f:Result['findings'][number],i:number}[]>()
    for(const item of items){
      const arr=byFile.get(item.f.file)??[]
      arr.push(item)
      byFile.set(item.f.file,arr)
    }

    return <div className="rs-shell rise-in">
      <header className="cp-subhead">
        <div className="cp-subhead-top">
          <button type="button" className="cp-back" onClick={closeBucket}><ArrowLeft size={14}/><span>All categories</span></button>
          <button type="button" className="cp-subhead-action" onClick={onDownload}><Download size={13}/><span>Export JSON</span></button>
        </div>
        <div className="cp-subhead-main">
          <span className="cp-subhead-ico" style={{background:meta.bg,color:meta.color,borderColor:meta.border}}><Icon size={20}/></span>
          <div className="cp-subhead-copy">
            <div className="cp-subhead-title">
              <h2>{meta.label}</h2>
              <span className="cp-subhead-pill" style={{background:meta.bg,color:meta.color,borderColor:meta.border}}>
                {items.length} {items.length===1?'finding':'findings'} · {byFile.size} {byFile.size===1?'file':'files'}
              </span>
            </div>
            <p>{meta.desc}</p>
          </div>
        </div>
      </header>

      <label className="rs-search">
        <Search size={15} className="text-stone-400 shrink-0"/>
        <input value={query} onChange={e=>setQuery(e.target.value)} placeholder={`Search ${meta.label.toLowerCase()} files, rules, or messages…`}/>
        {query&&<button type="button" aria-label="Clear search" onClick={()=>setQuery('')} className="text-stone-400 hover:text-stone-800"><X size={14}/></button>}
      </label>

      {!byFile.size?<div className="py-10 text-center text-sm text-stone-500">No matching files found in {meta.label}.</div>:
      <div className="divide-y divide-[var(--po-line)] border-b border-[var(--po-line)]">
        {[...byFile.entries()].map(([path,fileItems])=><section key={path} className="py-4">
          <div className="flex items-center gap-2 flex-wrap mb-2.5">
            <FileCode2 size={16} className="text-stone-500 shrink-0"/>
            <button className="text-[15px] font-semibold hover:underline break-all text-left" onClick={()=>onOpenFile(path)}>{path}</button>
            <span className="text-xs text-stone-500 tabular-nums">{fileItems.length} {fileItems.length===1?'finding':'findings'}</span>
            <button className="ml-auto text-xs font-medium text-stone-600 hover:text-stone-900 inline-flex items-center gap-1" onClick={()=>onOpenFile(path)}>Open code <ArrowRight size={12}/></button>
          </div>
          <div className="space-y-3 pl-5">
            {fileItems.map(({f,i})=>{
              const guide=PLAIN_GUIDE[f.rule]
              const isOpen=expanded[i]??(fileItems.length<=2)
              const hasPreview=Boolean(r.previews?.[i]&&!('hidden' in r.previews[i]))||answers.some(a=>a.index===i&&a.context)
              return <div key={i} className="rs-line-item" style={{borderLeftColor:BUCKET_META[getBucket(f)].color}}>
                <div className="flex items-center gap-2 flex-wrap">
                  <button className="flex items-center gap-2 min-w-0 flex-1 text-left" onClick={()=>setExpanded(p=>({...p,[i]:!isOpen}))}>
                    <b className="text-sm tabular-nums" style={{color:BUCKET_META[getBucket(f)].color}}>Line {f.line??'—'}</b>
                    <span className="text-sm font-medium text-stone-800 truncate">{guide?.title||f.message}</span>
                    <span className="text-xs text-stone-400 shrink-0">{f.tool} · {f.rule}</span>
                    <ChevronDown size={14} className={'rs-chev shrink-0 text-stone-400 ml-auto '+(isOpen?'rotate-180':'')}/>
                  </button>
                  <SaveItem kind="task" id={String(i)}/><button className="rs-check-btn" disabled={done.includes(i)} aria-pressed={reviewedSet.has(i)} onClick={()=>toggleCheck(i)}>
                    <Check size={12}/>{done.includes(i)?'AI reviewed':reviewedSet.has(i)?'Reviewed':'Check'}
                  </button>
                </div>
                {isOpen&&<div className="mt-2.5 text-sm">
                  {guide&&<p className="text-stone-600 text-[13px] mb-2"><b>Why:</b> {guide.why} <b>Fix:</b> {guide.fix}</p>}
                  <p className="text-stone-700 text-[13px]">{f.message}</p>
                  {renderSource(r.previews?.[i],f.line)}
                  <details className="my-2.5 bg-[#faf9f7] border border-[var(--po-line,#eae8e3)] rounded-xl px-3 py-2">
                    <summary className="cursor-pointer text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5"><ListChecks size={14}/>Steps of Reproduction &amp; Verify</summary>
                    <ol className="list-decimal pl-5 mt-1.5 space-y-1 text-xs text-stone-600">
                      {getReproSteps(f).map((st,k)=><li key={k}>{st}</li>)}
                    </ol>
                    <small className="text-[11px] text-stone-400 block mt-1">Static guidance only — verify in your own environment.</small>
                  </details>
                  {renderFixes(f)}
                  <div className="review-actions flex flex-wrap gap-2 mt-2.5">
                    <button className="chip icon-trigger text-xs" disabled={!!pending} onClick={()=>onOpenAI('Explain rule',i)}><Lightbulb size={14} className="ico-pop"/>Explain rule</button>
                    <button className="primary icon-trigger text-xs" disabled={!!pending} onClick={()=>onOpenAI('Finding summary',i)}><Sparkles size={14} className="ico-sparkle"/>AI Summary</button>
                    {hasPreview&&<button className="chip icon-trigger text-xs" disabled={!!pending} onClick={()=>onOpenAI('Review these lines',i,true)}><Sparkles size={14} className="ico-sparkle"/>Review these lines</button>}
                    <button className="chip icon-trigger text-xs" onClick={()=>openLearning(f.rule,f.tool,f.file)}><BrainCircuit size={14} className="ico-pop"/>{learned[f.rule]?'Saved':'AI Learning'}</button>
                  </div>
                </div>}
              </div>
            })}
          </div>
        </section>)}
      </div>}
      {learnTarget&&<div className="lrn-backdrop" role="dialog" aria-modal="true" aria-labelledby="lrn-title" onClick={e=>{if(e.target===e.currentTarget&&!learnBusy)setLearnTarget(null)}}>
        <div className="lrn-modal">
          <button type="button" className="lrn-close" aria-label="Close dialog" disabled={learnBusy} onClick={()=>setLearnTarget(null)}><X size={15}/></button>
          <div className="lrn-head">
            <span className="lrn-orb" data-orb-theme="black" aria-hidden="true">
              <AIOrbFace size={52} pose={learnBusy?'thinking':'idle'}/>
            </span>
            <h3 id="lrn-title">Save AI learning</h3>
            <p className="lrn-meta"><code>{learnTarget.tool} / {learnTarget.rule}</code><span>{learnTarget.file}</span></p>
          </div>

          <div className="lrn-types" role="radiogroup" aria-label="Learning type">
            {([
              ['ignore','False positive'],
              ['rule','Team rule'],
              ['preference','Preference']
            ] as const).map(([id,label])=>(
              <button key={id} type="button" role="radio" aria-checked={learnKind===id} className="lrn-type" onClick={()=>setLearnKind(id)}>{label}</button>
            ))}
          </div>

          <label className="lrn-field">
            <span>Note for AI Chat &amp; Auto-Fix</span>
            <textarea
              autoFocus
              rows={3}
              maxLength={400}
              disabled={learnBusy}
              placeholder={`e.g. "False positive in ${learnTarget.file}" or team rule…`}
              value={learnNote}
              onChange={e=>{setLearnNote(e.target.value);if(learnErr)setLearnErr('')}}
              onKeyDown={e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();submitLearning()}}}
            />
          </label>

          {learnErr&&<p role="alert" className="lrn-err">{learnErr}</p>}

          <div className="lrn-actions">
            <button type="button" className="lrn-cancel" disabled={learnBusy} onClick={()=>setLearnTarget(null)}>Cancel</button>
            <button type="button" className="lrn-ok" disabled={learnBusy||learnNote.trim().length<2} onClick={submitLearning}>
              {learnBusy?<Loader2 size={14} className="animate-spin"/>:<BrainCircuit size={14}/>}
              <span>{learnBusy?'Saving…':'Save learning'}</span>
            </button>
          </div>
        </div>
      </div>}
      <CelebrationModal data={celebrate} onClose={()=>setCelebrate(null)}/>
    </div>
  }

  // Main Result Screen — clean open header + clickable rectangle severity boxes (NO boxy clutter!)
  return <div className="rs-shell rise-in">
    {r.findings.length>0&&reviewedTotal===r.findings.length&&<div className="cel-inline-banner" role="status">
      <div className="cel-inline-left">
        <CheckCircle2 size={20} className="text-emerald-600 shrink-0"/>
        <div>
          <b>Successfully checklist is all!</b>
          <small>All {r.findings.length} findings across {affectedCount} {affectedCount===1?'file':'files'} have been reviewed.</small>
        </div>
      </div>
      <button type="button" className="cel-replay" onClick={()=>setCelebrate({
        tone:'grand',
        kicker:'Result Review Complete',
        title:'Successfully checklist is all!',
        message:`All ${r.findings.length} findings across ${affectedCount} files have been reviewed.`,
        stats:[{label:'Findings',value:r.findings.length},{label:'Reviewed',value:reviewedTotal},{label:'Gate',value:gate}],
        ctaLabel:'Awesome, continue',
      })}><PartyPopper size={14}/>Celebrate</button>
    </div>}
    <header className="rs-hero">
      <div className="rs-hero-top">
        <div className="rs-hero-copy">
          <div className="rs-hero-eyebrow">
            <span>Scan results</span>
            <i aria-hidden="true">·</i>
            <span className="rs-hero-state" data-state={gateState}>
              <span className="rs-hero-dot" data-state={gateState} aria-hidden="true"/>
              {gate}
            </span>
          </div>
          <h2 className="rs-hero-title">{cleanName(name)}</h2>
          <p className="rs-hero-sub">
            {r.findings.length===0
              ?'Clean scan — zero static findings reported across '+r.scanned+' linted files.'
              :<><b>{r.findings.length} {r.findings.length===1?'finding':'findings'}</b> across <b>{affectedCount} {affectedCount===1?'file':'files'}</b> · select a category below to inspect lines</>}
          </p>
        </div>

        <div className="rs-hero-actions">
          <button disabled={!!pending} className="rs-btn-ai" onClick={()=>onOpenAI('AI summary')}>
            <Sparkles size={14}/><span>AI Summary</span>
          </button>
          <div className="rs-btn-group">
            <button disabled={!!pending} className="rs-btn-ghost" onClick={()=>onOpenAI('Recommendations')}>
              <Lightbulb size={14}/><span>Recommendations</span>
            </button>
            <button className="rs-btn-ghost" onClick={onDownload}>
              <Download size={14}/><span>JSON</span>
            </button>
          </div>
        </div>
      </div>

      {r.findings.length>0&&<div className="rs-progress-open">
        <div className="rs-progress-meta">
          <span className="rs-progress-label">
            Review progress <b>{reviewedTotal}</b> / {r.findings.length}
          </span>
          <div className="rs-progress-tools">
            <details className="rs-inline-pop">
              <summary className="rs-meta-link"><SlidersHorizontal size={12.5}/><span>Pass criteria</span></summary>
              <div className="rs-pop-body">
                {policy?<p>Critical &le; {policy.maxCritical} / High &le; {policy.maxHigh} / Errors &le; {policy.maxErrors} / Minimum score {policy.minScore}% / Block secrets {policy.blockOnSecrets?'on':'off'}</p>:'Policy unavailable'}
                <a className="underline" href="#settings/gates">Edit quality gates</a>
              </div>
            </details>
            <details className="rs-inline-pop">
              <summary className="rs-meta-link"><Info size={12.5}/><span>Scan details</span></summary>
              <div className="rs-pop-body space-y-1.5 text-xs text-stone-600">
                {r.startedAt&&<p><b>Window:</b> {new Date(r.startedAt).toLocaleString()} → {new Date(r.completedAt!).toLocaleString()}</p>}
                {Object.entries(r.tools||{}).map(([t,info])=><p key={t}><b>{t} {info.version}</b> · {info.rules}</p>)}
                {r.limitations?.map(x=><p key={x}>• {x}</p>)}
              </div>
            </details>
            <b className="rs-progress-pct" data-done={reviewPct===100}>{reviewPct}%</b>
          </div>
        </div>
        <div className="rs-progress-track" role="progressbar" aria-valuenow={reviewPct} aria-valuemin={0} aria-valuemax={100}>
          <div className="rs-progress-fill" data-done={reviewPct===100} style={{width:`${reviewPct}%`}}/>
        </div>
      </div>}

      {r.partial&&<div role="alert" className="mt-3 text-sm text-amber-800">
        {Object.entries(r.errors||{}).map(([t,reason])=><p key={t}><b>{t}</b> · {reason}</p>)}
      </div>}
    </header>

    {/* Compact Overview-style KPI strip */}
    <section aria-label="Result totals" className="rs-kpi-strip">
      <div className="rs-kpi-mini"><span>Total findings</span><strong className="tabular-nums">{r.findings.length}</strong></div>
      <div className="rs-kpi-mini"><span>Affected files</span><strong className="tabular-nums">{affectedCount}<small className="text-xs font-normal text-stone-400"> / {r.files}</small></strong></div>
      <div className="rs-kpi-mini" data-tone="ok"><span>Clean lint files</span><strong className="tabular-nums">{r.partial?"—":cleanFiles}<small className="text-xs font-normal text-stone-400"> / {r.scanned}</small></strong></div>
      <div className="rs-kpi-mini"><span>Reviewed</span><strong className="tabular-nums">{reviewedTotal}<small className="text-xs font-normal text-stone-400"> / {r.findings.length}</small></strong></div>
    </section>

    {/* Short 2-per-row Clickable Rectangle Category Boxes */}
    {!buckets.length?<div className="py-12 text-center">
      <CheckCircle2 size={32} className="mx-auto text-emerald-600 mb-2"/>
      <b className="text-lg block">No issues reported</b>
      <p className="text-sm text-stone-500 mt-1">All static checks completed without findings.</p>
    </div>:<section aria-label="Findings by category" className="rs-rect-grid">
      {buckets.map(({key,items,fileCount,doneCount},idx)=>{
        const meta=BUCKET_META[key]
        const Icon=meta.Icon
        const noun=items.length===1?(key==='Error'?'error':'finding'):(key==='Error'?'errors':'findings')
        return <button
          key={key}
          data-cat={key}
          className="rs-rect icon-trigger"
          style={{'--rs-accent':meta.color,'--rs-bg':meta.bg,'--rs-border':meta.border,animationDelay:idx*40+'ms'} as React.CSSProperties}
          onClick={()=>{setOpened(key);setQuery('');setTool('');setLevel('');setCategory('')}}
        >
          <span className="rs-rect-fx" aria-hidden="true"/>
          <Icon className="rs-rect-wm" size={76} aria-hidden="true"/>
          <div className="relative z-[1] flex items-center justify-between gap-2 w-full">
            <span className="text-xs font-semibold tabular-nums" style={{color:meta.color}}>
              {fileCount} {fileCount===1?'file':'files'} · {items.length} {noun}
            </span>
            <ArrowRight size={15} className="ico-right shrink-0" style={{color:meta.color}}/>
          </div>
          <div className="relative z-[1] flex items-center gap-3 w-full mt-2.5">
            <span className="rs-cat-icon" style={{background:'#ffffffcc',color:meta.color,borderColor:meta.border}}><Icon size={18} className="ico-pop"/></span>
            <div className="min-w-0 flex-1 text-left">
              <b className="text-[15px] font-semibold block leading-tight" style={{color:meta.color}}>{meta.label}</b>
              <small className="text-[11.5px] text-stone-600 block truncate mt-0.5">{doneCount>0?`${doneCount}/${items.length} reviewed`:meta.desc}</small>
            </div>
            <strong className="text-2xl font-bold tabular-nums leading-none shrink-0" style={{color:meta.color}}>{items.length}</strong>
          </div>
        </button>
      })}
    </section>}

    {/* Useful Bottom Panels: Action Checklist + Most Affected Files */}
    {r.findings.length>0&&<div className="po-grid-2 mt-1">
      <section aria-label="Quick fix checklist" className="rs-bottom-col">
        <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-stone-500 mb-3">Recommended next steps</h3>
        <div className="divide-y divide-[var(--po-line)]">
          {topActions.map((act,idx)=>{
            const meta=BUCKET_META[act.bucket]
            const guide=PLAIN_GUIDE[act.rule]
            return <button key={act.tool+act.rule} onClick={()=>{setOpened(act.bucket);setQuery(act.rule)}} className="flex items-center gap-2.5 w-full py-2.5 text-left hover:bg-[#faf9f7] rounded-lg px-1.5 transition-colors icon-trigger">
              <span className="text-[11px] font-bold tabular-nums w-5 h-5 rounded-md grid place-items-center shrink-0" style={{background:meta.bg,color:meta.color}}>{idx+1}</span>
              <span className="min-w-0 flex-1">
                <b className="text-sm font-medium block truncate">{guide?.title||act.rule}</b>
                <small className="text-[11.5px] text-stone-500">{act.tool} · {act.files.size} {act.files.size===1?'file':'files'}</small>
              </span>
              <span className="meta-pill text-[11px] tabular-nums shrink-0">{act.count}</span>
            </button>
          })}
        </div>
      </section>

      <section aria-label="Most affected files" className="rs-bottom-col">
        <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-stone-500 mb-3">Files with most issues</h3>
        <div className="divide-y divide-[var(--po-line)]">
          {topFiles.map(([path,info])=>{
            const meta=BUCKET_META[info.top]
            return <button key={path} onClick={()=>onOpenFile(path)} className="flex items-center gap-2.5 w-full py-2.5 text-left hover:bg-[#faf9f7] rounded-lg px-1.5 transition-colors icon-trigger">
              <FileCode2 size={15} className="text-stone-400 shrink-0 ico-pop"/>
              <span className="text-sm font-medium truncate flex-1" title={path}>{path}</span>
              <span className="text-[11px] font-semibold tabular-nums shrink-0" style={{color:meta.color}}>{info.count} {info.count===1?'issue':'issues'}</span>
              <ArrowRight size={13} className="ico-right text-stone-400 shrink-0"/>
            </button>
          })}
        </div>
      </section>
    </div>}

    {/* Compact Scanner Coverage Strip */}
    <section aria-label="Scanner coverage" className="pt-3 border-t border-[var(--po-line)] flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-stone-600">
      <span className="font-bold uppercase tracking-[0.1em] text-stone-400 text-[10.5px]">Scanners</span>
      {Object.entries(r.counts).map(([t,[a,b]])=>{
        const hits=r.findings.filter(f=>f.tool===t).length
        return <span key={t} className="inline-flex items-center gap-1.5 tabular-nums">
          <span className="status-dot" data-state={a<b?'Checking':'Available'}/>
          <b className="text-stone-800">{t}</b>
          <span className="text-stone-400">{a}/{b}</span>
          {hits>0&&<span className="font-semibold text-stone-700">({hits})</span>}
        </span>
      })}
    </section>
    <CelebrationModal data={celebrate} onClose={()=>setCelebrate(null)}/>
  </div>
}
