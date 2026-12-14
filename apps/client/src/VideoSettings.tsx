import React from "react";
import { t as ui } from "./i18n";

const choices = {
  height: [540, 720, 1080, 1440, 2160],
  fps: [15, 30, 60, 90, 120],
  mbps: [0, 2, 3, 5, 8, 12, 16, 24, 32, 48, 64, 80, 100],
};
export type VideoProfile = Record<keyof typeof choices, number>;
const fields = Object.keys(choices) as (keyof VideoProfile)[];
const key = "skyrail.video-profile";

export function loadProfile(): VideoProfile {
  const profile = {height: 720, fps: 30, mbps: 0};
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "{}");
    for (const field of fields)
      if (choices[field].includes(saved?.[field])) profile[field] = saved[field];
  } catch { /* Storage may be unavailable in a private tab. */ }
  return profile;
}

export function VideoSettings({profile, change}: {
  profile: VideoProfile;
  change: (next: VideoProfile) => void;
}) {
  const labels = {height: ui("分辨率上限"), fps: ui("帧率上限"), mbps: ui("目标码率")};
  const format = (field: keyof VideoProfile, n: number) => {
    if (field === "height") return n === 2160 ? "4K UHD" : n + "p";
    if (field === "fps") return n + " FPS";
    return n ? n + " Mbps" : ui("自动");
  };
  return <div className="video-settings">
    {fields.map(field => <label key={field}>
      {labels[field]}
      <select value={profile[field]} onChange={event => {
        const next = {...profile, [field]: Number(event.target.value)};
        change(next);
        try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Keep session preference. */ }
      }}>
        {choices[field].map(n => <option key={n} value={n}>{format(field,n)}</option>)}
      </select>
    </label>)}
  </div>;
}
