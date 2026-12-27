import { sessions } from "./sessions.mjs";
import { createRadio } from "./radio.mjs";

// The three recordings are only present in the web edition. Keep them
// available by choice without starting a network stream on the first click.
const recordings =
  typeof IMPACTS === "undefined"
    ? []
    : [
        ["George Street Shuffle", "george", "USUAN1300035"],
        ["Night on the Docks - Sax", "docks", "USUAN1100137"],
        ["Jazz Brunch", "brunch", "USUAN1700074"],
      ];
export function setupMusic(unlock, fill) {
  const $ = (s) => document.querySelector(s);
  const web = recordings.length > 0;
  const master = $("#volume");
  if (web) {
    const row = master.parentElement;
    row.firstChild.textContent = "音效";
    row.insertAdjacentHTML(
      "afterend",
      `<label class="row">音乐<input type="range" id="musicLevel" min="0" max="100"></label>
       <section id="jazz"><div><button id="muteMusic"></button><span id="song"><span id="trackName"></span><select id="trackList" aria-label="球房曲库" title="选择曲目"></select></span><button id="nextSong" title="下一首 · Shift 点击上一首">下一首</button></div></section>`,
    );
  }
  const pick = $("#trackList"),
    slider = web ? $("#musicLevel") : master,
    toggle = $("#muteMusic");
  function group(title, tracks, first) {
    const section = document.createElement("optgroup");
    section.label = title;
    tracks.forEach(([name], i) =>
      section.append(new Option(name, String(first + i))),
    );
    pick.append(section);
  }
  if (web) {
    group("余烬现场 · 24 首", sessions, 0);
    group("原版录音", recordings, sessions.length);
    $("#pausemenu").insertAdjacentHTML(
      "beforeend",
      '<button id="creditsOpen">制作人员</button>',
    );
    document.body.insertAdjacentHTML(
      "beforeend",
      `<dialog id="credits" aria-labelledby="creditsHeading">
        <h2 id="creditsHeading">音乐制作</h2>
        <p>Kevin MacLeod · incompetech.com</p>
        ${recordings.map(([title, , id]) => `<a target="_blank" rel="noopener" href="https://incompetech.com/music/royalty-free/index.html?isrc=${id}">${title}</a>`).join("")}
        <p>原曲 · 游戏内动态音量</p>
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">Creative Commons Attribution 4.0</a>
        <form method="dialog"><button>返回设置</button></form>
      </dialog>`,
    );
    $("#creditsOpen").onclick = () => $("#credits").showModal();
  }
  const player = recordings.length ? new Audio() : null;
  const saved = Number(localStorage.songIndex);
  let idx =
    Number.isInteger(saved) && saved >= 0 && saved < sessions.length + recordings.length ? saved : 0;
  let muted = localStorage.musicMuted === "1",
    gain,
    envelope,
    ctx,
    radio,
    failures = 0;
  if (web) slider.value = localStorage.musicLevel ?? 26;
  function show() {
    if (web) {
      fill(slider);
      toggle.textContent = muted ? "开启" : "静音";
      toggle.setAttribute("aria-pressed", String(muted));
      pick.value = String(idx);
      $("#trackName").textContent = pick.selectedOptions[0].textContent;
    }
    if (gain)
      gain.gain.setTargetAtTime(
        muted
          ? 0
          : (+slider.value / 100) * (web ? (idx < sessions.length ? 0.86 : 0.42) : 0.344),
        ctx.currentTime,
        0.06,
      );
  }
  function play() {
    if (!ctx) return;
    if (muted || !+slider.value || document.hidden) {
      radio.pause();
      player?.pause();
      return;
    }
    if (idx < sessions.length) {
      player?.pause();
      radio.play(idx);
    } else {
      radio.stop();
      const src = "/music/" + recordings[idx - sessions.length][1] + ".mp3";
      if (player.getAttribute("src") !== src) player.src = src;
      player.play().catch((e) => {
        if (e.name === "NotAllowedError") pick.title = "请再次点击播放";
      });
    }
  }
  function select(value, user = false) {
    if (user) {
      unlock();
      muted = false;
      localStorage.musicMuted = "0";
    }
    idx = value;
    localStorage.songIndex = String(idx);
    show();
    play();
  }
  function step(direction = 1, user = false) {
    const base = idx < sessions.length ? 0 : sessions.length;
    const length = base ? recordings.length : sessions.length;
    select(base + ((idx - base + direction + length) % length), user);
  }
  if (player) {
    player.preload = "none";
    player.onended = () => {
      if (idx >= sessions.length) step();
    };
    player.onplaying = () => {
      failures = 0;
    };
    player.onerror = () => {
      if (idx < sessions.length) return;
      if (++failures < recordings.length) step();
      else {
        failures = 0;
        select(0);
      }
    };
  }
  function toggleMusic() {
    muted = !muted;
    localStorage.musicMuted = muted ? "1" : "0";
    if (!muted) unlock();
    show();
    play();
  }
  if (web) {
    toggle.onclick = toggleMusic;
    slider.oninput = () => {
      muted = false;
      localStorage.musicMuted = "0";
      localStorage.musicLevel = slider.value;
      show();
      play();
    };
    pick.onchange = () => select(+pick.value, true);
    $("#nextSong").onclick = (e) => step(e.shiftKey ? -1 : 1, true);
  } else {
    // The offline edition retains its original single master volume.
    master.addEventListener("input", () => { show(); play(); });
    document.addEventListener("keydown", (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      if (e.code === "KeyM") toggleMusic();
      if (e.code === "KeyN") step(e.shiftKey ? -1 : 1, true);
    });
  }
  document.addEventListener("visibilitychange", play);
  function begin(event) {
    if (event.code === "KeyP" || event.code === "F3") return;
    document.removeEventListener("pointerdown", begin, true);
    document.removeEventListener("keydown", begin, true);
    unlock();
  }
  document.addEventListener("pointerdown", begin, true);
  document.addEventListener("keydown", begin, true);
  show();
  return {
    attach(ac) {
      ctx = ac;
      gain = ac.createGain();
      envelope = ac.createGain();
      gain.gain.value = 0;
      gain.connect(envelope).connect(ac.destination);
      if (player) ac.createMediaElementSource(player).connect(gain);
      radio = createRadio(ac, gain, () => step());
      show();
      play();
    },
    duck() {
      if (!ctx) return;
      const t = ctx.currentTime;
      envelope.gain.cancelScheduledValues(t);
      envelope.gain.setTargetAtTime(0.48, t, 0.026);
      envelope.gain.setTargetAtTime(1, t + 1.25, 0.45);
    },
  };
}
