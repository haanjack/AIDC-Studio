// @vitest-environment happy-dom
import {useState} from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {NumberField} from '../src/ui/controls.tsx';
afterEach(cleanup);
it.each([false, true])('reverts a blank number on blur without applying zero or a minimum (live = %s)', commitOnInput => {
  const change = vi.fn();
  render(<NumberField label="Pods" min={1} value={4} onChange={change} commitOnInput={commitOnInput} />);
  const input = screen.getByLabelText<HTMLInputElement>('Pods');
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.blur(input);
  expect(input.value).toBe('4');
  expect(change).not.toHaveBeenCalled();
});
it('distinguishes a cleared temperature from an explicit zero', () => {
  const change = vi.fn();
  render(<NumberField label="Supply temperature" value={24} onChange={change} />);
  const input = screen.getByLabelText<HTMLInputElement>('Supply temperature');
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.blur(input);
  expect(input.value).toBe('24');
  expect(change).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: '0' } });
  fireEvent.blur(input);
  expect(change).toHaveBeenCalledWith(0);
});
it('uses the edited row quantity on the first apply click without requiring Enter or blur',()=>{
 const apply=vi.fn();function Form(){const [value,setValue]=useState(8);return <><NumberField label="Racks per row" min={1} value={value} onChange={setValue} commitOnInput/><button onClick={()=>apply(value)}>Apply</button></>;}
 render(<Form/>);fireEvent.change(screen.getByLabelText('Racks per row'),{target:{value:'9'}});fireEvent.click(screen.getByText('Apply'));expect(apply).toHaveBeenCalledWith(9);
});
it('keeps the last valid quantity while a draft field is empty or outside its range',()=>{
 const change=vi.fn();render(<NumberField label="Pods" value={4} min={1} max={400} onChange={change} commitOnInput/>);const input=screen.getByLabelText('Pods');
 fireEvent.change(input,{target:{value:''}});fireEvent.change(input,{target:{value:'401'}});expect(change).not.toHaveBeenCalled();
 fireEvent.change(input,{target:{value:'1'}});expect(change).toHaveBeenCalledWith(1);
});
