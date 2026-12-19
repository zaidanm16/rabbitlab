import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import type Lenis from 'lenis';

// Only mount batches close to the viewport. Padding preserves the entire
// scroll range, including earlier batches when the user scrolls back.
export function CatalogFeed({repeat,engine,children}:{
  repeat:boolean;engine:React.RefObject<Lenis|null>;children:ReactNode
}){
  const feed=useRef<HTMLDivElement>(null);
  const [{first,last,total,height},setRange]=useState({first:0,last:0,total:1,height:0});
  useLayoutEffect(()=>{
    const root=feed.current;
    const grid=root?.firstElementChild;
    if(!root||!grid||!repeat)return;
    function update(){
      if(!root)return;
      const size=root.firstElementChild?.getBoundingClientRect().height;
      if(!size)return;
      const offset=-root.getBoundingClientRect().top;
      const start=Math.max(0,Math.floor((offset-innerHeight)/size));
      const end=Math.max(0,Math.floor((offset+2*innerHeight)/size));
      setRange(prev=>{
        const count=Math.max(prev.total,end+1);
        if(prev.first===start&&prev.last===end&&prev.height===size)return prev;
        return {first:start,last:end,total:count,height:size};
      });
    }
    const observer=new ResizeObserver(update);
    observer.observe(grid);
    update();
    window.addEventListener('scroll',update,{passive:true});
    window.addEventListener('resize',update);
    return ()=>{
      observer.disconnect();
      window.removeEventListener('scroll',update);
      window.removeEventListener('resize',update);
    };
  },[repeat,first]);
  useLayoutEffect(()=>{engine.current?.resize();},[total,height,engine]);
  return <div ref={feed} className="catalog-feed" style={{
    paddingTop:first*height,paddingBottom:(total-last-1)*height
  }}>
    {Array.from({length:last-first+1},(_,i)=>
      <div key={first+i} className="product-grid" data-batch={first+i}>{children}</div>
    )}
  </div>;
}

export function TopButton({onReturn}:{onReturn:()=>void}){
  const [shown,setShown]=useState(false);
  useEffect(()=>{
    const update=()=>setShown(scrollY>innerHeight);
    update();
    window.addEventListener('scroll',update,{passive:true});
    return ()=>window.removeEventListener('scroll',update);
  },[]);
  return shown?<button className="to-top primary" aria-label="Kembali ke atas" onClick={onReturn}>
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 21V4M4 12l8-8 8 8"/></svg>
  </button>:null;
}
