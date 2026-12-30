import { describe,it,expect } from 'vitest';
import { normalizeHex,hexToRgb,rgbToHex,hexToHsv,hsvToHex } from './colors';
describe('shared precise color input',()=>{
  it('normalizes HEX and round trips RGB including boundary values',()=>{expect(normalizeHex('abc')).toBe('#AABBCC');expect(hexToRgb('#00ff80')).toEqual([0,255,128]);expect(rgbToHex([0,255,128])).toBe('#00FF80');expect(rgbToHex(['0','0','0'])).toBe('#000000');expect(rgbToHex([255,255,255])).toBe('#FFFFFF');});
  it('rejects invalid or partial channels instead of clipping or changing stored color',()=>{for(const values of [[-1,0,0],[256,0,0],['',0,0],[1.5,0,0],['1e2',0,0]])expect(rgbToHex(values)).toBeNull();expect(normalizeHex('#12345z')).toBeNull();});
  it('retains the last hue for achromatic colors',()=>{
    for(const color of ['#000000','#FFFFFF','#808080']){
      const hsv=hexToHsv(color,196)!;
      expect(hsv.hue).toBe(196);
      expect(hsv.saturation).toBe(0);
      expect(hsvToHex(hsv)).toBe(color);
    }
  });
  it('converts all hue sectors and round trips precise RGB',()=>{
    for(const color of ['#FF0000','#FFFF00','#00FF00','#00FFFF','#0000FF','#FF00FF','#002FA7','#FDFEFF','#0A2BCC'])
      expect(hsvToHex(hexToHsv(color)!)).toBe(color);
  });
});
