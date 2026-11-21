import { expect, test } from 'vitest';
import { defaultTagPalette, readTagPalette, saveTagPalette, tagPaletteKey } from './tagPalette';

function memory(){const values=new Map<string,string>();return {getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v);}};}
const custom=['#112233','#234567','#345678','#456789','#56789A'];
test('five presets are replaced in order, then least recently used, with no duplicate colors',()=>{
  const db=memory(), server='http://127.0.0.1:43192', owner='sample';
  expect(readTagPalette(db,server,owner)).toEqual(defaultTagPalette());
  custom.forEach((color,i)=>expect(saveTagPalette(db,server,owner,color).slice(0,i+1).map(s=>s.color)).toEqual(custom.slice(0,i+1)));
  saveTagPalette(db,server,owner,'#112233');
  expect(saveTagPalette(db,server,owner,'#6789ab').map(s=>s.color)).toEqual(['#112233','#6789AB',...custom.slice(2)]);
});
test('only a successful caller saves its own scope; reads and invalid input leave storage untouched',()=>{
  const db=memory();
  readTagPalette(db,'server-a','user-a');
  saveTagPalette(db,'server-a','user-a','invalid');
  expect(db.getItem(tagPaletteKey('server-a','user-a'))).toBeNull();
  saveTagPalette(db,'server-a','user-a','#abc');
  expect(readTagPalette(db,'server-a','user-a')[0].color).toBe('#AABBCC');
  expect(readTagPalette(db,'server-b','user-a')).toEqual(defaultTagPalette());
  expect(readTagPalette(db,'server-a','user-b')).toEqual(defaultTagPalette());
  db.setItem(tagPaletteKey('server-a','user-a'),'[null]');
  expect(readTagPalette(db,'server-a','user-a')).toEqual(defaultTagPalette());
});
