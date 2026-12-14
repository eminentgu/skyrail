import type { VideoProfile } from "./VideoSettings";
import { getLanguage } from "./i18n";
import { videoStats } from "./video-stats.mjs";
import React, {useEffect, useRef} from "react";
import type DesktopRFB from "./desktop-rfb.mjs";

type Props = {
  client: DesktopRFB;
  screen: HTMLDivElement;
  post: (path:string, data:object, signal?:AbortSignal) => Promise<any>;
  clientId:string;
  ticket:string;
  profile:VideoProfile;
  audio:boolean;
  status:(value:string) => void;
};

export function DesktopVideo({client, screen, post, clientId, ticket, audio, profile, status}:Props) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = video.current!;
    const abort = new AbortController();
    const id = crypto.randomUUID();
    const request = (action:string, data:object={}) => post("desktop/media",
      {action, clientId, ticket, id, ...data}, action==="stop" ? undefined : abort.signal);
    let pc:RTCPeerConnection | undefined;
    let active = false, offered = false, last = performance.now(), frames = 0;
    const en = getLanguage() === "en";
    let phase = en ? "Signaling" : "信令";
    let observer:ResizeObserver | undefined;
    const timer = window.setInterval(() => {
      if (performance.now()-last > (active ? 3500 : 22000))
        stop(true, active ? (en ? "Video stalled" : "视频停滞") : phase + (en ? " timeout" : "超时"));
    }, 500);
    function stop(failed=false, reason=phase + (en ? " failed" : "失败")) {
      if (abort.signal.aborted) return;
      abort.abort();
      clearInterval(timer);
      observer?.disconnect();
      pc?.close();
      el.srcObject = null;
      el.style.opacity = "0";
      if (active) client.setVideoActive(false);
      if (offered) void request("stop").catch(()=>{});
      status(failed ? `WebRTC · ${reason} · ${en ? "Using RFB" : "已回退至屏幕共享"}` : "");
    }
    async function start() {
      status("connecting");
      const {servers} = await request("config");
      if (abort.signal.aborted) return;
      const peer = pc = new RTCPeerConnection({iceServers:servers});
      peer.addTransceiver("video",{direction:"recvonly"});
      if (audio) peer.addTransceiver("audio",{direction:"recvonly"});
      const stream = new MediaStream();
      el.srcObject = stream;
      peer.ontrack = e => {
        stream.addTrack(e.track);
        e.track.onended = () => stop(true, en ? "Track ended" : "媒体轨道结束");
      };
      peer.onconnectionstatechange = () => {
        if (["failed","closed","disconnected"].includes(peer.connectionState)) stop(true, en ? "Disconnected" : "连接中断");
      };
      phase = en ? "ICE gathering" : "收集网络地址";
      await peer.setLocalDescription(await peer.createOffer());
      if (abort.signal.aborted) return;
      if (peer.iceGatheringState !== "complete") await new Promise<void>(resolve => {
        const done = () => { if (peer.iceGatheringState==="complete") resolve(); };
        peer.addEventListener("icegatheringstatechange",done);
        abort.signal.addEventListener("abort",()=>resolve());
        done();
      });
      if (abort.signal.aborted) return;
      phase = en ? "Signaling" : "信令";
      offered = true;
      const answer = await request("offer",{audio,video:profile,offer:peer.localDescription!.sdp});
      if (abort.signal.aborted) return;
      await peer.setRemoteDescription({type:"answer",sdp:answer.sdp});
      if (abort.signal.aborted) return;
      phase = en ? "ICE connection" : "网络连接";
      const iceChanged = () => {
        if (["connected","completed"].includes(peer.iceConnectionState))
          phase = en ? "First frame" : "视频首帧";
        if (peer.iceConnectionState === "failed") stop(true, en ? "ICE failed" : "网络连接失败");
      };
      peer.addEventListener("iceconnectionstatechange", iceChanged);
      iceChanged();
      if (abort.signal.aborted) return;
      const canvas = screen.querySelector("canvas")!;
      const place = () => {
        const r = canvas.getBoundingClientRect(), box = screen.getBoundingClientRect();
        if (!r.height || !r.width || Math.abs(r.width/r.height - el.videoWidth/el.videoHeight) > 0.02)
          return stop(true, en ? "Display size mismatch" : "画面比例不符");
        Object.assign(el.style,{left:100*(r.left-box.left)/box.width+"%",top:100*(r.top-box.top)/box.height+"%",
          width:100*r.width/box.width+"%",height:100*r.height/box.height+"%"});
      };
      let sampledAt = 0, presented = 0;
      let sample: RTCInboundRtpStreamStats | undefined;
      let statsPending = false;
      const frame:VideoFrameRequestCallback = (now, metadata) => {
        if (abort.signal.aborted) return;
        last = performance.now();
        if (++frames === 1) {
          place();
          if (abort.signal.aborted) return;
          observer = new ResizeObserver(place);
          observer.observe(canvas);
          observer.observe(screen);
          active = true;
          client.setVideoActive(true);
          el.style.opacity = "1";
          sampledAt = now;
          presented = metadata.presentedFrames;
          status(`WebRTC · ${el.videoWidth}×${el.videoHeight}`);
        } else if (now - sampledAt >= 1000) {
          const fps = Math.round((metadata.presentedFrames - presented) * 1000 / (now - sampledAt));
          const summary = `WebRTC · ${el.videoWidth}×${el.videoHeight} · ${fps} FPS`;
          if (!statsPending) {
            statsPending = true;
            void peer.getStats().then(report => {
              if (abort.signal.aborted) return;
              const result = videoStats(report, sample);
              sample = result.sample;
              status(result.label ? summary + " · " + result.label : summary);
            }).catch(() => {
              if (!abort.signal.aborted) status(summary);
            }).finally(() => { statsPending = false; });
          }
          sampledAt = now;
          presented = metadata.presentedFrames;
        }
        el.requestVideoFrameCallback(frame);
      };
      el.requestVideoFrameCallback(frame);
      try { await el.play(); }
      catch { stop(true, en ? "Playback failed" : "播放失败"); }
    }
    void start().catch(()=>stop(true));
    return () => stop();
  },[client,screen,post,clientId,ticket,audio,profile,status]);
  return <video ref={video} muted={!audio} playsInline style={{opacity:0,position:"absolute",pointerEvents:"none"}}/>;
}
