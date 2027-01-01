import {useContext} from 'react'
import {ScanIdentity} from './Marks'
import {remember} from './GuidedTour'
import {aiFetch,exported} from './privacy'
import {type ReactNode,useEffect,useMemo,useRef,useState} from 'react'
import {
  AlertCircle,AlertTriangle,ArrowDown,Check,ChevronLeft,ChevronRight,
  Copy,Download,ExternalLink,Filter,Loader2,RefreshCw,Search,
  ShieldAlert,Sparkles,Wand2,WrapText,X
} from 'lucide-react'
import type {Result} from './ScanCard'
import {tech} from './Architecture'
import {useAI} from './AISettings'
import {CelebrationModal,type CelebrationData} from './CelebrationModal'
import AIOrbFace from '@/components/smoothui/ai-orb-face'
import './code-view.css'

type Finding=Result['findings'][number]
type FixResult={
  fixedCode:string
  summary:string
  beforeCount:number
  afterCount:number
  afterFindings:Finding[]
  checkedTools:string[]
  verificationErrors:Record<string,string>
  secretBlocked:boolean
}

function highlightText(text:string,query:string):ReactNode{
  if(!query)return text||' '
  const lower=text.toLowerCase(),q=query.toLowerCase()
  const parts:ReactNode[]=[]
  let i=0,hit=0
  while(i<text.length){
    const idx=lower.indexOf(q,i)
    if(idx<0){parts.push(text.slice(i));break}
    if(idx>i)parts.push(text.slice(i,idx))
    parts.push(<mark key={hit++} className="cv-hit">{text.slice(idx,idx+q.length)}</mark>)
    i=idx+q.length
  }
  return parts.length?parts:(text||' ')
}

