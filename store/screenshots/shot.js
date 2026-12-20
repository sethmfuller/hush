const scene = new URLSearchParams(location.search).get('scene');
const people = (color, y) => `
  <div class="person" style="left:250px;width:90px"><b style="width:54px;height:54px;background:${color};margin-bottom:-6px"></b><s style="width:90px;height:${y}px;background:${color}"></s></div>
  <div class="person" style="left:380px;width:84px"><b style="width:52px;height:52px;background:${color};margin-bottom:-6px"></b><s style="width:84px;height:${y - 20}px;background:${color}"></s></div>`;
const scenes = {
  1: { h: 'Mutes the words you choose', lead: 'On Prime Video and YouTube, Hush reads the subtitles to mute each word right on time, and blanks it in the captions too.',
    video: `<div style="position:absolute;inset:0;background:linear-gradient(180deg,#f4a95e 0%,#d4607a 38%,#3a2a5a 70%,#1b1730 100%)"></div>
      <div style="position:absolute;left:-60px;right:-60px;bottom:-120px;height:240px;border-radius:50%;background:#1d1830"></div>${people('#16132a', 150)}
      <div class="cap">Oh ___, did you miss the last train again?</div><div class="bar"><i style="width:38%"></i></div>` },
  2: { h: 'Works on any site with sound', lead: 'Elsewhere, Hush plays the audio 1.5 seconds behind and listens for your words first. Speech is recognized on your computer, so audio never leaves it.',
    video: `<div style="position:absolute;inset:0;background:radial-gradient(ellipse 360px 220px at 65% 25%,#3a5a7a 0%,#1d2f48 60%,#0f1626 100%)"></div>
      <div style="position:absolute;left:80px;top:150px;width:90px;height:170px;border-radius:4px;background:rgba(120,150,190,.25)"></div>
      <div style="position:absolute;left:520px;top:120px;width:120px;height:200px;border-radius:4px;background:rgba(190,190,180,.35)"></div>${people('#0b1120', 160)}
      <div class="badge">1.5 s behind, nothing sent anywhere</div><div class="bar"><i style="width:61%"></i></div>` },
  3: { h: 'Mute spoilers until you catch up', lead: 'Add team names, characters or phrases like "who wins", and turn them off when you are ready.',
    video: `<div style="position:absolute;inset:0;background:repeating-linear-gradient(90deg,#1c2d58 0 22px,#253a6a 22px 44px);height:150px"></div>
      <div style="position:absolute;left:0;right:0;top:150px;height:30px;background:#16306a"></div>
      <div style="position:absolute;left:0;right:0;top:180px;bottom:0;background:linear-gradient(180deg,#2a8a40,#1d6a33)"></div>
      <div style="position:absolute;left:0;right:0;top:214px;height:3px;background:rgba(255,255,255,.45)"></div>
      <div style="position:absolute;left:330px;top:214px;bottom:0;width:3px;background:rgba(255,255,255,.45)"></div>
      <div class="cap">And with that, the ___ take the title!</div><div class="bar"><i style="width:83%"></i></div>` },
  4: { h: 'Your list, your rules', lead: 'Hush starts with a strict built-in list. Remove what you don\u2019t mind, add your own words or phrases, and use * as a wildcard.',
    video: `<div style="position:absolute;inset:0;background:linear-gradient(160deg,#2b4a3a 0%,#1a2e2a 55%,#0f1a1c 100%)"></div>
      <div style="position:absolute;left:470px;top:70px;width:150px;height:110px;border-radius:50%;background:rgba(240,220,150,.25)"></div>${people('#0c1614', 170)}
      <div class="cap">Well, ___ it, I forgot the tickets.</div><div class="bar"><i style="width:22%"></i></div>` },
  5: { h: 'Private by design', lead: 'Speech is recognized inside the extension, on your computer. Audio is never recorded, stored or sent anywhere.',
    video: `<div style="position:absolute;inset:0;background:linear-gradient(180deg,#18323a 0%,#0f1d22 100%)"></div>
      <ul class="checks"><li>Runs on your computer</li><li>No servers, accounts or analytics</li><li>No ads, free and open source</li><li>Audio never leaves your device</li></ul>` },
};
const s = scenes[scene];
document.getElementById('h').textContent = s.h;
document.getElementById('lead').textContent = s.lead;
document.getElementById('video').innerHTML = s.video;
// Size the popup to its content and centre it beside the video, like the real one.
window.fitPopup = () => {
  const f = document.getElementById('frame');
  const h = f.contentDocument.documentElement.scrollHeight;
  f.style.height = `${h}px`;
  const box = document.getElementById('popup');
  box.style.top = `${Math.max(16, Math.round(400 - (h + 2) / 2))}px`;
  return h;
};
