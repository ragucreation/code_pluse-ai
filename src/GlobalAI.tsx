import {useEffect,useRef,useState} from 'react'
import {
  X,ArrowUp,ArrowUpRight,Copy,Check,Maximize2,Minimize2,
  Volume2,VolumeX,Zap,FileChartColumn,Sparkles
} from 'lucide-react'
import Markdown from 'react-markdown'
import AIOrbFace from '@/components/smoothui/ai-orb-face'
import {collect} from './Reports'
import {useAI} from './AISettings'
import {aiFetch} from './privacy'
import {speakText,stopSpeaking,ttsSupported} from './tts'
import type {Message} from './conversations'
import './ai-chat.css'

async function summaries(question:string){
  const {projects,rows,partial}=await collect()
  const latest=new Map<number,typeof rows[number]>()
  for(const row of rows)if(!latest.has(row.project.id))latest.set(row.project.id,row)
  const list=projects.map(p=>{
    const row=latest.get(p.id)
    if(!row)return {project:p.name,status:'No scan available'}
    const {scanned,skipped,severity,totals,partial}=row.data
    return {project:p.name,date:row.date,scanned,skipped,severity,totals,partial}
  })
  const mentions=(name:string)=>Number(question.toLowerCase().includes(name.toLowerCase()))
  list.sort((a,b)=>mentions(b.project)-mentions(a.project))
  const included=[]
  let size=0
  for(const item of list){
    size+=JSON.stringify(item).length+1
    if(size>18000)break
    included.push(item)
  }
  const omitted=list.length-included.length
  return {context:JSON.stringify({scope:'Latest available scan per project',partial,omitted,projects:included}),
    label:included.length+' of '+list.length+' projects'+(partial?' · Some history unavailable':'')}
}