export function CodeView({initialLine=0,resumeFilter,file,result,review,pending}:{initialLine?:number,resumeFilter?:{query?:string,onlyErr?:boolean},file:string,result:Result,review:(i:number)=>void,pending:boolean}){
  const {provider,model,configured}=useAI()
  const uid=useContext(ScanIdentity)
  const [page,setPage]=useState(Math.floor(Math.max(0,initialLine-1)/250))
  const [selected,select]=useState(initialLine)
  const [flashLine,setFlashLine]=useState(0)
  const [query,setQuery]=useState(resumeFilter?.query??'')
  const [wrap,setWrap]=useState(false)
  const [onlyErr,setOnlyErr]=useState(!!resumeFilter?.onlyErr)
  const [copiedOrig,setCopiedOrig]=useState(false)

  // AI Fix & Verify state
  const [confirmOpen,setConfirmOpen]=useState(false)
  const [fixing,setFixing]=useState(false)
  const [verifying,setVerifying]=useState(false)
  const [fixError,setFixError]=useState('')
  const [fix,setFix]=useState<FixResult|null>(null)
  const [editedCode,setEditedCode]=useState('')
  const [tab,setTab]=useState<'code'|'edit'>('code')
  const [copied,setCopied]=useState(false)
  const [celebrate,setCelebrate]=useState<CelebrationData|null>(null)
  useEffect(()=>{
    if(!confirmOpen)return
    const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')setConfirmOpen(false)}
    window.addEventListener('keydown',onKey)
    return ()=>window.removeEventListener('keydown',onKey)
  },[confirmOpen])

  const codeRef=useRef<HTMLDivElement>(null)
  const source=result.sourceFiles?.[file]
  const tags=tech(file,result)
  const fileFindings=useMemo(()=>result.findings
    .map((f,idx)=>({f,idx}))
    .filter(x=>x.f.file===file)
    .sort((a,b)=>(a.f.line||0)-(b.f.line||0)),[result.findings,file])
  const hasSecret=fileFindings.some(x=>x.f.tool==='Gitleaks')
  const tooLarge=typeof source==='string'&&source.length>24000
  const baseName=file.split('/').pop()||file

  useEffect(()=>{
    if(initialLine&&typeof source==='string'){
      setPage(Math.floor((initialLine-1)/250))
      select(initialLine);setFlashLine(initialLine)
      const t=setTimeout(()=>codeRef.current?.querySelector('[data-line="'+initialLine+'"]')?.scrollIntoView({block:'center'}),100)
      return ()=>clearTimeout(t)
    }
  },[file,initialLine,source])
  useEffect(()=>{
    if(typeof source==='string')remember(uid,{file,line:selected&&Math.floor((selected-1)/250)===page?selected:page*250+1,query,onlyErr})
  },[uid,file,source,selected,page,query,onlyErr])
  if(typeof source!=='string'){
    return <div className="cv-empty">
      {!result.sourceFiles?'Rescan the ZIP to view source code.':result.previews?.some((p,i)=>result.findings[i].file===file&&'hidden' in p)?'Source hidden by privacy checks.':'Source unavailable for this file type or incomplete secret check.'}
    </div>
  }

  const lines=source.split(/\r\n?|\n/)
  const byLine=new Map<number,number[]>()
  result.findings.forEach((f,i)=>{if(f.file===file&&f.line)byLine.set(f.line,[...byLine.get(f.line)??[],i])})
  const size=250
  const first=page*size
  const checked=!result.partial&&!result.excluded?.some(x=>x.file===file)
  const findingLines=[...byLine.keys()].sort((a,b)=>a-b)
  const q=query.trim().toLowerCase()
  const matchCount=q?lines.filter(l=>l.toLowerCase().includes(q)).length:0

  const statusTone=fileFindings.length?'danger':checked?'clean':'warn'
  const statusLabel=fileFindings.length?'Needs review':checked?'Clean':'Limited coverage'

  function jumpToLine(lineNo:number){
    if(!lineNo)return
    const targetPage=Math.floor((lineNo-1)/size)
    const changed=onlyErr||targetPage!==page
    setOnlyErr(false)
    if(targetPage!==page)setPage(targetPage)
    select(lineNo)
    setFlashLine(0)
    const focusLine=()=>{
      setFlashLine(lineNo)
      const el=codeRef.current?.querySelector(`[data-line="${lineNo}"]`)
      if(el)el.scrollIntoView({behavior:'smooth',block:'center'})
    }
    if(changed)setTimeout(focusLine,35)
    else requestAnimationFrame(focusLine)
  }

  function jumpNext(){
    if(!findingLines.length)return
    const next=findingLines.find(l=>l>selected)??findingLines[0]
    jumpToLine(next)
  }

  function copyOriginal(){
    navigator.clipboard.writeText(source!).then(()=>{
      setCopiedOrig(true);setTimeout(()=>setCopiedOrig(false),1600)
    }).catch(()=>{})
  }

  async function runFix(){
    setConfirmOpen(false);setFixing(true);setFixError('')
    try{
      const res=await aiFetch('/api/fix-file',{
        method:'POST',
        headers:{'Content-Type':'application/json','X-CodePulse-Model':provider+'/'+model},
        body:JSON.stringify({
          filename:file,
          code:source,
          findings:fileFindings.map(({f})=>({tool:f.tool,rule:f.rule,line:f.line,severity:f.severity,message:f.message}))
        })
      })
      const data=await res.json()
      if(!res.ok)throw Error(typeof data.detail==='string'?data.detail:'Could not generate fix.')
      setFix(data)
      setEditedCode(data.fixedCode)
      setTab('code')
      if(data.afterCount===0&&!data.secretBlocked&&!Object.keys(data.verificationErrors||{}).length){
        setCelebrate({
          tone:'success',
          kicker:'AI Auto-Fix Verified',
          title:'File fixed & verified clean!',
          message:`${baseName} passed local static verification with zero remaining findings.`,
          stats:[
            {label:'Before',value:data.beforeCount},
            {label:'After',value:0},
            {label:'Scanners',value:data.checkedTools?.length||0},
          ],
          ctaLabel:'Awesome, continue',
        })
      }
    }catch(e){
      setFixError(e instanceof Error?e.message:'Fix generation failed.')
    }finally{
      setFixing(false)
    }
  }

  async function reVerify(){
    if(!fix||verifying)return
    setVerifying(true);setFixError('')
    try{
      const res=await fetch('/api/verify-file',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({filename:file,code:editedCode})
      })
      const data=await res.json()
      if(!res.ok)throw Error(typeof data.detail==='string'?data.detail:'Verification failed.')
      const nextFix={
        ...fix,
        fixedCode:editedCode,
        afterCount:data.findings.length,
        afterFindings:data.findings,
        checkedTools:data.checkedTools,
        verificationErrors:data.errors,
        secretBlocked:data.secretDetected
      }
      setFix(nextFix)
      if(nextFix.afterCount===0&&!nextFix.secretBlocked&&!Object.keys(nextFix.verificationErrors||{}).length){
        setCelebrate({
          tone:'success',
          kicker:'Re-verification Passed',
          title:'File verified clean!',
          message:`${baseName} has zero remaining findings after re-verification.`,
          stats:[
            {label:'Before',value:nextFix.beforeCount},
            {label:'After',value:0},
            {label:'Scanners',value:nextFix.checkedTools?.length||0},
          ],
          ctaLabel:'Awesome, continue',
        })
      }
    }catch(e){
      setFixError(e instanceof Error?e.message:'Could not verify code.')
    }finally{
      setVerifying(false)
    }
  }

  function downloadFixed(){
    if(!fix||fix.secretBlocked)return
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([editedCode],{type:'text/plain;charset=utf-8'}))
    a.download=baseName
    a.click();exported()
    setTimeout(()=>URL.revokeObjectURL(a.href),1500)
  }

  function copyFixed(){
    navigator.clipboard.writeText(editedCode).then(()=>{
      setCopied(true);setTimeout(()=>setCopied(false),1800)
    }).catch(()=>{})
  }

  const canFix=!hasSecret&&!tooLarge&&configured&&fileFindings.length>0
  const isClean=fix&&fix.afterCount===0&&!fix.secretBlocked&&!Object.keys(fix.verificationErrors).length
  const visibleSlice=lines
    .map((text,i)=>({n:i+1,text}))
    .slice(onlyErr?0:first,onlyErr?lines.length:first+size)
    .filter(({n})=>!onlyErr||byLine.has(n))

  return <div className="cv-body">
    {/* Borderless Metrics + Search + AI Fix Action Strip */}
    <div className="cv-meta-bar">
      <div className="space-y-2">
        <div className="cv-metrics">
          <div className="cv-metric" data-tone={fileFindings.length?'danger':'clean'}>
            <b>{fileFindings.length}</b>
            <span>{fileFindings.length===1?'Finding':'Findings'}</span>
          </div>
          <div className="cv-metric">
            <b>{lines.length}</b>
            <span>Lines</span>
          </div>
          <div className="cv-metric" data-tone={statusTone}>
            <b><i className="cv-status-dot" data-tone={statusTone} aria-hidden="true"/>{statusLabel}</b>
            <span>Scan status</span>
          </div>
        </div>
        {tags.length>0&&<div className="cv-tags">
          {tags.map(t=><span className="cv-tag" key={t}><i aria-hidden="true"/>{t}</span>)}
        </div>}
      </div>

      <div className="cv-controls">
        <label className="cv-search" aria-label="Search inside file">
          <Search size={14}/>
          <input placeholder="Search lines…" value={query} onChange={e=>setQuery(e.target.value)}/>
          {q&&<><small>{matchCount}</small><button type="button" aria-label="Clear search" onClick={()=>setQuery('')}><X size={13}/></button></>}
        </label>
        {findingLines.length>0&&<button type="button" className="chip icon-trigger text-xs h-[34px]" onClick={jumpNext} title="Jump to next finding line">
          <ArrowDown size={13}/>Next issue
        </button>}
        {!fix&&<button
          className="cv-ai-btn"
          disabled={!canFix||fixing||pending}
          title={hasSecret?'Possible secret detected — fix manually':tooLarge?'File exceeds 24,000 characters':!configured?'Configure an AI provider in Settings':!fileFindings.length?'No findings to fix':'Generate a minimal AI fix and verify with local scanners'}
          onClick={()=>{setFixError('');setConfirmOpen(true)}}
        >
          {fixing?<Loader2 size={14} className="animate-spin"/>:<Wand2 size={14}/>}
          <span>{fixing?'Fixing & verifying…':'Fix with AI'}</span>
        </button>}
      </div>
    </div>

    {/* Quick Jump Strip for Finding Lines */}
    {fileFindings.length>0&&<div className="cv-jump-rail" aria-label="Jump to findings">
      <span className="cv-jump-label">Issues</span>
      {fileFindings.map(({f,idx})=>{
        const l=f.line||0
        return <button key={idx} type="button" className="cv-jump" aria-pressed={l>0&&selected===l} onClick={()=>l?jumpToLine(l):review(idx)} title={f.message}>
          <b>{l?'L'+l:'—'}</b>
          <span>{f.rule}</span>
        </button>
      })}
    </div>}

    {hasSecret&&<p className="cv-notice" data-tone="danger"><ShieldAlert size={15}/>Possible secret detected in this file — AI Auto-Fix is disabled for security. Fix manually.</p>}
    {tooLarge&&<p className="cv-notice" data-tone="warn">File is larger than 24,000 characters. Fix individual lines using Cursor or VS Code.</p>}
    {fixError&&<p role="alert" className="cv-notice" data-tone="danger"><AlertCircle size={15}/>{fixError}</p>}

    {/* Floating Apple-Style Privacy Confirmation Dialog (No inline push-down!) */}
    {confirmOpen&&<div className="cv-modal-backdrop" role="dialog" aria-modal="true" aria-label={`Send ${baseName} to ${provider}`} onClick={e=>{if(e.target===e.currentTarget)setConfirmOpen(false)}}>
      <div className="cv-modal">
        <button type="button" className="cv-modal-close" aria-label="Close dialog" onClick={()=>setConfirmOpen(false)}><X size={15}/></button>
        <div className="cv-modal-head">
          <span className="cv-modal-ico" data-orb-theme="black" aria-hidden="true">
            <AIOrbFace size={58} pose="idle"/>
          </span>
          <h3>Send {baseName} to {provider}?</h3>
          <p>CodePulse will generate a minimal fix and automatically re-check it locally with Ruff, ESLint, Bandit, Semgrep &amp; Gitleaks before download.</p>
        </div>
        <div className="cv-modal-stats">
          <div><b>{source.length.toLocaleString()}</b><span>Chars</span></div>
          <div><b>{fileFindings.length}</b><span>{fileFindings.length===1?'Finding':'Findings'}</span></div>
          <div><b title={model}>{model.length>18?model.slice(0,17)+'…':model}</b><span>Model</span></div>
        </div>
        <div className="cv-modal-actions">
          <button type="button" className="cv-modal-cancel" onClick={()=>setConfirmOpen(false)}>Cancel</button>
          <button type="button" className="cv-modal-ok" onClick={runFix}><Wand2 size={14}/><span>OK · Fix &amp; verify</span></button>
        </div>
      </div>
    </div>}

    {!onlyErr&&lines.length>size&&<div className="flex items-center gap-2">
      <button className="chip icon-trigger text-xs" disabled={!page} onClick={()=>setPage(page-1)}><ChevronLeft size={14} className="ico-left"/>Previous</button>
      <span className="text-xs text-stone-500 tabular-nums">{first+1} – {Math.min(first+size,lines.length)} of {lines.length}</span>
      <button className="chip icon-trigger text-xs" disabled={first+size>=lines.length} onClick={()=>setPage(page+1)}>Next<ChevronRight size={14} className="ico-right"/></button>
    </div>}

    {/* Side-by-side: LEFT = Original green/red code, RIGHT = Fixed code / Edit */}
    <div className={fix?'cv-split':'cv-single'}>
      {/* LEFT: White Code Frame (green clean lines / red error lines) */}
      <section className="cv-frame" aria-label="Source code">
        <div className="cv-chrome">
          <div className="cv-chrome-left">
            <span className="cv-dots" aria-hidden="true"><i/><i/><i/></span>
            <span className="cv-chrome-name">{baseName}</span>
            <span className="cv-chrome-meta">{lines.length} lines</span>
          </div>
          <div className="cv-chrome-actions">
            {fileFindings.length>0&&<button type="button" className="cv-tool-btn" aria-pressed={onlyErr} onClick={()=>setOnlyErr(v=>!v)}>
              <Filter size={12}/>{onlyErr?'Showing issues':'Only issues'}
            </button>}
            <button type="button" className="cv-tool-btn" aria-pressed={wrap} onClick={()=>setWrap(v=>!v)}>
              <WrapText size={12}/>Wrap
            </button>
            <button type="button" className="cv-tool-btn" onClick={copyOriginal}>
              {copiedOrig?<Check size={12} className="text-emerald-700"/>:<Copy size={12}/>}
              {copiedOrig?'Copied':'Copy'}
            </button>
          </div>
        </div>

        <div ref={codeRef} className="cv-code" data-wrap={wrap} key={page+'-'+onlyErr} tabIndex={0}>
          {visibleSlice.map(({n,text})=>{
            const ids=byLine.get(n)
            const isSel=selected===n
            const isFlash=flashLine===n
            const inner=<>
              <span className="cv-lnum">{n}</span>
              <code>{highlightText(text,q)}</code>
            </>
            return ids
              ?<button
                key={n}
                data-line={n}
                disabled={pending}
                className={`cv-row cv-err${isSel?' cv-selected':''}${isFlash?' cv-flash':''}`}
                title={ids.map(i=>result.findings[i].message).join(' / ')}
                onClick={()=>{select(n);review(ids[0])}}
              >
                {inner}
                <b className="cv-rule-pill"><AlertCircle size={11}/>{ids.map(i=>result.findings[i].rule).join(', ')}</b>
              </button>
              :<div key={n} data-line={n} onClick={()=>select(n)} style={isSel?{background:"#d4f4ee"}:undefined} className={`cv-row ${checked?'cv-clean':'cv-plain'}`}>{inner}</div>
          })}
          {!visibleSlice.length&&<p className="p-6 text-center text-xs text-stone-500">No lines to display.</p>}
        </div>
      </section>

      {/* RIGHT: Compact Fixed code / Edit panel */}
      {fix&&<section aria-label="AI fix preview" className="fx-panel rise-in">
        <div className="fx-topbar">
          <div className="cv-seg" role="tablist" data-pos={tab==='edit'?'1':'0'}>
            <i className="cv-seg-thumb" aria-hidden="true"/>
            {([['code','Fixed code'],['edit','Edit']] as const).map(([id,label])=>
              <button key={id} role="tab" aria-selected={tab===id} onClick={()=>setTab(id)}>{label}</button>)}
          </div>
          <button className="chip icon-trigger text-xs ml-auto" onClick={copyFixed}>
            {copied?<Check size={13} className="text-emerald-700"/>:<Copy size={13}/>}
            {copied?'Copied':'Copy'}
          </button>
        </div>

        {tab==='code'?<div className="fx-diff" tabIndex={0}>
          {editedCode.replace(/\r\n?/g,'\n').split('\n').map((line,idx)=><div key={idx} className="fx-line fx-same">
            <span className="fx-num">{idx+1}</span>
            <code>{line||' '}</code>
          </div>)}
        </div>:<div className="p-3 flex-1 min-h-0 flex flex-col">
          <textarea className="fx-editor" value={editedCode} onChange={e=>setEditedCode(e.target.value)} spellCheck={false}/>
        </div>}
      </section>}
    </div>

    {/* BELOW both boxes: Verification badge, Re-verify, Download, and Summary */}
    {fix&&<div className="fx-footer rise-in">
      <div className="flex flex-wrap items-center gap-2.5">
        {fix.secretBlocked
          ?<span className="badge" data-state="Offline"><span className="status-dot" data-state="Offline"/>Secret flagged — blocked</span>
          :isClean
          ?<span className="badge" data-state="Available"><span className="status-dot" data-state="Available"/>Before: {fix.beforeCount} → After: 0 · Verified</span>
          :<span className="badge" data-state="Checking"><span className="status-dot" data-state="Checking"/>Before: {fix.beforeCount} → After: {fix.afterCount} remaining</span>}
        {fix.checkedTools.length>0&&<span className="text-xs text-stone-500">Verified with {fix.checkedTools.join(', ')}</span>}
        <div className="flex flex-wrap gap-2 ml-auto">
          <button className="chip icon-trigger text-xs" disabled={verifying} onClick={reVerify}>
            <RefreshCw size={13} className={verifying?'animate-spin':'ico-spin'}/>{verifying?'Checking…':'Re-verify'}
          </button>
          <button className="primary icon-trigger text-xs" disabled={fix.secretBlocked} onClick={downloadFixed}>
            <Download size={13} className="ico-down"/>Download {baseName}
          </button>
        </div>
      </div>

      <div className="fx-summary">
        <b className="text-xs uppercase tracking-[0.1em] text-stone-500 block mb-1">Summary</b>
        <p className="text-sm text-stone-700">{fix.summary}</p>
      </div>

      {fix.afterFindings.length>0&&!fix.secretBlocked&&<div className="text-xs bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-1">
        <b className="flex items-center gap-1.5 text-amber-900"><AlertTriangle size={13}/>Remaining issues after verification</b>
        {fix.afterFindings.map((af,idx)=><p key={idx} className="text-amber-900">Line {af.line??'—'} · <b>{af.tool} / {af.rule}</b> — {af.message}</p>)}
      </div>}

      {Object.keys(fix.verificationErrors).length>0&&<div className="text-xs bg-stone-100 rounded-xl p-2.5 text-stone-600">
        Note: {Object.entries(fix.verificationErrors).map(([t,m])=>`${t}: ${m}`).join(' · ')}
      </div>}
    </div>}

    {byLine.get(selected)?.map(i=><div key={i} className="cv-sel-bar">
      <div className="cv-sel-text">
        <b>Line {selected} · {result.findings[i].tool} / {result.findings[i].rule}</b>
        <span>{result.findings[i].message}</span>
      </div>
      <button disabled={pending} className="chip text-xs" onClick={()=>review(i)}><Sparkles size={13}/>Review in AI</button>
    </div>)}
    <CelebrationModal data={celebrate} onClose={()=>setCelebrate(null)}/>
  </div>
}

