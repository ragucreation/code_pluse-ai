import {useProject} from './Projects'
import {Progress,scan} from './Progress'
import type {Result} from './ScanCard'
import {useEffect,useRef,useState} from 'react'
import {
  AlertCircle,ArrowRight,Check,CheckCircle2,FileArchive,FileCheck2,
  Loader2,ShieldCheck,Sparkles,UploadCloud
} from 'lucide-react'
import './review-stage.css'
import {cleanName} from './lib/utils'

type CheckState={
  status:'checking'|'valid'|'invalid'
  step:number
  name:string
  size:number
  reason?:string
  stats?:{entries:number,scannable:number,skipped:number,oversized:number,unpackedBytes:number}
}

const VALIDATE_STEPS=[
  'Archive format',
  'Entry & unpacked limits',
  'Safety checks',
  'Source encoding',
] as const

const LIMITS=[
  {value:'500 MiB',label:'Maximum ZIP size'},
  {value:'25,000',label:'Archive entries'},
  {value:'1 GiB',label:'Unpacked total'},
  {value:'5 MiB',label:'Maximum per file'},
] as const

function formatBytes(n:number){
  if(n>=1024*1024)return (n/(1024*1024)).toFixed(1)+' MiB'
  if(n>=1024)return Math.round(n/1024)+' KiB'
  return n+' B'
}

