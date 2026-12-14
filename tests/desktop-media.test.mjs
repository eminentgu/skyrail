import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {DesktopConsole} from "../packages/macos/desktop.mjs";
import {mediaRequest, videoSettings} from "../packages/media/index.mjs";

test("media requires authenticated screen sharing and an unlocked lease, and dies on replacement",async t=>{
  const root=await mkdtemp(path.join(tmpdir(),"desktop-media-"));
  const desktop=new DesktopConsole({now:()=>0});
  t.after(async()=>{desktop.close();await rm(root,{recursive:true,force:true})});
  await mkdir(path.join(root,".data/rtc/bin"),{recursive:true});
  await writeFile(path.join(root,".data/SkyrailVideo"),"");
  await writeFile(path.join(root,".data/rtc/bin/python"),'#!/bin/sh\nread request\necho \'{"sdp":"fixture"}\'\nexec sleep 8\n',{mode:0o700});
  const gate={ready:false,passwordAuth:false,destroy(){}};
  const lease=desktop.lease={gate,clientId:"viewer",ticket:"valid",absolute:1,expires:1};
  let locked=false;
  const req=(options={})=>mediaRequest(desktop,()=>({available:true,locked}),root,
    {clientId:"viewer",ticket:"valid",action:"config",...options});
  await assert.rejects(req({ticket:"wrong"}),{status:409});
  await assert.rejects(req(),{status:503});
  gate.ready=true;
  await assert.rejects(req(),{status:503});
  gate.passwordAuth=true;
  locked=true;
  await assert.rejects(req(),{status:503});
  locked=false;
  const old={...process.env};
  t.after(()=>{
    for(const key of ["SKYRAIL_TURN_URL","SKYRAIL_TURN_SECRET","SKYRAIL_STUN_URL"])
      if(old[key]===undefined)delete process.env[key];else process.env[key]=old[key];
  });
  for(const key of ["SKYRAIL_TURN_URL","SKYRAIL_TURN_SECRET","SKYRAIL_STUN_URL"]) delete process.env[key];
  assert.deepEqual((await req()).servers,[]);
  await writeFile(path.join(root,'.data/cloudflare-stun'),"");
  assert.deepEqual((await req()).servers,[{urls:"stun:stun.cloudflare.com:3478"}]);
  process.env.SKYRAIL_STUN_URL="";
  assert.deepEqual((await req()).servers,[]);
  process.env.SKYRAIL_STUN_URL="stun:fixture.invalid";
  process.env.SKYRAIL_TURN_URL="turn:fixture.invalid";
  process.env.SKYRAIL_TURN_SECRET="fixture-private";
  const {servers}=await req();
  assert.equal(servers.length,2);
  assert.equal(servers[0].urls,"stun:fixture.invalid");
  assert.ok(servers[1].credential);
  assert.notEqual(servers[1].username,(await req()).servers[1].username);
  assert.ok(!JSON.stringify(servers).includes("fixture-private"));
  const offer={action:"offer",id:"aaaaaaaaaaaaaaaa",offer:"m=video"};
  await assert.rejects(req({...offer,offer:"m=application"}),{status:503});
  assert.equal((await req(offer)).sdp,"fixture");
  await req({...offer,action:"stop",id:"bbbbbbbbbbbbbbbb"});
  assert.equal(lease.media.id,offer.id);
  locked=true;
  await new Promise(resolve=>setTimeout(resolve,1200));
  assert.equal(lease.media,undefined);
  locked=false;
  await req(offer);
  desktop.release();
  assert.equal(lease.media,undefined);
});

test("desktop video allows independent resolution, frame rate and bitrate caps",()=>{
  assert.deepEqual(videoSettings(),{height:720,fps:30,mbps:3});
  assert.deepEqual(videoSettings({height:2160,fps:120}),{height:2160,fps:120,mbps:48});
  for(const height of [540,720,1080,1440,2160])for(const fps of [15,30,60,90,120]){
    const selected={height,fps,mbps:16};
    assert.deepEqual(videoSettings(selected),selected);
  }
  for(const invalid of [null,[],{height:4320},{fps:240},{fps:'120'},{mbps:101},{mbps:-1},{mbps:0.5}])
    assert.throws(()=>videoSettings(invalid),{status:400});
});

import {videoStats} from "../apps/client/src/video-stats.mjs";

test("video metrics use the selected ICE pair and handle missing stats or counter resets",()=>{
  const report = new Map([
    ["transport",{type:"transport",selectedCandidatePairId:"selected"}],
    ["unused",{type:"candidate-pair",state:"succeeded",localCandidateId:"relay"}],
    ["selected",{type:"candidate-pair",localCandidateId:"local",remoteCandidateId:"remote",currentRoundTripTime:0.032}],
    ["local",{candidateType:"host"}],["remote",{candidateType:"srflx"}],
    ["video",{type:"inbound-rtp",kind:"video",transportId:"transport",timestamp:2000,id:"v",bytesReceived:1100000}]
  ]);
  const prev={timestamp:1000,id:"v",bytesReceived:100000};
  assert.equal(videoStats(report,prev).label,"P2P · RTT 32 ms · 8.0 Mbps");
  report.get("remote").candidateType="relay";
  assert.equal(videoStats(report,{...prev,bytesReceived:2000000}).label,"TURN · RTT 32 ms");
  report.delete("remote");
  assert.equal(videoStats(report).label,"RTT 32 ms");
  assert.equal(videoStats(new Map()).label,"");
});
