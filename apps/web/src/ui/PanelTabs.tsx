import {useId,type ReactNode} from 'react';
/** Small page tabs: linked panels, one tab stop, native focus and arrow-key selection. */
export function PanelTabs({label,value,options,onChange,children}:{label:string;value:string;options:{value:string;label:string}[];onChange:(value:string)=>void;children:ReactNode}) {
 const id=useId();
 return <><div className="tabs" role="tablist" aria-label={label} data-ro-allow>{options.map((o,i)=><button key={o.value} id={`${id}-${o.value}`} role="tab" aria-controls={`${id}-panel`} aria-selected={value===o.value} tabIndex={value===o.value?0:-1} className={value===o.value?'active':''} onClick={()=>onChange(o.value)} onKeyDown={e=>{let next=i;if(e.key==='ArrowRight')next=(i+1)%options.length;else if(e.key==='ArrowLeft')next=(i+options.length-1)%options.length;else if(e.key==='Home')next=0;else if(e.key==='End')next=options.length-1;else return;e.preventDefault();const target=e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button')[next];onChange(options[next].value);target?.focus();}}>{o.label}</button>)}</div><div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${value}`}>{children}</div></>;
}
