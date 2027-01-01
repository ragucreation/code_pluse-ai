import {
  AlertTriangle,ArrowUpRight,CheckCircle2,ChevronRight,ClipboardCheck,
  KeyRound,Package,PartyPopper,Search,ShieldCheck
} from 'lucide-react'
import {useEffect,useMemo,useState} from 'react'
import {privacy,type Policy} from './privacy'
import {useProject} from './Projects'
import {TactileToggle} from './TactileToggle'
import {CelebrationModal,type CelebrationData} from './CelebrationModal'
import {expireHistory} from './conversations'
import type {Result} from './ScanCard'
import {cleanName} from './lib/utils'
import './security.css'

type Event={time:string,event:string,status:string}
export function Controls({activity}:{activity:boolean}){
  const project=useProject()
  const [data,set]=useState<Policy>()
  const [rows,show]=useState<Event[]>()
  const [msg,note]=useState('')
  const [busy,wait]=useState(false)
  useEffect(()=>{
    let active=true
    if(activity)fetch('/api/activity').then(r=>{if(!r.ok)throw Error();return r.json()}).then(x=>active&&show(x)).catch(()=>note('Activity unavailable'))
    else privacy(project.id).then(x=>active&&set(x)).catch(()=>note('Settings unavailable'))
    return ()=>{active=false}
  },[project.id,activity])
  async function save(){
    if(!data)return
    if(data.days&&!confirm('Remove older SQLite summaries and saved browser scans for '+project.name+' after '+data.days+' days? Expired records will be deleted immediately.'))return
    wait(true)
    try{
      await privacy(project.id,data)
      if(data.days)await expireHistory(project.id,data.days)
      note(data.days?'Saved. Reload to remove expired items from this screen.':'Saved')
    }catch{note('Could not finish saving. Reload to check settings.')}finally{wait(false)}
  }
  return <div className="security sec-in">
    {activity?<><p>Last 500 events across projects. Export requested means a download was initiated. The browser controls the final save.</p>
    {!rows?.length?<p>{rows?'No activity yet.':msg||'Loading…'}</p>:
      <div className="sec-group">{rows.map((x,i)=><div className="sec-row" key={i}>
        <span><b>{x.event}</b></span>
        <span className="text-xs font-semibold text-slate-600 flex-none">{x.status}</span>
        <time className="text-xs text-slate-500 tabular-nums">{new Date(x.time).toLocaleString()}</time>
      </div>)}</div>}</>:data&&<>
      <h2>All projects</h2>
      <div className="sec-group">
        {(['local','preview'] as const).map(k=><div key={k} className="sec-row">
          <span><b>{k==='local'?'Local only':'Preview before sending'}</b><small>{k==='local'?'Block online advisory checks and cloud AI. Only use trusted loopback models that run offline.':'Review the outgoing chat, analysis or code request before sending.'}</small></span>
          <TactileToggle label={k==='local'?'Local only':'Preview before sending'} checked={data[k]} onChange={v=>{note('');set({...data,[k]:v})}}/>
        </div>)}
      </div>
      <h2>{project.name} · History</h2>
      <div className="sec-group">
        <label className="sec-row"><span><b>Keep scans and conversations</b><small>Applies on save and next access. Activity log is stored separately.</small></span>
          <select className="chip" value={data.days} onChange={e=>{note('');set({...data,days:Number(e.target.value)})}}>
            {[0,7,30,90,180,365].map(d=><option key={d} value={d}>{d?d+' days':'No age limit'}</option>)}
          </select>
        </label>
      </div>
      <button className="primary" disabled={busy} onClick={save}>Save privacy settings</button>
    </>}
    {!activity&&msg&&<p role="status">{msg}</p>}
  </div>
}

