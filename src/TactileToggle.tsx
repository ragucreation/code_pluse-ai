import type {ChangeEvent} from 'react'

type Props={
  checked:boolean
  onChange:(checked:boolean)=>void
  label:string
  disabled?:boolean
}

export function TactileToggle({checked,onChange,label,disabled}:Props){
  const handleChange=(e:ChangeEvent<HTMLInputElement>)=>onChange(e.target.checked)

  return (
    <span
      className="cp-toggle relative inline-flex shrink-0 items-center justify-center rounded-[0.5em] bg-gradient-to-b from-[#d5d5d5] to-[#e8e8e8] p-[0.125em] text-[18px] shadow-[0_1px_1px_rgb(255_255_255/0.6)] select-none"
      data-disabled={disabled||undefined}
      style={disabled?{opacity:0.5,cursor:'not-allowed'}:undefined}
    >
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        checked={checked}
        disabled={disabled}
        onChange={handleChange}
        className="peer absolute inset-0 z-[2] h-full w-full cursor-pointer appearance-none rounded-[inherit] opacity-0 disabled:cursor-not-allowed"
      />
      <span
        className="relative flex h-[1.5em] w-[3em] items-center rounded-[0.375em] bg-[#e8e8e8] shadow-[inset_0_0_0.0625em_0.125em_rgb(255_255_255/0.2),inset_0_0.0625em_0.125em_rgb(0_0_0/0.4)] transition-[background-color,box-shadow] duration-[320ms] ease-out peer-checked:bg-[#1d4ed8] peer-checked:shadow-[inset_0_0_0.0625em_0.125em_rgb(255_255_255/0.08),inset_0_0.0625em_0.125em_rgb(0_0_0/0.55)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#0f172a] peer-checked:[&_[data-toggle-button]]:translate-x-[1.5em]"
      >
        <span
          data-toggle-button
          className="relative left-[0.0625em] flex h-[1.375em] w-[1.375em] items-center justify-center rounded-[0.3125em] bg-[#e8e8e8] shadow-[inset_0_-0.0625em_0.0625em_0.125em_rgb(0_0_0/0.1),inset_0_-0.125em_0.0625em_rgb(0_0_0/0.2),inset_0_0.1875em_0.0625em_rgb(255_255_255/0.3),0_0.125em_0.125em_rgb(0_0_0/0.5)] transition-transform duration-[220ms] ease-[cubic-bezier(0.32,0.72,0,1)] will-change-transform motion-reduce:duration-[120ms]"
        >
          <span className="grid grid-cols-[repeat(3,min-content)] gap-[0.125em]">
            {Array.from({length:12}).map((_,index)=>(
              <span
                key={index}
                className="h-[0.125em] w-[0.125em] rounded-full bg-[radial-gradient(circle_at_50%_0,#f5f5f5,#b8bec7)]"
              />
            ))}
          </span>
        </span>
      </span>
    </span>
  )
}
