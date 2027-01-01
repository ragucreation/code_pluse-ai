import {Controls} from './Security'
import {QualityGateSettings,LearningsSettings,CICDSettings} from './SettingsPages'
import {
  ArrowLeft,ArrowUpRight,BrainCircuit,Check,Cpu,Database,GitPullRequest,
  History,Keyboard,MessageSquareText,PanelLeft,RotateCcw,Search,ShieldAlert,
  ShieldCheck,SlidersHorizontal,Sparkles,Type,X
} from 'lucide-react'
import {useEffect,useState,useSyncExternalStore} from 'react'
import {AISettings,useAI} from './AISettings'
import {TactileToggle} from './TactileToggle'
import './settings.css'

const defaults={compact:true,size:16,enter:true,motion:true}
type Preferences=typeof defaults
const key='codepulse.preferences'
function read():Preferences{
  try{return {...defaults,...JSON.parse(localStorage.getItem(key)||'{}')}}catch{return defaults}
}
let state={...read(),compact:true}
const listeners=new Set<()=>void>()
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
export function updatePrefs(change:Partial<Preferences>){
  state={...state,...change}
  try{localStorage.setItem(key,JSON.stringify(state))}catch{}
  listeners.forEach(fn=>fn())
}
export function usePrefs(){
  const prefs=useSyncExternalStore(subscribe,()=>state)
  useEffect(()=>{
    document.documentElement.style.fontSize=prefs.size+'px'
    document.documentElement.classList.toggle('still',!prefs.motion)
  },[prefs])
  return prefs
}

type PageDef={id:string,group:'General'|'Security & Policy'|'Intelligence'|'Storage & Dev',title:string,description:string,Icon:typeof ShieldCheck}
const pages:PageDef[]=[
  {id:'appearance',group:'General',title:'Appearance',description:'Text size, compact sidebar and animations',Icon:SlidersHorizontal},
  {id:'chat',group:'General',title:'Chat',description:'Keyboard sending & floating AI window',Icon:MessageSquareText},
  {id:'privacy',group:'Security & Policy',title:'Privacy',description:'Local only, AI preview & history controls',Icon:ShieldCheck},
  {id:'gates',group:'Security & Policy',title:'Quality Gates',description:'Pass/fail thresholds for UI & CI runs',Icon:ShieldAlert},
  {id:'activity',group:'Security & Policy',title:'Activity',description:'Scans, AI requests and report exports',Icon:History},
  {id:'ai',group:'Intelligence',title:'AI Provider',description:'Provider, model ID and encrypted API key',Icon:Cpu},
  {id:'learnings',group:'Intelligence',title:'AI Learnings',description:'Team rules, ignores and fix preferences',Icon:BrainCircuit},
  {id:'database',group:'Storage & Dev',title:'Database',description:'SQLite usage, scans & retention limit',Icon:Database},
  {id:'cicd',group:'Storage & Dev',title:'CI/CD Hook',description:'Headless CLI & GitHub Actions workflow',Icon:GitPullRequest},
]
const GROUPS=['General','Security & Policy','Intelligence','Storage & Dev'] as const
const SIZES=[{value:15,label:'Small'},{value:16,label:'Default'},{value:18,label:'Large'}] as const

type LiveStats={scans:number|null,projects:number|null,sizeKiB:string|null,toolsOnline:number|null,toolsTotal:number,learnings:number|null,minScore:number|null}