const checks=[
  ['Access control','Confirm permissions for each user role.'],
  ['Configuration','Check production defaults and debug settings.'],
  ['Software supply chain','Review package provenance, locked versions and OSV results.'],
  ['Cryptography','Check approved encryption and key storage policies.'],
  ['Injection prevention','Check parameterized queries and input handling.'],
  ['Secure design','Review trust boundaries and abuse cases.'],
  ['Authentication','Review sign-in, recovery and session expiry.'],
  ['Software and data integrity','Verify release signatures and trusted update sources.'],
  ['Logging and alerting','Check alert coverage and redaction of sensitive data.'],
  ['Exception handling','Confirm errors fail safely and release resources.']
] as const

const questions=[
  'Can people access only the reports and records they are allowed to see?',
  'Are production settings free of debug output and unsafe defaults?',
  'Do dependencies come from trusted sources and have a review process?',
  'Is sensitive information protected during storage and transfer?',
  'Is untrusted input kept separate from commands and database queries?',
  'What happens when a user takes an unexpected path through the app?',
  'Are login, recovery and session expiry handled consistently?',
  'Can the application verify the integrity of updates and imported data?',
  'Will the team notice important security events without logging secrets?',
  'Does a failed operation leave data and permissions in a safe state?'
] as const

type Update=(change:Pick<Result,'owasp'|'osv'|'assessments'>)=>void
type QueueKind='all'|'secret'|'code'|'osv'|'owasp'

