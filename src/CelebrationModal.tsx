import {useEffect,useMemo,type CSSProperties} from 'react'
import {Sparkles,X} from 'lucide-react'
import './celebration.css'

export type CelebrationData={
  tone:'success'|'grand'|'warn'
  kicker:string
  title:string
  message:string
  stats:{label:string,value:string|number}[]
  ctaLabel?:string
  secondaryLabel?:string
  onSecondary?:()=>void
}

const COLORS_SUCCESS=['#10b981','#34d399','#059669','#38bdf8','#a7f3d0','#0f172a']
const COLORS_GRAND=['#f59e0b','#10b981','#3b82f6','#ec4899','#eab308','#14b8a6','#0f172a']
const COLORS_WARN=['#3b82f6','#6366f1','#0ea5e9','#10b981','#93c5fd','#0f172a']

export function CelebrationModal({data,onClose}:{data:CelebrationData|null,onClose:()=>void}){
  useEffect(()=>{
    if(!data)return
    const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose()}
    window.addEventListener('keydown',onKey)
    return ()=>window.removeEventListener('keydown',onKey)
  },[data,onClose])

  const confetti=useMemo(()=>{
    if(!data)return []
    const palette=data.tone==='grand'?COLORS_GRAND:data.tone==='warn'?COLORS_WARN:COLORS_SUCCESS
    const count=data.tone==='grand'?34:24
    return Array.from({length:count},(_,i)=>{
      const angle=(Math.PI*2*i)/count+((i%3)-1)*0.12
      const dist=115+(i%5)*34
      const dx=Math.round(Math.cos(angle)*dist)
      const dy=Math.round(Math.sin(angle)*dist-28)
      const rot=`${(i%2?1:-1)*(180+(i*47)%360)}deg`
      const w=i%3===0?10:7
      const h=i%3===0?5:7
      return {
        key:i,
        style:{
          width:w+'px',
          height:h+'px',
          background:palette[i%palette.length],
          borderRadius:i%2===0?'99px':'2px',
          animationDelay:`${(i%6)*35}ms`,
          '--dx':dx+'px',
          '--dy':dy+'px',
          '--rot':rot,
        } as CSSProperties,
      }
    })
  },[data])

  if(!data)return null

  return <div className="cel-backdrop" role="dialog" aria-modal="true" aria-label={data.title} onClick={e=>{if(e.target===e.currentTarget)onClose()}}>
    <div className="cel-card" data-tone={data.tone}>
      <button type="button" className="cel-close" aria-label="Close celebration" onClick={onClose}><X size={16}/></button>

      <div className="cel-confetti" aria-hidden="true">
        {confetti.map(p=><i key={p.key} className="cel-piece" style={p.style}/>)}
      </div>

      <div className="cel-stage" aria-hidden="true">
        <i className="cel-ring"/>
        <i className="cel-ring cel-ring-2"/>
        <span className="cel-badge">
          <svg width="34" height="34" viewBox="0 0 36 36" fill="none">
            <path className="cel-check-path" d="M9 18.5L15.2 24.5L27 12" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </span>
      </div>

      <div className="cel-content">
        <span className="cel-kicker"><Sparkles size={11} className="inline -mt-0.5 mr-1"/>{data.kicker}</span>
        <h2 className="cel-title">{data.title}</h2>
        <p className="cel-msg">{data.message}</p>
      </div>

      {data.stats.length>0&&<div className="cel-stats">
        {data.stats.map(st=><div className="cel-stat" key={st.label}>
          <b>{st.value}</b>
          <span>{st.label}</span>
        </div>)}
      </div>}

      <div className="cel-actions">
        {data.secondaryLabel&&data.onSecondary&&<button type="button" className="cel-secondary" onClick={()=>{data.onSecondary?.();onClose()}}>{data.secondaryLabel}</button>}
        <button type="button" className="cel-cta" onClick={onClose}>{data.ctaLabel||'Awesome, continue'}</button>
      </div>
    </div>
  </div>
}
