// Built-in Web Speech API TTS helper — prefers natural English female / woman voices.

const FEMALE_PRIORITY = [
  'microsoft aria',
  'microsoft jenny',
  'microsoft sonia',
  'microsoft libby',
  'microsoft zira',
  'microsoft hazel',
  'microsoft susan',
  'microsoft clara',
  'google uk english female',
  'samantha',
  'karen',
  'victoria',
  'moira',
  'tessa',
  'serena',
  'fiona',
  'allison',
  'ava',
  'zoe',
  'emma',
  'google us english',
]

const FEMALE_RE = /female|woman|lady|aria|jenny|zira|samantha|karen|victoria|moira|tessa|serena|fiona|allison|ava|zoe|emma|hazel|susan|sonia|libby|clara|kate|helen|linda|salli|joanna|kendra|kimberly|ivy/i

export function ttsSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
}

export function stripMarkdownForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+•]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/[*_~>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function pickFemaleVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices()
  if (!voices.length) return null
  const enVoices = voices.filter(v => /^en\b/i.test(v.lang))
  const pool = enVoices.length ? enVoices : voices

  for (const name of FEMALE_PRIORITY) {
    const hit = pool.find(v => v.name.toLowerCase().includes(name))
    if (hit) return hit
  }
  const byRegex = pool.find(v => FEMALE_RE.test(v.name))
  if (byRegex) return byRegex
  return pool.find(v => v.default) || pool[0] || null
}

function splitIntoChunks(text: string, maxLen = 220): string[] {
  if (text.length <= maxLen) return [text]
  const sentences = text.match(/[^.!?]+[.!?]*/g) || [text]
  const chunks: string[] = []
  let current = ''
  for (const s of sentences) {
    const piece = s.trim()
    if (!piece) continue
    if ((current + ' ' + piece).trim().length <= maxLen) {
      current = (current + ' ' + piece).trim()
    } else {
      if (current) chunks.push(current)
      current = piece.length <= maxLen ? piece : piece.slice(0, maxLen)
    }
  }
  if (current) chunks.push(current)
  return chunks
}

let activeRunId = 0

export function stopSpeaking(): void {
  activeRunId++
  if (ttsSupported()) {
    try { window.speechSynthesis.cancel() } catch { /* ignore */ }
  }
}

export function speakText(
  raw: string,
  callbacks?: { onStart?: () => void; onEnd?: () => void }
): void {
  if (!ttsSupported()) {
    callbacks?.onEnd?.()
    return
  }
  const clean = stripMarkdownForSpeech(raw).slice(0, 1400)
  if (!clean) {
    callbacks?.onEnd?.()
    return
  }

  stopSpeaking()
  const runId = activeRunId
  const synth = window.speechSynthesis
  const chunks = splitIntoChunks(clean)

  const begin = () => {
    if (runId !== activeRunId) return
    const voice = pickFemaleVoice()
    const isFallback = !voice || !FEMALE_RE.test(voice.name) && !FEMALE_PRIORITY.some(p => voice.name.toLowerCase().includes(p))
    callbacks?.onStart?.()

    chunks.forEach((chunk, idx) => {
      const utter = new SpeechSynthesisUtterance(chunk)
      if (voice) {
        utter.voice = voice
        utter.lang = voice.lang
      } else {
        utter.lang = 'en-US'
      }
      utter.rate = 1.0
      utter.pitch = isFallback ? 1.12 : 1.04
      utter.volume = 1
      if (idx === chunks.length - 1) {
        utter.onend = () => { if (runId === activeRunId) callbacks?.onEnd?.() }
        utter.onerror = () => { if (runId === activeRunId) callbacks?.onEnd?.() }
      }
      synth.speak(utter)
    })
  }

  if (synth.getVoices().length) {
    begin()
  } else {
    const onVoices = () => {
      synth.removeEventListener('voiceschanged', onVoices)
      begin()
    }
    synth.addEventListener('voiceschanged', onVoices)
    window.setTimeout(() => {
      synth.removeEventListener('voiceschanged', onVoices)
      if (runId === activeRunId && !synth.speaking) begin()
    }, 350)
  }
}