export function Settings({section}:{section:string}){
  const prefs=usePrefs()
  const ai=useAI()
  const [query,setQuery]=useState('')
  const [resetMsg,setResetMsg]=useState('')
  const [stats,setStats]=useState<LiveStats>({scans:null,projects:null,sizeKiB:null,toolsOnline:null,toolsTotal:5,learnings:null,minScore:null})

  useEffect(()=>{
    fetch('/api/settings').then(r=>r.ok?r.json():null).then(d=>{
      if(d?.database)setStats(s=>({...s,scans:d.database.scans,projects:d.database.projects,sizeKiB:(d.database.size/1024).toFixed(1)}))
    }).catch(()=>{})
    fetch('/api/tools').then(r=>r.ok?r.json():null).then(t=>{
      if(t){const vals=Object.values(t);setStats(s=>({...s,toolsOnline:vals.filter(Boolean).length,toolsTotal:vals.length||5}))}
    }).catch(()=>{})
    fetch('/api/learnings').then(r=>r.ok?r.json():null).then(l=>{
      if(Array.isArray(l))setStats(s=>({...s,learnings:l.length}))
    }).catch(()=>{})
    fetch('/api/quality-gate').then(r=>r.ok?r.json():null).then(g=>{
      if(g&&typeof g.minScore==='number')setStats(s=>({...s,minScore:g.minScore}))
    }).catch(()=>{})
  },[section])

  const activePage=pages.find(p=>p.id===section)
  const q=query.trim().toLowerCase()
  const filtered=q?pages.filter(p=>(p.title+' '+p.description+' '+p.group).toLowerCase().includes(q)):pages

  function metaFor(id:string){
    if(id==='appearance')return `${prefs.size}px text · Motion ${prefs.motion?'on':'off'}`
    if(id==='chat')return prefs.enter?'Enter sends message':'Button sends message'
    if(id==='ai')return ai.configured?`${ai.provider} · ${ai.model||'Ready'}`:'Not configured'
    if(id==='database')return stats.scans!==null?`${stats.scans} scans · ${stats.sizeKiB} KiB`:'SQLite storage'
    if(id==='learnings')return stats.learnings!==null?`${stats.learnings} saved ${stats.learnings===1?'rule':'rules'}`:'Team guidance'
    if(id==='gates')return stats.minScore!==null?`Min clean score ${stats.minScore}%`:'Pass/fail policy'
    if(id==='privacy')return 'Local-first protection'
    if(id==='activity')return 'Audit log'
    return 'GitHub Actions & CLI'
  }

  function dotFor(id:string):'ok'|'warn'|undefined{
    if(id==='ai')return ai.configured?'ok':'warn'
    if(id==='privacy')return 'ok'
    return undefined
  }

  function resetAIWindow(){
    try{localStorage.removeItem('codepulse.aiSize');localStorage.removeItem('codepulse.aiWidth')}catch{}
    document.documentElement.style.removeProperty('--ai-w')
    document.documentElement.style.removeProperty('--ai-h')
    setResetMsg('AI window size reset to default.')
    setTimeout(()=>setResetMsg(''),2200)
  }

  const sizeIdx=Math.max(0,SIZES.findIndex(s=>s.value===prefs.size))

  return <div className="overflow-auto flex-1">
    <div className="st-wrap">
      <header className="st-header">
        <div>
          <span className="st-eyebrow">CodePulse Preferences</span>
          <h1>Settings</h1>
          <p>Manage privacy, quality gates, AI providers, storage, and interface preferences.</p>
        </div>
        {activePage&&<a href="#settings" className="st-back"><ArrowLeft size={14}/>All settings</a>}
      </header>

      {/* Live Informational Status Strip */}
      <div className="st-summary" aria-label="System overview">
        <div className="st-kpi">
          <span><i className="st-dot" data-tone={ai.configured?'ok':'warn'} aria-hidden="true"/>AI Provider</span>
          <strong>{ai.configured?ai.provider:'Not set'}</strong>
          <small>{ai.configured?(ai.model||'Connected'):'Add API key in AI Provider'}</small>
        </div>
        <div className="st-kpi">
          <span><i className="st-dot" data-tone={stats.toolsOnline===stats.toolsTotal?'ok':'warn'} aria-hidden="true"/>Scanners</span>
          <strong>{stats.toolsOnline!==null?`${stats.toolsOnline}/${stats.toolsTotal}`:'—'}</strong>
          <small>{stats.toolsOnline===stats.toolsTotal?'All local tools ready':'Local static checks'}</small>
        </div>
        <div className="st-kpi">
          <span>Database</span>
          <strong>{stats.scans!==null?stats.scans:'—'}</strong>
          <small>{stats.sizeKiB!==null?`${stats.projects??0} projects · ${stats.sizeKiB} KiB`:'SQLite summary store'}</small>
        </div>
        <div className="st-kpi">
          <span>AI Learnings</span>
          <strong>{stats.learnings!==null?stats.learnings:'—'}</strong>
          <small>{stats.minScore!==null?`Quality gate ≥ ${stats.minScore}%`:'Saved team guidance'}</small>
        </div>
      </div>

      {/* Two-Column Apple System Settings Layout */}
      <div className="st-layout">
        <div className="st-rail" role="complementary" aria-label="Settings navigation">
          <label className="st-search">
            <Search size={14}/>
            <input placeholder="Search settings…" value={query} onChange={e=>setQuery(e.target.value)}/>
            {query&&<button type="button" aria-label="Clear search" onClick={()=>setQuery('')}><X size={13}/></button>}
          </label>
          <nav className="st-nav" aria-label="Settings categories">
            {GROUPS.map(g=>{
              const items=filtered.filter(p=>p.group===g)
              if(!items.length)return null
              return <div key={g} className="st-group">
                <p className="st-group-title">{g}</p>
                {items.map(({id,title,Icon})=>{
                  const tone=dotFor(id)
                  return <a key={id} href={'#settings/'+id} className="st-link" aria-current={section===id?'page':undefined}>
                    <span className="st-link-ico"><Icon size={14}/></span>
                    <span className="st-link-label">{title}</span>
                    {tone&&<i className="st-link-dot" data-tone={tone} aria-hidden="true"/>}
                  </a>
                })}
              </div>
            })}
            {!filtered.length&&<p className="text-xs text-stone-500 px-2 py-2">No matching settings.</p>}
          </nav>
        </div>

        <div className="st-stage" key={section||'home'}>
          {!activePage?<>
            <div className="st-grid">
              {filtered.map(({id,title,description,Icon},idx)=>{
                const tone=dotFor(id)
                return <a key={id} href={'#settings/'+id} className="st-card" style={{animationDelay:idx*28+'ms'}}>
                  <div className="st-card-top">
                    <span className="st-card-ico"><Icon size={16}/></span>
                    <ArrowUpRight size={15} className="st-card-arr"/>
                  </div>
                  <div>
                    <b>{title}</b>
                    <p>{description}</p>
                  </div>
                  <div className="st-card-meta">
                    {tone&&<i className="st-dot" data-tone={tone} aria-hidden="true"/>}
                    <span>{metaFor(id)}</span>
                  </div>
                </a>
              })}
            </div>
          </>:<>
            <div className="st-pane-head">
              <div className="st-pane-title">
                <span className="st-pane-ico">{(()=>{const Icon=activePage.Icon;return <Icon size={18}/>})()}</span>
                <div>
                  <h2>{activePage.title}</h2>
                  <p>{activePage.description}</p>
                </div>
              </div>
            </div>

            {section==='privacy'||section==='activity'?<Controls activity={section==='activity'}/>
            :section==='gates'?<QualityGateSettings/>
            :section==='learnings'?<LearningsSettings/>
            :section==='cicd'?<CICDSettings/>
            :section==='ai'||section==='database'?<AISettings section={section}/>
            :section==='appearance'?<>
              <div className="st-surface">
                <div className="st-row">
                  <div className="st-row-left">
                    <span className="st-row-ico"><Type size={16}/></span>
                    <div className="st-row-label">
                      <b>Text size</b>
                      <small>Adjust reading scale across the entire workspace.</small>
                    </div>
                  </div>
                  <div className="st-seg" data-idx={sizeIdx} role="group" aria-label="Text size">
                    <i className="st-seg-thumb" aria-hidden="true"/>
                    {SIZES.map(opt=><button key={opt.value} type="button" aria-pressed={prefs.size===opt.value} onClick={()=>updatePrefs({size:opt.value})}>{opt.label}</button>)}
                  </div>
                </div>
                <div className="st-row">
                  <div className="st-row-left">
                    <span className="st-row-ico"><PanelLeft size={16}/></span>
                    <div className="st-row-label">
                      <b>Compact sidebar</b>
                      <small>Collapse the main navigation bar to sleek icon mode on desktop.</small>
                    </div>
                  </div>
                  <TactileToggle label="Compact sidebar" checked={prefs.compact} onChange={v=>updatePrefs({compact:v})}/>
                </div>
                <div className="st-row">
                  <div className="st-row-left">
                    <span className="st-row-ico"><Sparkles size={16}/></span>
                    <div className="st-row-label">
                      <b>Motion &amp; animations</b>
                      <small>Keep smooth transitions on. Progress always updates even when off.</small>
                    </div>
                  </div>
                  <TactileToggle label="Motion & animations" checked={prefs.motion} onChange={v=>updatePrefs({motion:v})}/>
                </div>
              </div>

              <div className="st-preview">
                <span>Live typography preview · {prefs.size}px</span>
                <p>The quick brown fox reviews Python, TypeScript, and security findings cleanly at your chosen scale.</p>
              </div>

              <div className="st-actions">
                <button type="button" className="chip icon-trigger text-xs" onClick={()=>updatePrefs({size:16,motion:true,compact:true})}>
                  <RotateCcw size={14} className="ico-spin-back"/>Restore appearance defaults
                </button>
              </div>
            </>:<>
              <div className="st-surface">
                <div className="st-row">
                  <div className="st-row-left">
                    <span className="st-row-ico"><Keyboard size={16}/></span>
                    <div className="st-row-label">
                      <b>Enter to send</b>
                      <small>{prefs.enter?<>Press <span className="st-kbd">Enter</span> to send, <span className="st-kbd">Shift</span> + <span className="st-kbd">Enter</span> for newline.</>:<>Press <span className="st-kbd">Enter</span> for newline, use Send button to submit.</>}</small>
                    </div>
                  </div>
                  <TactileToggle label="Enter to send" checked={prefs.enter} onChange={v=>updatePrefs({enter:v})}/>
                </div>
                <div className="st-row">
                  <div className="st-row-left">
                    <span className="st-row-ico"><MessageSquareText size={16}/></span>
                    <div className="st-row-label">
                      <b>Floating AI window size</b>
                      <small>Reset the saved width and height of the bottom-right AI chat box.</small>
                    </div>
                  </div>
                  <button type="button" className="chip text-xs" onClick={resetAIWindow}>Reset size</button>
                </div>
              </div>

              <div className="st-actions">
                <button type="button" className="chip icon-trigger text-xs" onClick={()=>updatePrefs({enter:true})}>
                  <RotateCcw size={14} className="ico-spin-back"/>Restore chat defaults
                </button>
                {resetMsg&&<span className="st-toast" role="status"><Check size={14}/>{resetMsg}</span>}
              </div>
            </>}
          </>}
        </div>
      </div>
    </div>
  </div>
}
