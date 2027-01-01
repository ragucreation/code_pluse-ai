import {useEffect,useRef,useState} from 'react'
import './splash.css'

export function SplashScreen({ready,label='Opening new chat…',onDone}:{ready:boolean,label?:string,onDone?:()=>void}){
  const [minElapsed,setMinElapsed]=useState(false)
  const [phase,setPhase]=useState<'show'|'opening'|'gone'>('show')
  const onDoneRef=useRef(onDone)
  onDoneRef.current=onDone

  const isReduced=()=>
    document.documentElement.classList.contains('still')||
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

  useEffect(()=>{
    const t=window.setTimeout(()=>setMinElapsed(true),isReduced()?280:1550)
    return ()=>window.clearTimeout(t)
  },[])

  // Transition from show -> opening once data is ready and minimum pulse beat finished
  useEffect(()=>{
    if(!ready||!minElapsed||phase!=='show')return
    setPhase('opening')
  },[ready,minElapsed,phase])

  // Separate effect so setting phase='opening' never cancels its own exit timeout
  useEffect(()=>{
    if(phase!=='opening')return
    const t=window.setTimeout(()=>{
      setPhase('gone')
      onDoneRef.current?.()
    },isReduced()?260:780)
    return ()=>window.clearTimeout(t)
  },[phase])

  if(phase==='gone')return null

  const opening=phase==='opening'
  return (
    <div
      className="cp-splash"
      data-phase={phase}
      role="status"
      aria-live="polite"
      aria-label="Loading CodePulse"
      onClick={()=>{if(ready&&phase==='show')setMinElapsed(true)}}
    >
      {/* Dual shutter curtains that split open vertically */}
      <div className="cp-shutter cp-shutter-top" aria-hidden="true">
        <div className="cp-shutter-grid"/>
        <div className="cp-shutter-seam"/>
      </div>
      <div className="cp-shutter cp-shutter-bottom" aria-hidden="true">
        <div className="cp-shutter-grid"/>
        <div className="cp-shutter-seam"/>
      </div>

      {/* Continuous pulse rings + live ECG heartbeat wave behind brand */}
      <div className="cp-splash-bg" data-opening={opening} aria-hidden="true">
        <div className="cp-pulse-glow"/>
        <span className="cp-pulse-ring"/>
        <span className="cp-pulse-ring cp-pulse-ring-2"/>
        <span className="cp-pulse-ring cp-pulse-ring-3"/>

        <svg
          className="cp-ecg"
          viewBox="0 0 1200 220"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="cp-ecg-grad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="rgba(255,255,255,0)"/>
              <stop offset="22%" stopColor="rgba(255,255,255,0.22)"/>
              <stop offset="48%" stopColor="rgba(255,255,255,0.95)"/>
              <stop offset="56%" stopColor="rgba(16,185,129,0.95)"/>
              <stop offset="78%" stopColor="rgba(255,255,255,0.22)"/>
              <stop offset="100%" stopColor="rgba(255,255,255,0)"/>
            </linearGradient>
            <filter id="cp-ecg-glow" x="-10%" y="-60%" width="120%" height="220%">
              <feGaussianBlur stdDeviation="4" result="blur"/>
              <feMerge>
                <feMergeNode in="blur"/>
                <feMergeNode in="SourceGraphic"/>
              </feMerge>
            </filter>
          </defs>
          <path
            className="cp-ecg-base"
            d="M0 110 L360 110 L405 110 L432 86 L456 126 L486 42 L516 178 L544 68 L572 132 L600 110 L655 110 L690 92 L718 122 L746 110 L1200 110"
          />
          <path
            className="cp-ecg-trace"
            d="M0 110 L360 110 L405 110 L432 86 L456 126 L486 42 L516 178 L544 68 L572 132 L600 110 L655 110 L690 92 L718 122 L746 110 L1200 110"
            stroke="url(#cp-ecg-grad)"
            filter="url(#cp-ecg-glow)"
          />
        </svg>
      </div>

      {/* Centered CodePulse wordmark */}
      <div className="cp-splash-core" data-opening={opening}>
        <div className="cp-splash-mark" aria-hidden="true">
          <img src="/codepulse.svg" width="46" height="29" alt=""/>
        </div>
        <h1 className="cp-splash-title">
          <strong>Code</strong><span>Pulse</span>
        </h1>
        <p className="cp-splash-sub">
          <i className="cp-splash-dot" aria-hidden="true"/>
          <span>{ready?label:'Initializing workspace…'}</span>
        </p>
      </div>
    </div>
  )
}
