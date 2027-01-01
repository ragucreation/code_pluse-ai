import type {Result} from './ScanCard'
import {useEffect,useState} from 'react'
import {AlertTriangle,Check,Loader2} from 'lucide-react'
import './review-stage.css'
import {cleanName} from './lib/utils'

function ScanningDoc3D({done}:{done:boolean}){
  return <div className="sd-wrap" data-done={done} aria-hidden="true">
    <div className="sd-scene">
      <div className="sd-card">
        <i className="sd-spine"/>
        <div className="sd-front">
          <i className="sd-avatar"/>
          <i className="sd-line sd-l1"/>
          <i className="sd-line sd-l2"/>
          <i className="sd-line sd-l3"/>
          <i className="sd-line sd-l4"/>
          <i className="sd-line sd-l5"/>
          <i className="sd-sig"/>
        </div>
        <div className="sd-back"/>
        <div className="sd-bar sd-bar-front">
          <i className="sd-bar-sheen"/>
          <i className="sd-bar-tip sd-tip-l"/>
          <i className="sd-bar-tip sd-tip-r"/>
        </div>
        <div className="sd-bar sd-bar-back">
          <i className="sd-bar-sheen"/>
          <i className="sd-bar-tip sd-tip-l"/>
          <i className="sd-bar-tip sd-tip-r"/>
        </div>
      </div>
    </div>
  </div>
}

const hints=[
  'Verifying archive structure, entry limits, unsafe paths, and UTF-8 text encoding.',
  'Running Ruff (E4, E7, E9, F, C901) on isolated Python copies.',
  'Running ESLint across JS, JSX, TS, TSX, MJS, and CJS files.',
  'Scanning text snapshots with Gitleaks (redacted output, never exposing values).',
  'Checking Python assert statements (B101) with Bandit.',
  'Evaluating redundant conditional branches with Semgrep.',
  'Merging findings, redacting sensitive previews, and building dependency graph.',
]
const tickers=[
  'Inspecting archive integrity & safety rules…',
  'Parsing Python AST & complexity with Ruff…',
  'Analyzing JS/TS & React files with ESLint…',
  'Running redacted secret scan with Gitleaks…',
  'Checking Python security rules with Bandit…',
  'Tracing redundant branches with Semgrep…',
  'Assembling redacted report & graph…',
]
const stages=['ZIP','Ruff','ESLint','Gitleaks','Bandit','Semgrep','Report'] as const
const labels=['Validate archive','Python code quality','JS & React quality','Secret detection','Python security','Logic checks','Prepare report'] as const

