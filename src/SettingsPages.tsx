import {useEffect,useState} from 'react'
import {Check,Copy,Plus,Save,ShieldCheck,Trash2,Terminal,BrainCircuit} from 'lucide-react'
import {TactileToggle} from './TactileToggle'

export type GatePolicy={
  blockOnSecrets:boolean
  maxCritical:number
  maxHigh:number
  maxErrors:number
  minScore:number
}
export type LearningItem={id:number,kind:'rule'|'ignore'|'preference',rule:string,note:string,created:string}

export function QualityGateSettings(){
  const [policy,setPolicy]=useState<GatePolicy>()
  const [msg,note]=useState('')
  const [busy,wait]=useState(false)
  useEffect(()=>{
    fetch('/api/quality-gate').then(r=>r.json()).then(setPolicy).catch(()=>note('Could not load quality gate policy.'))
  },[])
  async function save(){
    if(!policy)return
    wait(true);note('')
    try{
      const r=await fetch('/api/quality-gate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(policy)})
      if(!r.ok)throw Error()
      setPolicy(await r.json());window.dispatchEvent(new Event('gate-saved'));note('Saved for this app and CLI runs using the same database.')
    }catch{note('Could not save policy.')}finally{wait(false)}
  }
  if(!policy)return <p>{msg||'Loading policy…'}</p>
  return <fieldset className="config-panel" disabled={busy}>
    <p>Define pass/fail thresholds enforced across scan results and the <code>codepulse_ci.py</code> CLI hook.</p>
    <div className="preferences bg-white border border-[var(--line)] rounded-2xl px-5">
      <div className="flex items-center justify-between gap-4 py-3"><div className="flex items-center gap-3 min-w-0"><span className="icon-badge"><ShieldCheck size={18}/></span><span className="row-label">Block on possible secrets<small>Fail the quality gate if Gitleaks flags any file.</small></span></div>
        <TactileToggle label="Block on possible secrets" checked={policy.blockOnSecrets} onChange={v=>setPolicy({...policy,blockOnSecrets:v})}/></div>
    </div>
    <div className="grid sm:grid-cols-2 gap-3">
      <label>Max Critical findings<input type="number" min={0} max={500} value={policy.maxCritical} onChange={e=>setPolicy({...policy,maxCritical:Math.max(0,Number(e.target.value))})}/></label>
      <label>Max High findings<input type="number" min={0} max={500} value={policy.maxHigh} onChange={e=>setPolicy({...policy,maxHigh:Math.max(0,Number(e.target.value))})}/></label>
      <label>Max Error findings<input type="number" min={0} max={500} value={policy.maxErrors} onChange={e=>setPolicy({...policy,maxErrors:Math.max(0,Number(e.target.value))})}/></label>
      <label>Minimum clean score (%)<input type="number" min={0} max={100} value={policy.minScore} onChange={e=>setPolicy({...policy,minScore:Math.min(100,Math.max(0,Number(e.target.value)))})}/></label>
    </div>
    <button className="primary icon-trigger" onClick={save}><Save size={15}/>Save quality gate</button>
    <p role="status">{msg}</p>
  </fieldset>
}

export function LearningsSettings(){
  const [items,setItems]=useState<LearningItem[]>([])
  const [kind,setKind]=useState<'rule'|'ignore'|'preference'>('rule')
  const [rule,setRule]=useState('')
  const [note,setNote]=useState('')
  const [msg,setMsg]=useState('')
  const [busy,wait]=useState(false)
  function load(){
    fetch('/api/learnings').then(r=>r.json()).then(setItems).catch(()=>setMsg('Could not load learnings.'))
  }
  useEffect(load,[])
  async function add(){
    if(note.trim().length<2)return
    wait(true);setMsg('')
    try{
      const r=await fetch('/api/learnings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,rule:rule.trim(),note:note.trim()})})
      if(!r.ok)throw Error()
      const created:LearningItem=await r.json()
      setItems([created,...items]);setRule('');setNote('');setMsg('Saved learning. AI Chat and Auto-Fix will apply it automatically.')
    }catch{setMsg('Could not save learning.')}finally{wait(false)}
  }
  async function remove(id:number){
    wait(true)
    try{
      const r=await fetch('/api/learnings/'+id,{method:'DELETE'})
      if(r.ok)setItems(items.filter(x=>x.id!==id))
    }finally{wait(false)}
  }
  return <div className="config-panel">
    <p>Teach CodePulse your team rules, false positives, or coding preferences. Saved learnings are included as soft guidance in AI Chat, Summaries, and Auto-Fix (never overriding secret/security checks).</p>
    <div className="grid sm:grid-cols-3 gap-3">
      <label>Type<select value={kind} onChange={e=>setKind(e.target.value as 'rule'|'ignore'|'preference')}>
        <option value="rule">Team rule</option>
        <option value="ignore">False positive / ignore</option>
        <option value="preference">Fix preference</option>
      </select></label>
      <label className="sm:col-span-2">Rule ID (optional)<input placeholder="e.g. B101 or no-debugger" value={rule} onChange={e=>setRule(e.target.value)}/></label>
    </div>
    <label>Learning note<input placeholder="e.g. Allow assert statements inside tests/ folder only" value={note} onChange={e=>setNote(e.target.value)}/></label>
    <button className="primary icon-trigger" disabled={busy||note.trim().length<2} onClick={add}><Plus size={15}/>Add learning</button>
    <p role="status">{msg}</p>
    <div className="divide-y divide-[var(--line)] border-t border-[var(--line)] mt-2">
      {!items.length&&<p className="py-4 text-sm text-stone-500 flex items-center gap-2"><BrainCircuit size={16}/>No AI learnings saved yet.</p>}
      {items.map(item=><div key={item.id} className="flex items-start gap-3 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="meta-pill text-[11px] font-semibold uppercase">{item.kind}</span>
            {item.rule&&<code className="text-xs font-semibold text-stone-700">{item.rule}</code>}
          </div>
          <p className="text-sm text-stone-700 mt-1">{item.note}</p>
        </div>
        <button className="chip text-xs shrink-0" aria-label="Delete learning" disabled={busy} onClick={()=>remove(item.id)}><Trash2 size={13}/></button>
      </div>)}
    </div>
  </div>
}

const GH_WORKFLOW=`name: CodePulse Review
on:
  pull_request:
  push:
    branches: [main]

jobs:
  codepulse:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      - name: Install scanners
        run: |
          pip install -r requirements.txt
          npm ci
      - name: Run CodePulse Quality Gate
        run: python codepulse_ci.py --path . --json codepulse-report.json
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: codepulse-report
          path: codepulse-report.json
`

export function CICDSettings(){
  const [copied,setCopied]=useState('')
  function copy(text:string,id:string){
    navigator.clipboard.writeText(text).then(()=>{setCopied(id);setTimeout(()=>setCopied(''),1800)}).catch(()=>{})
  }
  const cmd='python codepulse_ci.py --path . --json codepulse-report.json'
  return <div className="config-panel">
    <p>Run CodePulse headlessly in pull requests, pre-push hooks, or CI/CD pipelines. It exits <code>0</code> when the Quality Gate passes and <code>1</code> when blocked.</p>
    <div className="po-card">
      <div className="flex items-center gap-2 mb-2">
        <Terminal size={15}/><b className="text-sm">Local CLI / Pre-push Hook</b>
        <button className="chip text-xs ml-auto" onClick={()=>copy(cmd,'cli')}>{copied==='cli'?<Check size={13} className="text-emerald-700"/>:<Copy size={13}/>}{copied==='cli'?'Copied':'Copy'}</button>
      </div>
      <pre className="text-xs bg-[#faf9f7] border border-[var(--line)] rounded-xl p-3 overflow-auto"><code>{cmd}</code></pre>
    </div>
    <div className="po-card">
      <div className="flex items-center gap-2 mb-2">
        <b className="text-sm">GitHub Actions (<code>.github/workflows/codepulse.yml</code>)</b>
        <button className="chip text-xs ml-auto" onClick={()=>copy(GH_WORKFLOW,'gh')}>{copied==='gh'?<Check size={13} className="text-emerald-700"/>:<Copy size={13}/>}{copied==='gh'?'Copied':'Copy YAML'}</button>
      </div>
      <pre className="text-xs bg-[#faf9f7] border border-[var(--line)] rounded-xl p-3 overflow-auto"><code>{GH_WORKFLOW}</code></pre>
    </div>
  </div>
}
