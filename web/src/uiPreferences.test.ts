import { beforeEach, expect, test, vi } from 'vitest';
import { bindUiPreference, changeUiPreference, defaultUiPreference, readUiPreference, uiPreferenceKey, uiPreferences, uiPreferenceStatus } from './uiPreferences';
let values: Map<string,string>;
beforeEach(() => { values=new Map(); vi.stubGlobal('localStorage',{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v)}); bindUiPreference('server-a',null); });
test('new and malformed preferences conservatively fall back',()=>{expect(readUiPreference(localStorage,'a','u')).toEqual(defaultUiPreference());values.set(uiPreferenceKey('a','u'),'broken');expect(readUiPreference(localStorage,'a','u')).toEqual(defaultUiPreference());values.set(uiPreferenceKey('a','u'),JSON.stringify({version:2,theme:'stars',showIp:true,chosen:true}));expect(readUiPreference(localStorage,'a','u')).toEqual(defaultUiPreference());});
test.each(['simple','stars'] as const)('theme %s is restored with true, false or missing legacy showIp',theme=>{
 const key=uiPreferenceKey('a','u');
 for(const showIp of [false,true,undefined]){
  const old=JSON.stringify({version:1,theme,showIp,chosen:true});values.set(key,old);
  bindUiPreference('a','u');expect({...uiPreferences}).toEqual({theme,chosen:true});expect(values.get(key)).toBe(old);
 }
 changeUiPreference({theme});expect(JSON.parse(values.get(key)!)).toEqual({version:1,theme,chosen:true});
 bindUiPreference('a','u');expect(uiPreferences.theme).toBe(theme);
});
test('account, server and anonymous contexts never inherit private preferences',()=>{bindUiPreference('a','u');changeUiPreference({theme:'stars'});for(const [s,u] of [['a','v'],['b','u'],['a',null]] as const){bindUiPreference(s,u);expect({...uiPreferences}).toEqual(defaultUiPreference());}bindUiPreference('a','u');expect(uiPreferences.theme).toBe('stars');expect(values.size).toBe(1);});
test('storage refusal preserves display without claiming durability',()=>{bindUiPreference('a','u');vi.stubGlobal('localStorage',{getItem:()=>null,setItem:()=>{throw Error('blocked');}});expect(()=>changeUiPreference({theme:'stars'})).not.toThrow();expect(uiPreferences.theme).toBe('stars');expect(uiPreferenceStatus.persistent).toBe(false);bindUiPreference('b','v');expect(uiPreferences.theme).toBe('simple');});
test('unrecognized runtime inputs cannot mutate selection',()=>{bindUiPreference('a','u');changeUiPreference({theme:'bad' as never});expect(uiPreferences.chosen).toBe(false);});