export function Security({name,result:r,choose,focus,update}:{name:string,focus:string,update:Update,result:Result,choose:(p:string)=>void}){
  const deps=r.dependencies
  const reviewed=r.owasp??[]
  const rank=(tool:string,severity:string)=>tool==='Gitleaks'?0:severity==='Critical'?1:severity==='High'?2:3
  const alerts=useMemo(()=>r.findings.filter(f=>f.tool==='Gitleaks'||f.tool==='Bandit'||f.category==='Security')
    .sort((a,b)=>rank(a.tool,a.severity)-rank(b.tool,b.severity)),[r.findings])
  const matches=useMemo(()=>(r.osv??[]).filter(x=>x.ids.length&&r.inventory?.packages[x.index]),[r.osv,r.inventory])

  const [tab,change]=useState(focus)
  const [kindFilter,setKindFilter]=useState<QueueKind>('all')
  const [item,pick]=useState(0)
  const [check,setCheck]=useState(0)
  const [draft,write]=useState('')
  const [ready,setReady]=useState(false)
  const [celebrate,setCelebrate]=useState<CelebrationData|null>(null)
  useEffect(()=>{const id=requestAnimationFrame(()=>setReady(true));return ()=>cancelAnimationFrame(id)},[])
  useEffect(()=>change(focus),[focus])

  const assessment=(i:number)=>r.assessments?.[i]??{state:reviewed.includes(i)?'Reviewed':'Not reviewed',note:''}
  const current=assessment(check)
  useEffect(()=>write(current.note),[check,current.note])
  const osvDone=Boolean(r.osv&&r.osv.length>0)
  function celebrateOwasp(nextIds:number[],nextAssess:Record<number,{state:string,note:string}>){
    const revCount=nextIds.filter(i=>nextAssess[i]?.state==='Reviewed').length
    const naCount=nextIds.filter(i=>nextAssess[i]?.state==='Not applicable').length
    const issCount=nextIds.filter(i=>nextAssess[i]?.state==='Issue found').length
    if(osvDone){
      setCelebrate({
        tone:'grand',
        kicker:'All Security Checklists Complete',
        title:'Successfully checklist is all!',
        message:'Both OWASP Top 10 (2025) and OSV dependency advisories have been completely reviewed.',
        stats:[
          {label:'OWASP',value:'10 / 10'},
          {label:'OSV Checked',value:r.osv?.length??0},
          {label:'Issues',value:issCount},
        ],
        ctaLabel:'Celebrate & continue',
        secondaryLabel:'View Alerts',
        onSecondary:()=>change('all'),
      })
    }else{
      setCelebrate({
        tone:'success',
        kicker:'OWASP Top 10 · 2025',
        title:'Successfully checklist is all!',
        message:'Every single OWASP category (A01–A10) has been assessed and saved locally.',
        stats:[
          {label:'Reviewed',value:revCount},
          {label:'N/A',value:naCount},
          {label:'Issues',value:issCount},
        ],
        ctaLabel:'Awesome, continue',
        secondaryLabel:'Check OSV next',
        onSecondary:()=>change('osv'),
      })
    }
  }
  function celebrateOsv(osv:NonNullable<Result['osv']>){
    const hits=osv.filter(x=>x.ids.length).length
    if(reviewed.length===checks.length){
      setCelebrate({
        tone:'grand',
        kicker:'All Security Checklists Complete',
        title:'Successfully checklist is all!',
        message:`OWASP Top 10 (10/10) and all ${osv.length} selected OSV packages are now checked.`,
        stats:[
          {label:'Checked',value:osv.length},
          {label:'Advisories',value:hits},
          {label:'OWASP',value:'10 / 10'},
        ],
        ctaLabel:'Celebrate & continue',
      })
    }else{
      setCelebrate({
        tone:hits>0?'warn':'success',
        kicker:'OSV Dependency Check',
        title:hits>0?'OSV check complete':'Successfully checklist is all!',
        message:hits>0
          ?`${hits} of ${osv.length} checked package versions have published advisories ready for review.`
          :`All ${osv.length} checked package versions returned zero known OSV advisories.`,
        stats:[
          {label:'Checked',value:osv.length},
          {label:'Clean',value:osv.length-hits},
          {label:'Matches',value:hits},
        ],
        ctaLabel:'Awesome, continue',
        secondaryLabel:'Open OWASP',
        onSecondary:()=>change('owasp'),
      })
    }
  }
  function save(state:string,note:string){
    const ids=reviewed.filter(i=>i!==check)
    if(state!=='Not reviewed')ids.push(check)
    const nextAssess={...r.assessments,[check]:{state,note}}
    update({owasp:ids,assessments:nextAssess})
    if(reviewed.length<checks.length&&ids.length===checks.length){
      celebrateOwasp(ids,nextAssess)
    }
  }
  const issues=checks.flatMap((_,i)=>assessment(i).state==='Issue found'?[i]:[])
  const secretsCount=alerts.filter(f=>f.tool==='Gitleaks').length
  const codeSecCount=alerts.length-secretsCount

  const fullQueue=useMemo(()=>[
    ...alerts.map(f=>({
      kind:(f.tool==='Gitleaks'?'secret':'code') as QueueKind,
      title:f.tool==='Gitleaks'?'Possible exposed secret':f.message,
      location:f.file+(f.line?' : '+f.line:''),
      source:f.tool+' · '+f.rule+' · '+f.severity,
      icon:f.tool==='Gitleaks'?KeyRound:AlertTriangle,
      advice:f.tool==='Gitleaks'
        ?'Verify privately. If active, rotate the credential immediately and remove it from source control. The detected value is hidden.'
        :f.rule==='B101'
          ?'Check whether this assertion enforces a required runtime rule. Use explicit if/raise validation if it does.'
          :'Review the flagged code path, confirm intended security behavior, and add a regression test.',
      action:<button className="primary icon-trigger" onClick={()=>choose(f.file)}>Open file <ArrowUpRight size={15} className="ico-up-right"/></button>
    })),
    ...matches.map(x=>{
      const p=r.inventory!.packages[x.index]
      return {
        kind:'osv' as QueueKind,
        title:p.name+' '+p.version,
        location:p.file,
        source:'OSV · '+p.ecosystem+(x.partial?' · Partial results':''),
        icon:Package,
        advice:'Review the published advisories below, upgrade to a patched version where applicable, and run your test suite.',
        action:<div className="flex flex-wrap gap-2">{x.ids.map(id=><a className="chip underline text-xs" href={'https://osv.dev/vulnerability/'+encodeURIComponent(id)} key={id} target="_blank" rel="noreferrer">{id} ↗</a>)}</div>
      }
    }),
    ...issues.map(i=>({
      kind:'owasp' as QueueKind,
      title:checks[i][0],
      location:'Manual assessment',
      source:'OWASP 2025 · Issue found',
      icon:ClipboardCheck,
      advice:checks[i][1],
      action:<button className="primary icon-trigger" onClick={()=>{setCheck(i);change('owasp')}}>View assessment <ArrowUpRight size={15}/></button>
    }))
  ],[alerts,matches,issues,r.inventory,choose])

  const queue=kindFilter==='all'?fullQueue:fullQueue.filter(q=>q.kind===kindFilter)
  const active=queue[item]??queue[0]
  const gaps=Object.entries(r.errors??{})
  const unchecked=Math.max(0,(r.inventory?.packages.length??0)-(r.osv?.length??0))
  const postureState=r.partial?'partial':fullQueue.length?'warn':'ok'

  return <section className="sec-hub sec-in" data-warn={!!fullQueue.length||r.partial}>
    {/* Editorial Header (NO pills!) */}
    <header className="sec-header">
      <div className="sec-head-left">
        <span className="sec-eyebrow">Security</span>
        <h1 className="sec-title truncate">{cleanName(name)}</h1>
        <p className="sec-sub">Secrets, code security alerts, dependency advisories &amp; OWASP Top 10 (2025) posture.</p>
      </div>
      <div className="sec-posture" aria-label="Security posture">
        <div className="sec-post-item" data-state={postureState}>
          <span>Posture</span>
          <strong><i className="sec-live-dot"/>{r.partial?'Incomplete':fullQueue.length?`${fullQueue.length} open`:'Clear'}</strong>
        </div>
        <span className="sec-post-div" aria-hidden="true"/>
        <div className="sec-post-item">
          <span>OWASP 2025</span>
          <strong>{reviewed.length} / 10</strong>
        </div>
      </div>
    </header>

    {/* Apple Frosted Segmented Navigation */}
    <nav className="sec-nav" aria-label="Security views">
      {([
        ['all','Alerts',fullQueue.length],
        ['osv','Dependencies',matches.length],
        ['owasp','OWASP',`${reviewed.length}/10`],
      ] as const).map(([id,title,count])=>
        <button key={id} aria-pressed={tab===id} onClick={()=>change(id)}>
          {title}<span className="sec-nav-count">{count}</span>
        </button>
      )}
    </nav>

    {/* === TAB 1: ALERTS === */}
    {tab==='all'&&<div key="tab-all" className="grid gap-4 sec-in">
      {r.partial&&<p role="alert" className="text-sm">Incomplete scan. Resolve failed checks and scan again. {gaps.map(([k,v])=>k+' / '+v).join(' · ')}</p>}

      {/* Clickable Ambient Filter Strip */}
      <div className="sec-strip" role="group" aria-label="Filter security alerts">
        <button className="sec-strip-btn" data-tone={secretsCount?'secret':'ok'} aria-pressed={kindFilter==='secret'} onClick={()=>{setKindFilter(kindFilter==='secret'?'all':'secret');pick(0)}}>
          <span><KeyRound size={12}/>Secrets</span>
          <strong>{secretsCount}</strong>
          <small>{secretsCount?'Verify privately':'None detected'}</small>
        </button>
        <button className="sec-strip-btn" data-tone={codeSecCount?'danger':'ok'} aria-pressed={kindFilter==='code'} onClick={()=>{setKindFilter(kindFilter==='code'?'all':'code');pick(0)}}>
          <span><AlertTriangle size={12}/>Code security</span>
          <strong>{codeSecCount}</strong>
          <small>Bandit &amp; SAST rules</small>
        </button>
        <button className="sec-strip-btn" data-tone={matches.length?'info':'ok'} aria-pressed={kindFilter==='osv'} onClick={()=>{setKindFilter(kindFilter==='osv'?'all':'osv');pick(0)}}>
          <span><Package size={12}/>OSV matches</span>
          <strong>{matches.length}</strong>
          <small>{r.osv?`${r.osv.length} checked`:`${r.inventory?.packages.length??0} eligible`}</small>
        </button>
        <button className="sec-strip-btn" data-tone={issues.length?'danger':'ok'} aria-pressed={kindFilter==='owasp'} onClick={()=>{setKindFilter(kindFilter==='owasp'?'all':'owasp');pick(0)}}>
          <span><ClipboardCheck size={12}/>OWASP issues</span>
          <strong>{issues.length}</strong>
          <small>{reviewed.length}/10 assessed</small>
        </button>
      </div>

      {/* Master-Detail Split */}
      {active?<div className="sec-split">
        <div className="sec-queue">
          <div className="sec-queue-head">
            <h2>{kindFilter==='all'?'Review queue':`Filtered · ${kindFilter}`} ({queue.length})</h2>
            {kindFilter!=='all'&&<button className="text-xs underline text-slate-600" onClick={()=>{setKindFilter('all');pick(0)}}>Show all</button>}
          </div>
          {queue.map((x,i)=><button key={i} className="sec-qitem" data-kind={x.kind} aria-pressed={active===x} onClick={()=>pick(i)}>
            <span className="sec-qico"><x.icon size={15}/></span>
            <span className="min-w-0 flex-1">
              <b>{x.title}</b>
              <small title={x.location}>{x.location}</small>
            </span>
            <ChevronRight size={14} className="text-slate-400 shrink-0 mt-1"/>
          </button>)}
        </div>

        <article key={`${kindFilter}-${item}`} className="sec-inspector" data-kind={active.kind}>
          <span className="sec-ins-source">{active.source}</span>
          <h2>{active.title}</h2>
          <div className="sec-ins-loc">{active.location}</div>
          <div className="sec-ins-guide">
            <b>What to do</b>
            <p>{active.advice}</p>
          </div>
          <div>{active.action}</div>
        </article>
      </div>:<div className="sec-empty">
        <CheckCircle2 size={32} className="text-emerald-600"/>
        <b className="text-base">{kindFilter==='all'?'No security alerts reported':'No alerts in this filter'}</b>
        <p className="text-sm text-slate-500 max-w-md">{kindFilter==='all'?'Review scanner coverage, OSV dependencies, and the OWASP checklist below before drawing conclusions.':'Try switching back to show all alerts.'}</p>
        {kindFilter!=='all'&&<button className="chip text-xs mt-1" onClick={()=>setKindFilter('all')}>Show all alerts</button>}
      </div>}

      {/* Next Steps & Animated Scanner Coverage */}
      <div className="sec-card">
        <h3 className="sec-card-title">Coverage &amp; next steps</h3>
        <button className="sec-row" onClick={()=>change('osv')}>
          <Package size={17} className="text-blue-600 shrink-0"/>
          <span>
            <b>Dependency advisories (OSV)</b>
            <small>{!r.inventory?'Rescan to identify exact versions':r.inventory.blocked?'Secret scan incomplete':!r.inventory.packages.length?'No eligible versions found':unchecked+' versions unchecked'}{r.inventory?.skipped?' · '+r.inventory.skipped+' skipped':''}{r.osv?.some(x=>x.partial)?' · Partial results':''}</small>
          </span>
          <span className="text-xs font-semibold text-slate-600 flex-none">Review packages →</span>
        </button>
        <button className="sec-row" onClick={()=>change('owasp')}>
          <ClipboardCheck size={17} className="text-emerald-600 shrink-0"/>
          <span>
            <b>Manual assessment (OWASP Top 10)</b>
            <small>{10-reviewed.length} categories remaining to review</small>
          </span>
          <span className="text-xs font-semibold text-slate-600 flex-none">Open checklist →</span>
        </button>
        <details className="pt-2">
          <summary className="cursor-pointer text-xs font-semibold text-slate-600 hover:text-slate-900 py-2">Scanner coverage &amp; limits</summary>
          <div className="pt-1">
            {['Gitleaks','Bandit','Semgrep'].map(tool=>{
              const c=r.counts[tool]
              const pct=c&&c[1]?Math.round(100*c[0]/c[1]):0
              return <div className="sec-row" key={tool}>
                <span><b>{tool}</b><small>{r.tools?.[tool]?.rules||''}</small></span>
                <span className="sec-cov-bar"><i style={{width:ready?`${pct}%`:'0%'}}/></span>
                <span className="text-xs font-semibold tabular-nums text-slate-600 flex-none">{!c?'Unavailable':!c[1]?'0 eligible':`${c[0]}/${c[1]} files`}</span>
              </div>
            })}
          </div>
        </details>
      </div>
    </div>}

    {/* === TAB 2: OWASP TOP 10 (2025) === */}
    {tab==='owasp'&&<div key="tab-owasp" className="grid gap-4 sec-in">
      {reviewed.length===checks.length&&<div className="cel-inline-banner" role="status">
        <div className="cel-inline-left">
          <CheckCircle2 size={20} className="text-emerald-600 shrink-0"/>
          <div>
            <b>Successfully checklist is all!</b>
            <small>All 10 OWASP Top 10 (2025) categories have been reviewed.</small>
          </div>
        </div>
        <button type="button" className="cel-replay" onClick={()=>celebrateOwasp(reviewed,r.assessments??{})}><PartyPopper size={14}/>Celebrate</button>
      </div>}
      <div className="owasp-meter-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <b className="text-sm">OWASP Top 10 · 2025 Assessment Progress</b>
          <span className="text-xs font-semibold text-slate-600 tabular-nums">{reviewed.length} / 10 reviewed · {issues.length} {issues.length===1?'issue':'issues'} found</span>
        </div>
        <div className="owasp-meter" role="group" aria-label="OWASP progress meter">
          {checks.map(([title],i)=>{
            const st=assessment(i).state
            return <button key={title} type="button" className="owasp-seg" data-state={st} title={`A${String(i+1).padStart(2,'0')} ${title}: ${st}`} onClick={()=>setCheck(i)}/>
          })}
        </div>
      </div>

      <div className="sec-split">
        <div className="sec-queue">
          <div className="sec-queue-head"><h2>Categories</h2></div>
          {checks.map(([title],i)=>{
            const st=assessment(i).state
            return <button key={title} className="sec-qitem" data-kind={st==='Issue found'?'owasp':'all'} aria-pressed={check===i} onClick={()=>setCheck(i)}>
              <span className="font-mono text-xs font-bold text-slate-500 mt-0.5 w-7 shrink-0">A{String(i+1).padStart(2,'0')}</span>
              <span className="min-w-0 flex-1">
                <b>{title}</b>
                <small>{st}</small>
              </span>
              <i className="owasp-dot mt-1.5" data-state={st}/>
            </button>
          })}
        </div>

        <article key={`owasp-${check}`} className="sec-inspector" data-kind={current.state==='Issue found'?'owasp':'all'}>
          <span className="sec-ins-source">A{String(check+1).padStart(2,'0')} · {checks[check][0]}</span>
          <h2>{questions[check]}</h2>
          <p className="text-sm text-slate-600 m-0">{checks[check][1]}</p>
          {check===2&&<button className="chip w-fit text-xs" onClick={()=>change('osv')}>OSV · {r.osv?.length??0} checked · {matches.length} with advisories →</button>}
          <div className="assessment" role="group" aria-label="Assessment">
            {['Not reviewed','Issue found','Reviewed','Not applicable'].map(x=><button key={x} aria-pressed={current.state===x} onClick={()=>save(x,draft)}>{x}</button>)}
          </div>
          <label className="text-xs font-semibold text-slate-600 uppercase tracking-wider mt-1">
            Review notes
            <textarea className="sec-notes" value={draft} maxLength={1500} rows={4} placeholder="Describe what you checked. Avoid pasting secrets." onChange={e=>write(e.target.value)} onBlur={()=>{if(draft!==current.note)save(current.state,draft)}}/>
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>Saved locally in this browser on blur.</span>
            <a className="font-semibold underline text-slate-700 hover:text-slate-950" href="https://owasp.org/Top10/2025/" target="_blank" rel="noreferrer">Official OWASP 2025 guide ↗</a>
          </div>
        </article>
      </div>
    </div>}

    {/* === TAB 3: DEPENDENCIES (OSV) === */}
    <div hidden={tab!=='osv'} className="grid gap-4 sec-in">
      {osvDone&&<div className="cel-inline-banner" role="status">
        <div className="cel-inline-left">
          <CheckCircle2 size={20} className="text-emerald-600 shrink-0"/>
          <div>
            <b>OSV dependency check complete!</b>
            <small>{r.osv!.length} package versions checked · {matches.length} with advisories.</small>
          </div>
        </div>
        <button type="button" className="cel-replay" onClick={()=>celebrateOsv(r.osv!)}><PartyPopper size={14}/>Celebrate</button>
      </div>}
      <div className="sec-card">
        <h3 className="sec-card-title" id="review-osv">Published advisories · OSV</h3>
        <Advisories result={r} update={update} onChecked={celebrateOsv}/>
      </div>
      <div className="sec-card">
        <h3 className="sec-card-title">Local manifest notices (requirements.txt &amp; package.json)</h3>
        {!deps?<p className="text-sm text-slate-500">Rescan to check dependency manifests.</p>:
          !deps.length?<p className="text-sm text-slate-500">No supported text manifests detected.</p>:
          deps.map(d=><details key={d.file} open={!!d.total} className="border-b border-slate-200/70 last:border-0 py-2">
            <summary className="cursor-pointer text-sm font-semibold">{d.file} <span className="text-xs font-normal text-slate-500 ml-2">{d.status} · {d.count} declarations · {d.total} notices</span></summary>
            {d.issues.map((x,i)=><p key={i} className="text-xs text-slate-600 pl-4 py-1">{x.line?'Line '+x.line:'Location unavailable'} · {x.message}</p>)}
            {d.total>d.issues.length&&<p className="text-xs text-slate-500 pl-4">First 100 shown</p>}
          </details>)}
      </div>
    </div>

    {/* Excluded Files Disclosure */}
    <details className="sec-card">
      <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wider text-slate-600">Outside lint coverage · {r.skipped} skipped files</summary>
      <div className="mt-2 max-h-60 overflow-auto">
        {r.excluded?.map(x=><div key={x.file} className="sec-row"><span className="font-mono text-xs">{x.file}</span><small className="flex-none">{x.reason}</small></div>)}
      </div>
    </details>
    <CelebrationModal data={celebrate} onClose={()=>setCelebrate(null)}/>
  </section>
}

