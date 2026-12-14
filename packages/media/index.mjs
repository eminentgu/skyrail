import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {createHmac, randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import path from 'node:path';

export function videoSettings(value={}) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Object.assign(Error('Invalid video settings'),{status:400});
  const {height=720, fps=30, mbps=0} = value;
  const base = new Map([[540,2],[720,3],[1080,6],[1440,12],[2160,24]]);
  if (!base.has(height) || ![15,30,60,90,120].includes(fps) ||
      !Number.isInteger(mbps) || mbps < 0 || mbps > 100)
    throw Object.assign(Error('Invalid video settings'),{status:400});
  return {height, fps, mbps:mbps || Math.round(base.get(height)*Math.sqrt(fps/30))};
}

function iceServers(root) {
  const {SKYRAIL_STUN_URL: stun, SKYRAIL_TURN_URL: turn, SKYRAIL_TURN_SECRET: secret} = process.env;
  const servers = [];
  const url = stun ?? (existsSync(path.join(root,'.data/cloudflare-stun')) ? 'stun:stun.cloudflare.com:3478' : '');
  if (url) servers.push({urls:url});
  if (turn && secret) {
    const username = Math.floor(Date.now()/1000 + 3600) + ':' + randomUUID();
    servers.push({urls:turn, username, credential:createHmac('sha1',secret).update(username).digest('base64')});
  }
  return servers;
}

const unavailable = () => Object.assign(Error('WebRTC unavailable'), {status:503});
export async function mediaRequest(desktop, status, root, body) {
  const lease = desktop.verify(body.clientId, body.ticket);
  const {action,id} = body;
  if (action === 'stop') {
    if (lease.media?.id === id) lease.media.stop();
    return {};
  }
  const python = path.join(root,'.data/rtc/bin/python');
  const binary = path.join(root,'.data/SkyrailVideo');
  const permitted = () => {
    if (!lease.gate?.ready || !lease.gate.passwordAuth || desktop.lease !== lease) return false;
    const state = status();
    return state.available && !state.locked;
  };
  if (!existsSync(binary) || !existsSync(python) || !permitted()) throw unavailable();
  if (action === 'config') return {servers:iceServers(root)};
  if (action !== 'offer' || typeof body.offer !== 'string' || body.offer.length > 48000 ||
      !/^[a-z0-9-]{16,64}$/i.test(id) || /m=application/.test(body.offer)) throw unavailable();
  const video = videoSettings(body.video);
  lease.media?.stop();
  const child = spawn(python, ['-I',path.join(root,'packages/media/peer.py'),binary], {
    stdio:['pipe','pipe','ignore'], detached:true, env:{HOME:process.env.HOME,PATH:'/usr/bin:/bin'}
  });
  return new Promise((resolve,reject)=>{
    const timeout = setTimeout(stop,15000);
    const watch = setInterval(()=>{ if (!permitted()) stop(); },1000);
    function stop() {
      if (lease.media?.stop !== stop) return;
      delete lease.media;
      clearTimeout(timeout);
      clearInterval(watch);
      child.stdin.destroy();
      if (child.pid) try { process.kill(-child.pid,'SIGKILL'); } catch {}
      reject(unavailable());
    }
    lease.media = {id,stop};
    child.once('error',stop);
    child.once('exit',stop);
    child.stdin.on('error',stop);
    createInterface({input:child.stdout}).once('line',line=>{
      if (!permitted() || lease.media?.stop !== stop) return stop();
      try {
        const {sdp} = JSON.parse(line);
        clearTimeout(timeout);
        resolve({sdp});
      } catch {stop()}
    });
    child.stdin.write(JSON.stringify({video, offer:body.offer, audio:body.audio===true, servers:iceServers(root)})+'\n');
  });
}
