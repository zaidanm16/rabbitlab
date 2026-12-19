import {useEffect,useId,useRef,useState} from 'react';

type Props={label:string; options:Record<string,string>; value:string; onChange:(value:string)=>void};

export function Dropdown({label,options,value,onChange}:Props){
  const id=useId();
  const root=useRef<HTMLDivElement>(null);
  const keys=Object.keys(options);
  const [active,setActive]=useState<number|null>(null);
  const open=active!==null;
  const selected=keys.indexOf(value);

  useEffect(()=>{
    if(!open)return;
    function dismiss(event:PointerEvent){
      if(!root.current?.contains(event.target as Node))setActive(null);
    }
    document.addEventListener('pointerdown',dismiss);
    return ()=>document.removeEventListener('pointerdown',dismiss);
  },[open]);
  useEffect(()=>{
    if(active!==null)document.getElementById(id+'-'+active)?.scrollIntoView({block:'nearest'});
  },[active,id]);

  function choose(index:number){
    onChange(keys[index]);
    setActive(null);
  }
  return <div ref={root} className="dropdown">
    <span id={id+'-label'}>{label}</span>
    <button type="button" role="combobox" aria-labelledby={id+'-label'} aria-controls={id}
      aria-expanded={open} aria-activedescendant={open?id+'-'+active:undefined}
      onBlur={()=>setActive(null)} onClick={()=>setActive(open?null:selected)}
      onKeyDown={event=>{
        const key=event.key;
        if(key==='Escape'||key==='Tab'){setActive(null);return;}
        if(['Enter',' '].includes(key)){
          event.preventDefault();
          if(active===null)setActive(selected);else choose(active);
          return;
        }
        if(['ArrowUp','ArrowDown','Home','End'].includes(key)){
          event.preventDefault();
          const next=(active??selected)+(key==='ArrowDown'?1:-1);
          setActive(key==='Home'?0:key==='End'?keys.length-1:(next+keys.length)%keys.length);
        }
      }}>
      {options[value]}<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>
    </button>
    <ul id={id} role="listbox" aria-labelledby={id+'-label'} hidden={!open}>
      {keys.map((key,i)=><li key={key} role="option" id={id+'-'+i} aria-selected={key===value}
        className={active===i?'highlight':''} onMouseDown={event=>event.preventDefault()}
        onClick={()=>choose(i)}>{options[key]}</li>)}
    </ul>
  </div>;
}