function CursorLogo(){
  return <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
    <path d="M12 2L3.2 7v10L12 22l8.8-5V7L12 2z" fill="#18181b"/>
    <path d="M12 2l8.8 5L12 12 3.2 7 12 2z" fill="#52525b"/>
    <path d="M12 12v10l8.8-5V7L12 12z" fill="#27272a"/>
    <path d="M12 4.6L18.4 8.3 12 12 5.6 8.3 12 4.6z" fill="#f4f4f5" opacity=".2"/>
    <path d="M12 6.8l4.4 2.5L12 16l-4.4-6.7L12 6.8z" fill="#fff"/>
  </svg>
}

function VSCodeLogo(){
  return <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
    <path d="M17.5 2.1L8.4 10.4 4.1 7.1 2.2 8.2v7.6l1.9 1.1 4.3-3.3 9.1 8.3 4.3-2.1V4.2l-4.3-2.1z" fill="#007acc"/>
    <path d="M17.5 2.1L8.4 10.4l4.1 3.1 9.3-9.3-4.3-2.1z" fill="#1f9cf0"/>
    <path d="M17.5 21.9l4.3-2.1V4.2l-4.3-2.1v19.8z" fill="#0065a9"/>
    <path d="M4.1 16.9L8.4 13.6 4.1 7.1 2.2 8.2v7.6l1.9 1.1z" fill="#005ba1" opacity=".85"/>
  </svg>
}