export function GlobalAI(){
  const dialog=useRef<HTMLDialogElement>(null)
  const end=useRef<HTMLDivElement>(null)
  const {provider,model,configured}=useAI()
  const [open,setOpen]=useState(false)
  const [closing,setClosing]=useState(false)
  const [messages,setMessages]=useState<Message[]>([])
  const [draft,edit]=useState('')
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  const [label,describe]=useState('')
  const [copiedIdx,setCopiedIdx]=useState<number|null>(null)
  const [speaking,setSpeaking]=useState(false)
  const [ttsOn,setTtsOn]=useState<boolean>(()=>{
    try{const v=localStorage.getItem('codepulse.tts');return v===null?true:v==='true'}catch{return true}
  })
  const [dragAxis,setDragAxis]=useState<''|'w'|'h'|'nw'>('')
  const [aiSize,setAiSize]=useState<{w:number,h:number}>(()=>{
    try{
      const raw=JSON.parse(localStorage.getItem('codepulse.aiSize')||'{}')
      const w=Number(raw.w),h=Number(raw.h)
      return {w:w>=320&&w<=900?w:420,h:h>=360&&h<=1000?h:640}
    }catch{return {w:420,h:640}}
  })

  useEffect(()=>{
    document.documentElement.style.setProperty('--ai-w',aiSize.w+'px')
    document.documentElement.style.setProperty('--ai-h',aiSize.h+'px')
    return ()=>{document.documentElement.removeAttribute('data-ai-resizing')}
  },[aiSize])

  useEffect(()=>{
    if(!open)return
    const el=dialog.current
    if(el&&!el.open)el.showModal()
  },[open])

  useEffect(()=>{
    return ()=>{stopSpeaking()}
  },[])

  function playVoice(text:string){
    if(!text.trim())return
    speakText(text,{
      onStart:()=>setSpeaking(true),
      onEnd:()=>setSpeaking(false),
    })
  }

  function toggleTts(){
    setTtsOn(prev=>{
      const next=!prev
      try{localStorage.setItem('codepulse.tts',String(next))}catch{}
      if(!next){stopSpeaking();setSpeaking(false)}
      return next
    })
  }

  function openPanel(){
    setClosing(false)
    setOpen(true)
  }

  function closePanel(){
    if(closing||!open)return
    stopSpeaking()
    setSpeaking(false)
    setClosing(true)
    window.setTimeout(()=>{
      dialog.current?.close()
      setClosing(false)
      setOpen(false)
    },145)
  }

  function startResize(axis:'w'|'h'|'nw'){
    return (e:React.PointerEvent<HTMLDivElement>)=>{
      if(e.pointerType==='mouse'&&e.button!==0)return
      e.preventDefault()
      const el=e.currentTarget
      el.setPointerCapture(e.pointerId)
      setDragAxis(axis)
      document.documentElement.setAttribute('data-ai-resizing',axis)
      let latest={...aiSize}
      const onMove=(ev:PointerEvent)=>{
        const maxW=Math.min(860,window.innerWidth-32)
        const maxH=Math.max(380,window.innerHeight-34)
        if(axis==='w'||axis==='nw')latest.w=Math.max(320,Math.min(maxW,Math.round(window.innerWidth-20-ev.clientX)))
        if(axis==='h'||axis==='nw')latest.h=Math.max(360,Math.min(maxH,Math.round(window.innerHeight-20-ev.clientY)))
        document.documentElement.style.setProperty('--ai-w',latest.w+'px')
        document.documentElement.style.setProperty('--ai-h',latest.h+'px')
        setAiSize({...latest})
      }
      const onUp=()=>{
        setDragAxis('')
        document.documentElement.removeAttribute('data-ai-resizing')
        el.removeEventListener('pointermove',onMove)
        el.removeEventListener('pointerup',onUp)
        el.removeEventListener('pointercancel',onUp)
        try{localStorage.setItem('codepulse.aiSize',JSON.stringify(latest))}catch{}
      }
      el.addEventListener('pointermove',onMove)
      el.addEventListener('pointerup',onUp)
      el.addEventListener('pointercancel',onUp)
    }
  }

  function resetSize(){
    const next={w:420,h:640}
    setAiSize(next)
    try{localStorage.setItem('codepulse.aiSize',JSON.stringify(next))}catch{}
  }

  function toggleWide(){
    const expanded=aiSize.w>=560
    const next=expanded
      ?{w:420,h:640}
      :{w:Math.min(680,window.innerWidth-48),h:Math.min(820,window.innerHeight-48)}
    setAiSize(next)
    try{localStorage.setItem('codepulse.aiSize',JSON.stringify(next))}catch{}
  }

  function copyMsg(idx:number,text:string){
    navigator.clipboard.writeText(text).then(()=>{
      setCopiedIdx(idx);window.setTimeout(()=>setCopiedIdx(null),1500)
    }).catch(()=>{})
  }

  async function send(override?:string){
    const text=(override??draft).trim()
    if(!text||busy||!configured)return
    wait(true);fail('')
    const next:Message[]=[...messages,{role:'user',text}]
    setMessages(next)
    if(override===undefined)edit('')
    try{
      const {context,label:scopeLabel}=await summaries(text)
      describe(scopeLabel)
      const response=await aiFetch('/api/chat',{
        method:'POST',
        headers:{'Content-Type':'application/json','X-CodePulse-Model':provider+'/'+model},
        body:JSON.stringify({messages:next.slice(-11),context})
      })
      const data=await response.json()
      if(!response.ok||!data.text)throw Error(typeof data.detail==='string'?data.detail:'Could not get a reply.')
      setMessages([...next,{role:'model',text:data.text,provider}])
      if(ttsOn&&ttsSupported()){
        playVoice(data.text)
      }else{
        setSpeaking(true)
        window.setTimeout(()=>setSpeaking(false),3200)
      }
      requestAnimationFrame(()=>end.current?.scrollIntoView({behavior:'smooth'}))
    }catch(e){
      setMessages(messages)
      if(override===undefined)edit(draft)
      fail(e instanceof Error?e.message:'Request failed')
    }finally{wait(false)}
  }

  return <>
    {!open&&<button className="ai-orb" data-orb-theme="black" title="Ask CodePulse" aria-label="Ask CodePulse" onClick={openPanel}>
      <AIOrbFace size={56} pose={busy?'thinking':speaking?'speaking':'idle'}/>
    </button>}

    {open&&<dialog
      ref={dialog}
      className="ai-side ac-panel"
      data-closing={closing}
      aria-label="All projects assistant"
      onCancel={e=>{e.preventDefault();closePanel()}}
    >
      <div className="ac-resize-w" data-dragging={dragAxis==='w'} role="separator" aria-orientation="vertical" aria-label="Resize width" title="Drag to resize · Double-click to reset" onPointerDown={startResize('w')} onDoubleClick={resetSize}><span className="ac-resize-pill-w" aria-hidden="true"/></div>
      <div className="ac-resize-h" data-dragging={dragAxis==='h'} role="separator" aria-orientation="horizontal" aria-label="Resize height" title="Drag to resize · Double-click to reset" onPointerDown={startResize('h')} onDoubleClick={resetSize}><span className="ac-resize-pill-h" aria-hidden="true"/></div>
      <div className="ac-resize-nw" data-dragging={dragAxis==='nw'} aria-label="Resize corner" title="Drag corner to resize · Double-click to reset" onPointerDown={startResize('nw')} onDoubleClick={resetSize}><span className="ac-resize-dot-nw" aria-hidden="true"/></div>
      {dragAxis&&<span className="ac-size-tip">{aiSize.w} × {aiSize.h}</span>}

      <div className="ac-inner">
        <header className="ac-head">
          <span className="ac-orb ac-orb-face" data-orb-theme="black" data-speaking={speaking}>
            <AIOrbFace
              size={38}
              pose={busy?'thinking':speaking?'speaking':error||!configured?'blocked':'idle'}
            />
          </span>
          <div className="ac-head-text">
            <h2>CodePulse AI</h2>
            <span className="ac-head-sub">
              <i className="ac-live-dot" data-state={busy?'busy':!configured?'off':'ready'} aria-hidden="true"/>
              {busy?'Thinking…':speaking?<><span>Speaking…</span><span className="ac-talk-wave" aria-hidden="true"><i/><i/><i/></span></>:!configured?'Setup required':'All projects · '+provider}
            </span>
          </div>
          <div className="ac-head-btns">
            {ttsSupported()&&<button type="button" className="ac-icon-btn" title={ttsOn?(speaking?'Mute voice (speaking)':'Mute AI voice'):'Unmute AI voice'} aria-label={ttsOn?'Mute AI voice':'Unmute AI voice'} aria-pressed={ttsOn} onClick={toggleTts}>
              {ttsOn?<Volume2 size={15}/>:<VolumeX size={15}/>}
            </button>}
            <button type="button" className="ac-icon-btn hidden md:inline-flex" title={aiSize.w>=560?'Default size':'Expand window'} aria-label={aiSize.w>=560?'Default size':'Expand window'} onClick={toggleWide}>
              {aiSize.w>=560?<Minimize2 size={14}/>:<Maximize2 size={14}/>}
            </button>
            <button type="button" className="ac-icon-btn ac-close" aria-label="Close AI window" title="Close" onClick={closePanel}><X size={16}/></button>
          </div>
        </header>

        <div className="ac-body">
          {!messages.length&&!busy&&<div className="ac-starters">
            <p className="ac-starters-title">What needs attention?</p>
            {([
              {text:'Which projects have critical findings?',Icon:Zap},
              {text:'Compare the latest scans across projects',Icon:FileChartColumn},
              {text:'Which scans were incomplete?',Icon:Sparkles}
            ]).map(({text:prompt,Icon})=><button key={prompt} type="button" disabled={!configured} className="ac-starter" onClick={()=>send(prompt)}>
              <span className="ac-starter-left"><span className="ac-starter-ico"><Icon size={13}/></span><span>{prompt}</span></span>
              <ArrowUpRight size={14} className="ac-starter-arr"/>
            </button>)}
          </div>}

          {messages.length>0&&<div className="ac-thread" aria-live="polite" style={{borderTop:0,paddingTop:2}}>
            <p className="ac-thread-label">Conversation</p>
            {messages.map((m,i)=>m.role==='user'
              ?<div key={i} className="ac-msg-user">{m.text}</div>
              :<article key={i} className="ac-msg-ai">
                <div className="ac-ai-meta">
                  <span className="ac-ai-avatar ac-avatar-face" data-orb-theme="black">
                    <AIOrbFace size={24} pose={speaking&&i===messages.length-1?'speaking':'idle'} gaze={false}/>
                  </span>
                  <span>{m.provider||provider} · AI guidance</span>
                  {speaking&&i===messages.length-1&&<span className="ac-talk-wave" aria-hidden="true"><i/><i/><i/></span>}
                  <span className="ac-ai-tools">
                    {ttsSupported()&&<button type="button" className="ac-mini-btn" title={speaking&&i===messages.length-1?'Stop voice':'Read aloud'} aria-label="Read response aloud" onClick={()=>speaking&&i===messages.length-1?(stopSpeaking(),setSpeaking(false)):playVoice(m.text)}>
                      {speaking&&i===messages.length-1?<VolumeX size={12}/>:<Volume2 size={12}/>}
                    </button>}
                    <button type="button" className="ac-mini-btn" title="Copy response" aria-label="Copy response" onClick={()=>copyMsg(i,m.text)}>
                      {copiedIdx===i?<Check size={12} className="text-emerald-600"/>:<Copy size={12}/>}
                    </button>
                  </span>
                </div>
                <div className="ac-md"><Markdown skipHtml components={{img:()=>null}}>{m.text}</Markdown></div>
              </article>)}
          </div>}

          {busy&&<div role="status" className="ac-thinking">
            <span className="ac-dots" aria-hidden="true"><i/><i/><i/></span>
            <span className="ac-shimmer-text">Reviewing project summaries…</span>
          </div>}
          <div ref={end}/>
        </div>

        <div className="ac-dock">
          {!configured&&<p className="ac-setup">Chat setup required. Choose a model and add its key in Settings.</p>}
          {error&&<p role="alert" className="ac-err">{error}</p>}
          <div className="ac-composer">
            <textarea
              disabled={busy}
              maxLength={4000}
              rows={2}
              placeholder="Ask anything about all projects…"
              value={draft}
              onChange={e=>edit(e.target.value)}
              onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}
            />
            <div className="ac-composer-bar">
              <span className="ac-hint">Enter to send · Shift+Enter newline</span>
              <button type="button" aria-label="Send question" className="ac-send" data-ready={Boolean(draft.trim()&&!busy&&configured)} disabled={!draft.trim()||busy||!configured} onClick={()=>send()}>
                <ArrowUp size={15}/>
              </button>
            </div>
          </div>
          <p className="ac-foot-note">No source code · Sent to {provider}{label?' · '+label:''}</p>
        </div>
      </div>
    </dialog>}
  </>
}