function Advisories({result,update,onChecked}:{result:Result,update:Update,onChecked?:(osv:NonNullable<Result['osv']>)=>void}){
  const inv=result.inventory
  const [local,setLocal]=useState<boolean>()
  const [busy,wait]=useState(false)
  const [selected,pick]=useState<number[]>(result.osv?.map(x=>x.index)??[])
  const [query,setQuery]=useState('')
  const [error,fail]=useState('')
  const [report,show]=useState<Result['osv']>(result.osv)
  useEffect(()=>{privacy().then(x=>setLocal(x.local)).catch(()=>fail('Privacy settings unavailable.'))},[])
  if(!inv)return <p className="text-sm text-slate-500">Rescan this ZIP to enable OSV advisory checks.</p>
  if(inv.blocked)return <p className="text-sm text-amber-800">Advisory checks blocked because secret scanning was incomplete.</p>
  const packages=inv.packages
  const q=query.trim().toLowerCase()
  const shown=packages.map((pkg,i)=>({pkg,i})).filter(({pkg})=>!q||(pkg.name+' '+pkg.ecosystem+' '+pkg.file).toLowerCase().includes(q))
  function select(ids:number[]){pick(ids);show(undefined);fail('')}
  async function check(){
    wait(true);fail('');show(undefined)
    try{
      const res=await fetch('/api/advisories',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({approved:true,packages:selected.map(i=>{
        const {name,ecosystem,version}=packages[i]
        return {name,ecosystem,version}
      })})})
      const data=await res.json()
      if(!res.ok)throw Error(typeof data.detail==='string'?data.detail:'Check failed.')
      const osv=selected.map((index,i)=>({...data[i],index}))
      show(osv);update({osv});onChecked?.(osv)
    }catch(e){fail(e instanceof Error?e.message:'Check unavailable.')}finally{wait(false)}
  }
  return <div className="grid gap-3">
    <p className="text-sm text-slate-600 m-0">{packages.length} exact versions available · {inv.skipped} skipped/unsupported. Only selected package names, ecosystems &amp; versions are sent to <code>api.osv.dev</code>.</p>
    {local&&<p role="alert" className="text-sm">Local only is enabled. Online OSV checks are blocked.</p>}
    {!!packages.length&&<fieldset disabled={busy||local!==false} className="grid gap-2">
      <div className="osv-toolbar">
        <label className="osv-search">
          <Search size={14} className="text-slate-400 shrink-0"/>
          <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search packages or manifests…"/>
        </label>
        <button type="button" className="chip text-xs" onClick={()=>select(selected.length===packages.length?[]:packages.map((_,i)=>i))}>
          {selected.length===packages.length?'Clear selection':'Select all'}
        </button>
        <button type="button" className="primary text-xs" disabled={!selected.length||busy} onClick={check}>
          {busy?'Checking…':`Check with OSV (${selected.length})`}
        </button>
      </div>
      <div className="osv-list">
        {shown.map(({pkg:x,i})=><label className="sec-row cursor-pointer" key={i}>
          <input type="checkbox" className="accent-slate-900 size-4 shrink-0" checked={selected.includes(i)} onChange={e=>select(e.target.checked?[...selected,i]:selected.filter(n=>n!==i))}/>
          <span className="osv-eco">{x.ecosystem}</span>
          <span><b>{x.name} <code className="font-mono text-xs text-slate-600">{x.version}</code></b><small>{x.file}</small></span>
        </label>)}
      </div>
    </fieldset>}
    {error&&<p role="alert">{error}</p>}
    {report&&<div role="status" className="pt-2 border-t border-slate-200">
      <div className="flex items-center gap-2 text-sm font-semibold">
        {report.some(x=>x.ids.length)?<ShieldCheck size={17} className="text-red-600"/>:<CheckCircle2 size={17} className="text-emerald-600"/>}
        {report.filter(x=>x.ids.length).length} of {report.length} checked versions have advisories
      </div>
      <p className="text-xs text-slate-500 mt-1">No match does not guarantee safety. Only selected versions were checked.</p>
      {report.map(x=><div key={x.index} className="osv-vuln-card" data-hit={x.ids.length>0}>
        <b className="text-sm">{packages[x.index].name} {packages[x.index].version}</b>
        <span className="text-xs text-slate-500 ml-2">{packages[x.index].file} · {x.ids.length} matches{x.partial?' · Partial results':''}</span>
        {x.ids.length>0&&<div className="flex flex-wrap gap-2 mt-2">
          {x.ids.map(id=><a className="chip underline text-xs" href={'https://osv.dev/vulnerability/'+encodeURIComponent(id)} key={id} target="_blank" rel="noreferrer">{id} ↗</a>)}
        </div>}
      </div>)}
    </div>}
  </div>
}