export function Progress({stage,result,fileName}:{stage:string,result?:Result,fileName?:string}){
  const [current,snapshot]=stage.split('|')
  const [selected,setSelected]=useState('')
  const [elapsed,setElapsed]=useState(0)
  const counts:Record<string,number[]>=result?.counts??(snapshot?JSON.parse(snapshot):{})

  useEffect(()=>{
    if(result)return
    const start=performance.now()
    const id=window.setInterval(()=>setElapsed((performance.now()-start)/1000),100)
    return ()=>window.clearInterval(id)
  },[result])

  const visible=stages.flatMap((id,i)=>{
    const c=counts[id]
    if(c&&c[1]===0)return []
    return [{id,i,label:labels[i],hint:hints[i],ticker:tickers[i],count:c}]
  })

  const rawActive=stages.indexOf(current as typeof stages[number])
  const steps=visible.map(item=>{
    const c=item.count
    const status=result||item.i<rawActive?(c&&c[0]<c[1]?'error':'done'):item.i===rawActive?'running':'pending'
    return {...item,status}
  })

  const doneCount=steps.filter(s=>s.status==='done'||s.status==='error').length
  const running=steps.find(s=>s.status==='running')
  const pct=result?100:steps.length?Math.min(99,Math.round(((doneCount+(running?0.45:0))/steps.length)*100)):0

  return <div className="ln-stage rise-in" role="status" aria-live="polite">
    <div className="ln-split">
      {/* LEFT: Box-free clean scanning process content */}
      <div className="ln-left">
        <div className="ln-head">
          <div>
            <span className="rv-kicker">{result?(result.partial?'Completed with gaps':'Analysis complete'):'Local analysis pipeline'}</span>
            <h1>{result?(result.partial?'Partial review ready':'Scan complete'):running?running.label:'Initializing…'}</h1>
          </div>
          <small>{elapsed.toFixed(1)}s</small>
        </div>

        {/* Modern Laser Sweep Telemetry Line */}
        <div className="ln-laser-wrap" data-done={Boolean(result)}>
          <span className="ln-laser" aria-hidden="true"/>
          <span className="ln-live-dot" data-done={Boolean(result)}/>
          <span key={running?.id||String(Boolean(result))} className="ln-ticker">
            {result?'All checks finished. Opening workspace…':running?.ticker||'Preparing local sandboxed copies…'}
          </span>
          <span className="ln-pct">{pct}%</span>
        </div>

        {/* Precision Gradient Progress Bar */}
        <div className="ln-rail">
          <div className="ln-track">
            <div className="ln-fill" data-done={Boolean(result&&!result.partial)} data-partial={Boolean(result?.partial)} style={{width:`${pct}%`}}/>
          </div>
        </div>

        {/* Open Hairline Telemetry Ledger */}
        <div className="ln-ledger">
          {steps.map(s=>{
            const isOpen=selected===s.id
            const countText=s.count?`${s.count[0]}/${s.count[1]}`:s.status==='done'?'Done':s.status==='running'?'Active':'—'
            return <button key={s.id} type="button" className="ln-row" data-state={s.status} aria-expanded={isOpen} onClick={()=>setSelected(isOpen?'':s.id)}>
              <div className="ln-row-main">
                <span className="ln-mark">
                  {s.status==='running'&&<span className="ln-mark-run"/>}
                  {s.status==='done'&&<Check size={14} strokeWidth={2.5} className="text-emerald-600 zip-pop-in"/>}
                  {s.status==='error'&&<AlertTriangle size={13} className="text-amber-600"/>}
                  {s.status==='pending'&&<span className="ln-mark-idle"/>}
                </span>
                <span className="ln-row-title">{s.label}</span>
                {s.status==='running'&&<Loader2 size={12} className="animate-spin text-black/45"/>}
                <span className="ln-row-tool">{s.id}</span>
                <span className="ln-row-count">{countText}</span>
              </div>
              {isOpen&&<div className="ln-row-hint">{s.hint}</div>}
            </button>
          })}
        </div>

        <footer className="ln-foot">
          <span className="truncate max-w-[360px]">Target: {cleanName(fileName||'project')}</span>
          <span>Local only · No AI calls · Click any row for scope</span>
        </footer>
      </div>

      {/* RIGHT: Large 3D flipping document + glowing orange scan bar */}
      <div className="ln-visual">
        <ScanningDoc3D done={Boolean(result)}/>
      </div>
    </div>
  </div>
}

export async function scan(file:File,progress:(stage:string)=>void,projectId:number):Promise<Result>{
  const response=await fetch('/api/review'+(projectId?'?project_id='+projectId:''),{method:'POST',headers:{Accept:'application/x-ndjson'},body:file})
  if(!response.ok)throw Error((await response.json()).detail||'Review failed')
  if(!response.body)throw Error('No review data.')
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer=''
  for(;;){
    const {done,value}=await reader.read()
    if(done)throw Error('Scan interrupted. Retry the ZIP.')
    const lines=(buffer+value).split('\n')
    buffer=lines.pop()!
    for(const line of lines){
      const event=JSON.parse(line)
      if(event.error)throw Error(event.error)
      if(event.result)return event.result
      if(event.step)progress(event.step+'|'+JSON.stringify(event.counts||{}))
    }
  }
}