export function FixLinks({finding,root,save}:{finding:Finding,root:string,save:(s:string)=>void}){
  const [editor,set]=useState('')
  const [status,note]=useState('')
  const base=root.trim().replaceAll('\\','/').replace(/\/+$/,'')
  const file=finding.file
  const path=base+'/'+file
  const valid=/^[a-z]:\//i.test(path)&&!path.slice(2).split('/').some(part=>/[. ]$|[:*?"<>|\x00-\x1f]/.test(part))
  const line=Number.isInteger(finding.line)&&finding.line>0?finding.line:1
  const url=(editor==='Cursor'?'cursor':'vscode')+'://file/'+path.slice(0,3)+path.slice(3).split('/').map(encodeURIComponent).join('/')+':'+line
  const request='Review '+finding.tool+' '+finding.rule+' at line '+line+'. Check whether it applies, suggest a minimal correction and explain how to verify it. Preserve unrelated behavior.'
  return <div className="my-3">
    <div className="flex flex-wrap gap-2">{['Cursor','VS Code'].map(e=><button className="chip icon-trigger" key={e} onClick={()=>{set(editor===e?'':e);note('')}}>{e==='Cursor'?<CursorLogo/>:<VSCodeLogo/>}Fix in {e}</button>)}</div>
    {editor&&<div className="my-3 text-sm grid gap-2 break-all">
      <label>Local folder containing {file}<input className="block w-full border rounded-lg p-2 mt-1" placeholder="D:\Projects\my-app" value={root} onChange={e=>save(e.target.value)}/></label>
      <p>Check the extracted file path before opening. Paste the fix request in your editor chat. No automatic edits.</p>
      {valid?<><b>{path} &middot; Line {line}</b>
      <a className="primary icon-trigger w-fit" href={url} onClick={()=>navigator.clipboard.writeText(request).then(()=>note('Fix request copied.')).catch(()=>note(request))}><Copy size={15}/>Copy request &amp; open {editor}<ExternalLink size={14} className="ico-up-right"/></a></>:root&&<p>Enter an absolute Windows folder path.</p>}
      {status&&<p role="status" className="inline-flex items-center gap-1.5 text-emerald-700"><Check size={14}/>{status}</p>}
    </div>}
  </div>
}