export function Review({onStart,onFinish}:{onStart:(name:string)=>void,onFinish:(name:string,result?:Result)=>void}){
  const project=useProject()
  const [file,pick]=useState<File>()
  const [validated,setValidated]=useState(false)
  const [stats,setStats]=useState<CheckState['stats']>()
  const [dragging,setDragging]=useState(false)
  const [error,fail]=useState('')
  const [stage,setStage]=useState('ZIP')
  const [busy,wait]=useState(false)
  const [check,setCheck]=useState<CheckState|null>(null)
  const modal=useRef<HTMLDialogElement>(null)
  const abortRef=useRef<AbortController|null>(null)
  const timerRef=useRef<number|undefined>(undefined)

  useEffect(()=>{
    const el=modal.current
    if(!el)return
    if(check){if(!el.open)el.showModal()}
    else if(el.open){el.close()}
  },[check])

  useEffect(()=>()=>{
    abortRef.current?.abort()
    if(timerRef.current)window.clearTimeout(timerRef.current)
  },[])

  function closeModal(){
    abortRef.current?.abort()
    if(timerRef.current)window.clearTimeout(timerRef.current)
    setCheck(null)
  }

  async function choose(f?:File){
    if(!f||busy)return
    abortRef.current?.abort()
    if(timerRef.current)window.clearTimeout(timerRef.current)
    pick(undefined)
    setValidated(false)
    setStats(undefined)
    fail('')
    const still=document.documentElement.classList.contains('still')||matchMedia('(prefers-reduced-motion: reduce)').matches
    setCheck({status:'checking',step:0,name:f.name,size:f.size})
    if(!/\.zip$/i.test(f.name)||f.size>524288000){
      const msg='Choose a .zip archive up to 500 MiB.'
      setCheck({status:'invalid',step:0,name:f.name,size:f.size,reason:msg})
      fail(msg)
      return
    }
    const ctrl=new AbortController()
    abortRef.current=ctrl
    const bump=(step:number)=>setCheck(old=>old&&old.status==='checking'?{...old,step:Math.max(old.step,step)}:old)
    const t1=window.setTimeout(()=>bump(1),still?0:170)
    const t2=window.setTimeout(()=>bump(2),still?0:360)
    const t3=window.setTimeout(()=>bump(3),still?0:540)
    const started=performance.now()
    try{
      const res=await fetch('/api/validate',{method:'POST',headers:{'Content-Type':'application/zip'},body:f,signal:ctrl.signal})
      const data=await res.json().catch(()=>({}))
      if(ctrl.signal.aborted)return
      const minWait=still?0:Math.max(0,720-(performance.now()-started))
      if(minWait)await new Promise(r=>setTimeout(r,minWait))
      if(ctrl.signal.aborted)return
      if(!res.ok||!data.valid){
        const msg=typeof data.detail==='string'?data.detail:'Invalid or unsupported ZIP archive.'
        const failStep=/entry|25,000|12,000|600|250|1024 MiB|1 GiB|500 MiB|200 MiB|5 MiB/i.test(msg)?1:/unsafe|unsupported file|link|nested|binar|exec/i.test(msg)?2:/utf-8|text file/i.test(msg)?3:1
        setCheck({status:'invalid',step:failStep,name:f.name,size:f.size,reason:msg})
        fail(msg)
        return
      }
      const nextStats={entries:data.entries,scannable:data.scannable,skipped:data.skipped,oversized:data.oversized,unpackedBytes:data.unpackedBytes}
      pick(f)
      setValidated(true)
      setStats(nextStats)
      setCheck({status:'valid',step:4,name:f.name,size:f.size,stats:nextStats})
      timerRef.current=window.setTimeout(()=>setCheck(null),still?250:880)
    }catch(e){
      if(ctrl.signal.aborted)return
      const msg=e instanceof Error?e.message:'Could not validate archive.'
      setCheck({status:'invalid',step:1,name:f.name,size:f.size,reason:msg})
      fail(msg)
    }finally{
      window.clearTimeout(t1);window.clearTimeout(t2);window.clearTimeout(t3)
    }
  }

  async function run(){
    if(!file||!validated||busy||check?.status==='checking')return
    wait(true);fail('');onStart(file.name)
    setStage('ZIP')
    try{onFinish(file.name,await scan(file,setStage,project.id))
    }catch(e){onFinish(file.name);fail(e instanceof Error?e.message:'Review unavailable.')}
    finally{wait(false)}
  }

  if(busy)return <Progress stage={stage} fileName={file?.name}/>

  const canRun=Boolean(file&&validated&&!busy&&check?.status!=='checking')
  const progressPct=check?check.status==='valid'?100:check.status==='invalid'?Math.round(((check.step+0.5)/4)*100):Math.min(92,Math.round(((check.step+0.6)/4)*100)):0

  return (
    <div className="rv-shell">
      <header className="rv-hero">
        <span className="rv-kicker"><Sparkles size={12} className="ico-sparkle-live"/>Local Static Analysis</span>
        <h1 className="rv-title">Review your project</h1>
        <p className="rv-sub">Upload a UTF-8 source ZIP without images, binaries or nested archives, then run Python, JavaScript, TypeScript, React &amp; secret checks.</p>
      </header>

      <section className="rv-launcher" aria-label="Upload project archive">
        <div className="rv-drop-frame" data-dragging={dragging} data-ready={Boolean(validated&&file)}>
          <label
            data-dragging={dragging}
            data-ready={Boolean(validated&&file)}
            onDragEnter={e=>{e.preventDefault();setDragging(true)}}
            onDragOver={e=>{e.preventDefault();setDragging(true)}}
            onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setDragging(false)}}
            onDrop={e=>{e.preventDefault();setDragging(false);choose(e.dataTransfer.files[0])}}
            className="rv-dropzone focus-within:outline">

            {/* Ambient Animated Layers */}
            <i className="rv-drop-glow" aria-hidden="true"/>
            <i className="rv-drop-sweep" aria-hidden="true"/>

            <div className="rv-icon-stage" aria-hidden="true">
              <i className="rv-orbit rv-orbit-1"/>
              <i className="rv-orbit rv-orbit-2"/>
              <span className="rv-drop-icon">
                {validated&&file?<FileCheck2 size={30} className="zip-pop-in"/>:file?<FileArchive size={30}/>:<UploadCloud size={30} className="rv-cloud-float"/>}
              </span>
            </div>

            <strong className="rv-drop-title">
              {file?cleanName(file.name):dragging?'Release to check archive':'Drop a project ZIP here'}
            </strong>
            <p className="rv-drop-sub">
              {validated&&file?'Archive verified locally and ready to scan.':'Python, JS, JSX, TS, TSX, MJS & CJS'}
            </p>

            {validated&&file&&stats&&<div className="rv-file-meta">
              <span className="rv-pill" data-ok="true"><CheckCircle2 size={12}/>Ready</span>
              <span className="rv-pill">{stats.scannable} scannable</span>
              <span className="rv-pill">{stats.entries} entries</span>
              <span className="rv-pill">{formatBytes(stats.unpackedBytes)}</span>
              {stats.skipped>0&&<span className="rv-pill">{stats.skipped} outside lint scope</span>}
            </div>}

            <span className="rv-browse">
              {file?'Choose another ZIP':'Browse files'}
            </span>
            <input disabled={busy} type="file" accept=".zip" className="sr-only" onChange={e=>{choose(e.target.files?.[0]);e.target.value=''}}/>
            <i className="rv-scan-beam" aria-hidden="true"/>
          </label>
        </div>

        <button disabled={!canRun} onClick={run} className="rv-cta">
          <span>{busy?'Scanning…':canRun?(error?'Retry scan':'Run scan'):'Insert a valid ZIP to scan'}</span>
          <ArrowRight size={17} className="rv-cta-arr"/>
        </button>

        {error&&<p role="alert" className="rv-err"><AlertCircle size={15} className="shrink-0"/>{error}</p>}

        {/* Full-Width Single-Row Limits Strip */}
        <div className="rv-limits-strip" aria-label="Archive limits">
          {LIMITS.map((item,i)=><div key={item.label} className="rv-limit-cell" style={{animationDelay:(140+i*55)+'ms'}}>
            <strong>{item.value}</strong>
            <span>{item.label}</span>
          </div>)}
        </div>

        <div className="rv-foot-note">
          <span className="inline-flex items-center gap-1.5"><ShieldCheck size={13}/>Local only. Code is never executed or sent to AI during review.</span>
          {file&&validated&&<button type="button" className="rv-recheck" onClick={()=>choose(file)}>Check again</button>}
        </div>
      </section>

      {/* Apple-Style Unified Validation Sheet — NO nested boxes */}
      <dialog ref={modal} className="ap-modal" aria-label="Archive validation" aria-live="polite" onCancel={e=>{e.preventDefault();closeModal()}}>
        {check&&<div>
          <div className="ap-head">
            <div className="ap-glyph" data-status={check.status}>
              {check.status==='checking'&&<Loader2 size={28} strokeWidth={1.8} className="animate-spin"/>}
              {check.status==='valid'&&<CheckCircle2 size={34} strokeWidth={1.75} className="zip-pop-in"/>}
              {check.status==='invalid'&&<AlertCircle size={34} strokeWidth={1.75} className="zip-pop-in"/>}
            </div>
            <h2 className="ap-title">
              {check.status==='checking'?'Checking archive':check.status==='valid'?'Ready to scan':'Unable to scan'}
            </h2>
            <p className="ap-file" title={cleanName(check.name)}>{cleanName(check.name)} · {formatBytes(check.size)}</p>
          </div>

          <div className="ap-hair-progress" data-status={check.status} aria-hidden="true">
            <i style={{width:`${progressPct}%`}}/>
          </div>

          <div className="ap-steps">
            {VALIDATE_STEPS.map((label,idx)=>{
              const state=check.status==='valid'?'done':check.status==='invalid'?(idx<check.step?'done':idx===check.step?'fail':'pending'):(idx<check.step?'done':idx===check.step?'running':'pending')
              const val=state==='done'?'OK':state==='fail'?'Failed':state==='running'?'Checking':'—'
              return <div key={label} className="ap-step" data-state={state}>
                <span className="ap-step-dot">
                  {state==='running'&&<Loader2 size={13} className="animate-spin"/>}
                  {state==='done'&&<Check size={13} strokeWidth={2.5} className="text-emerald-600 zip-pop-in"/>}
                  {state==='fail'&&<AlertCircle size={13} strokeWidth={2.2} className="text-[#ff3b30] zip-pop-in"/>}
                </span>
                <span className="ap-step-label">{label}</span>
                <span className="ap-step-val">{val}</span>
              </div>
            })}
          </div>

          {check.status==='valid'&&check.stats&&<p className="ap-summary">
            {check.stats.scannable} scannable · {check.stats.entries.toLocaleString()} entries · {check.stats.skipped?`${check.stats.skipped.toLocaleString()} skipped · `:''}{formatBytes(check.stats.unpackedBytes)} unpacked{check.stats.skipped>0?` · ${check.stats.skipped} outside lint scope`:''}
          </p>}

          {check.status==='invalid'&&<>
            <p className="ap-error" role="alert">{check.reason}</p>
            <div className="ap-footer">
              <button type="button" onClick={closeModal}>Choose another ZIP</button>
            </div>
          </>}
        </div>}
      </dialog>
    </div>
  )
}
