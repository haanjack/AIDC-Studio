// @vitest-environment happy-dom
import {useState} from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {NumberField} from '../src/ui/controls.tsx';
afterEach(cleanup);
it('uses the edited row quantity on the first apply click without requiring Enter or blur',()=>{
 const apply=vi.fn();function Form(){const [value,setValue]=useState(8);return <><NumberField label="Racks per row" min={1} value={value} onChange={setValue} commitOnInput/><button onClick={()=>apply(value)}>Apply</button></>;}
 render(<Form/>);fireEvent.change(screen.getByLabelText('Racks per row'),{target:{value:'9'}});fireEvent.click(screen.getByText('Apply'));expect(apply).toHaveBeenCalledWith(9);
});
it('keeps the last valid quantity while a draft field is empty or outside its range',()=>{
 const change=vi.fn();render(<NumberField label="Pods" value={4} min={1} max={400} onChange={change} commitOnInput/>);const input=screen.getByLabelText('Pods');
 fireEvent.change(input,{target:{value:''}});fireEvent.change(input,{target:{value:'401'}});expect(change).not.toHaveBeenCalled();
 fireEvent.change(input,{target:{value:'1'}});expect(change).toHaveBeenCalledWith(1);
});
