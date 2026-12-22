// A page that stops answering is reported with what it was busy with, instead of holding up the run.
import { execSync } from 'node:child_process';
export const watched = async (page) => {
  const cdp = await page.context().newCDPSession(page); let paused = null; cdp.on('Debugger.paused', (e) => { paused ??= e; });
  await cdp.send('Debugger.enable'); const open = new Set(); page.on('request', (r) => open.add(r)); for (const e of ['requestfinished', 'requestfailed']) page.on(e, (r) => open.delete(r));
  const navs = []; page.on('framenavigated', (f) => { if (f === page.mainFrame()) navs.push(`${new Date().toISOString().slice(17, 23)} ${f.url()}`); }); page.on('crash', () => console.log('STUCK the tab crashed'));
  const why = async (what) => {
    console.log(`STUCK ${what} on ${page.url()} at ${new Date().toISOString()}; last addresses: ${navs.slice(-4).join(' , ')}; open: ${[...open].slice(0, 6).map((r) => r.url()).join(' , ')}`);
    const soon = (p, ms) => Promise.race([p.catch((e) => `error ${e.message}`), new Promise((r) => setTimeout(() => r('no answer'), ms))]);
    console.log('  pause:', JSON.stringify(await soon(cdp.send('Debugger.pause'), 4000))); await new Promise((r) => setTimeout(r, 2500));
    console.log(paused ? paused.callFrames.slice(0, 14).map((f) => `  at ${f.functionName || '(anonymous)'} ${f.url.split('/').pop()}:${f.location.lineNumber + 1}:${f.location.columnNumber}`).join('\n') : '  no script is running');
    console.log(execSync('ps -eo pcpu,pmem,etimes,args --sort=-pcpu | cut -c1-170 | head -8').toString());
    if (paused) await soon(cdp.send('Debugger.resume'), 2000);
  };
  for (const name of ['evaluate', 'screenshot', 'goto']) {
    const real = page[name].bind(page);
    page[name] = async (...a) => {
      let timer; const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('stuck')), 20000); });
      try { return await Promise.race([real(...a), late]); } catch (e) { if (e.message === 'stuck') await why(name); throw e; } finally { clearTimeout(timer); }
    };
  }
  return page;
};
