// Report only the negotiated video path. Never display or persist candidate addresses.
export function videoStats(report, previous) {
  const rows = Array.from(report.values());
  const video = rows.find(s => s.type === "inbound-rtp" && (s.kind ?? s.mediaType) === "video");
  const transport = report.get(video?.transportId) ??
    rows.find(s => s.type === "transport" && s.selectedCandidatePairId);
  const pair = report.get(transport?.selectedCandidatePairId) ??
    rows.find(s => s.type === "candidate-pair" && s.selected === true);
  const types = [pair?.localCandidateId, pair?.remoteCandidateId].map(id => report.get(id)?.candidateType);
  const path = types.includes("relay") ? "TURN" :
    types.every(t => ["host", "srflx", "prflx"].includes(t)) ? "P2P" : "";
  const metrics = [path];
  if (Number.isFinite(pair?.currentRoundTripTime))
    metrics.push("RTT " + Math.round(pair.currentRoundTripTime * 1000) + " ms");
  if (video && previous?.id === video.id && video.timestamp > previous?.timestamp &&
      video.bytesReceived >= previous.bytesReceived) {
    const mbps = (video.bytesReceived - previous.bytesReceived) * 8 / (video.timestamp - previous.timestamp) / 1000;
    metrics.push(mbps.toFixed(1) + " Mbps");
  }
  return {sample: video, label: metrics.filter(Boolean).join(" · ")};
}
