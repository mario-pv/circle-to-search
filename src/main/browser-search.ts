import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
export async function browserSearch(png: Buffer, open: (url:string)=>Promise<void>, signal?: AbortSignal) {
 signal?.throwIfAborted();
 const token='/'+randomBytes(32).toString('hex');
 let used=false, host='';
 const server=createServer((req,res)=>{
   if(used || req.url!==token || req.method!=='GET' || req.headers.host!==host){res.writeHead(404).end();return;}
   used=true;
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"});
   res.end(`<!doctype html><title>Circle Search</title><p>Opening Google Lens…</p><form method="post" enctype="multipart/form-data" action="https://lens.google.com/v3/upload?hl=en&amp;st=${Date.now()}"><input hidden type="file" name="encoded_image"></form><script>const dt=new DataTransfer();dt.items.add(new File([Uint8Array.from(atob('${png.toString('base64')}'),c=>c.charCodeAt(0))],'selection.png',{type:'image/png'}));document.querySelector('input').files=dt.files;document.forms[0].submit();</script>`);
   server.close();
 });
 await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const addr=server.address();if(!addr || typeof addr==='string')throw Error('No local port');
 host=`127.0.0.1:${addr.port}`;const timer=setTimeout(()=>server.close(),60000);timer.unref();server.once('close',()=>clearTimeout(timer));
 const stop = () => { server.close(); server.closeAllConnections(); };
 signal?.addEventListener('abort',stop,{once:true});
 try {
   signal?.throwIfAborted();
   await open(`http://${host}${token}`);
 } catch (e) {
   stop();
   throw e;
 } finally {
   signal?.removeEventListener('abort', stop);
 }
}

interface SearchDependencies {
  probe: (signal: AbortSignal) => Promise<boolean>;
  open: (url: string) => Promise<void>;
  copy: (png: Buffer) => void;
}

async function bounded<T>(work: (signal: AbortSignal) => Promise<T>, ms: number, parent?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = setTimeout(cancel, ms);
  parent?.addEventListener('abort', cancel, { once: true });
  try {
    parent?.throwIfAborted();
    return await Promise.race([
      new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true })),
      work(controller.signal)
    ]);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', cancel);
  }
}

export async function searchWithFallback(png: Buffer, deps: SearchDependencies, timeoutMs = 1500, signal?: AbortSignal) {
  try {
    if (await bounded(deps.probe, timeoutMs, signal)) {
      await bounded((attempt) => browserSearch(png, deps.open, attempt), timeoutMs, signal);
      return 'browser' as const;
    }
  } catch {
    // A missing connection or stalled browser launch should not trap the overlay.
  }
  if (signal?.aborted) return 'cancelled' as const;
  deps.copy(png);
  return 'clipboard' as const;
}
