import { describe, it, expect } from 'vitest';
import { installedRelease, visibleHistory, targetHighlights, releaseHistory } from './releaseNotes';
describe('bundled plain release notes', () => {
    it('keeps 3–5 highlights and real version/date/code per authored entry', () => {
        for (const r of releaseHistory) {
            expect(r.highlights.length).toBeGreaterThanOrEqual(3);
            expect(r.highlights.length).toBeLessThanOrEqual(5);
            expect(r.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
            if (r.androidCode !== null) expect(r.androidCode).toBeGreaterThan(0);
        }
    });
    it('matches installed Android code and never infers an unknown installation from the server', () => {
        expect(installedRelease('0.1.24', { version: '0.1.24', versionCode: 28, serverUrl: '', updatesEnabled: true })).toBeNull();
        expect(installedRelease('9.0.0')).toBeNull();
        expect(visibleHistory('unknown')).toEqual([]);
        expect(visibleHistory('0.1.23').map(r => r.version)).toEqual(['0.1.23', '0.1.22', '0.1.21']);
    });
    it('does not present a Windows and web release as an Android build', () => {
        const next = {version:'0.1.34',versionCode:38,serverUrl:'',updatesEnabled:true};
        expect(installedRelease('0.1.34',next)).toMatchObject({date:'2026-12-28',androidCode:38,channel:'正式发布'});
        expect(installedRelease('0.1.34',{...next,versionCode:37})).toBeNull();
        const installed = {version:'0.1.33',versionCode:37,serverUrl:'',updatesEnabled:true};
        expect(installedRelease('0.1.33',installed)).toMatchObject({date:'2026-12-19',androidCode:37,channel:'正式发布'});
        expect(visibleHistory('0.1.33',installed)[0]?.version).toBe('0.1.33');
        expect(installedRelease('0.1.33',{...installed,versionCode:36})).toBeNull();
        const android = {version:'0.1.31',versionCode:36,serverUrl:'',updatesEnabled:true};
        expect(installedRelease('0.1.32')).toMatchObject({date:'2026-12-11',androidCode:null,channel:'正式发布'});
        expect(installedRelease('0.1.32', {...android, version:'0.1.32'})).toBeNull();
        expect(visibleHistory('0.1.32', android)[0]?.version).toBe('0.1.31');
        expect(visibleHistory('0.1.32')[0]?.version).toBe('0.1.32');
    });
    it('orders the new history, labels local and formal releases and respects Android builds', () => {
        const current = {version:'0.1.31',versionCode:36,serverUrl:'',updatesEnabled:true};
        expect(installedRelease('0.1.31', current)).toMatchObject({date:'2026-12-10',channel:'正式发布'});
        expect(installedRelease('0.1.31', {...current,versionCode:35})).toBeNull();
        expect(visibleHistory('0.1.31', current).slice(0,2).map(item=>item.version)).toEqual(['0.1.31','0.1.30']);
        const android = {version:'0.1.30',versionCode:35,serverUrl:'',updatesEnabled:true};
        expect(installedRelease('0.1.30', android)).toMatchObject({date:'2026-11-19',channel:'正式发布'});
        expect(installedRelease('0.1.30', {...android,versionCode:34})).toBeNull();
        expect(visibleHistory('0.1.30', {...android,versionCode:34})[0]?.version).toBe('0.1.29');
        expect(visibleHistory('0.1.29', {...android,version:'0.1.29',versionCode:34})[0]?.version).toBe('0.1.29');
        expect(visibleHistory('0.1.30').slice(0,4).map(({version,date,androidCode,channel})=>[version,date,androidCode,channel])).toEqual([
            ['0.1.30','2026-11-19',35,'正式发布'],
            ['0.1.29','2026-11-18',34,'本地体验'],
            ['0.1.28','2026-11-16',33,'本地体验'],
            ['0.1.27','2026-11-10',32,'本地体验'],
        ]);
    });
    it('bounds missing or remote fallback notes and does not interpret markup or URLs', () => {
        const u = { version: '0.2.0', mandatory: false, notes: null };
        expect(targetHighlights(u)).toEqual([]);
        expect(targetHighlights({ ...u, notes: '<script>alert(1)</script>\nhttps://evil.example/\n' + Array(8).fill('x'.repeat(600)).join('\n') })).toHaveLength(5);
        expect(targetHighlights({ ...u, notes: '<b>仅文本</b>' })).toEqual(['<b>仅文本</b>']);
        expect(targetHighlights({ ...u, notes: 'x'.repeat(5000) })[0]).toHaveLength(400);
    });
});
