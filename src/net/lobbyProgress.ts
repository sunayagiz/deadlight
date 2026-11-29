/**
 * #35 lobby: the PROGRESS screen (profile · challenges · achievements · armory ·
 * style), the level strip on the main menu, and the save-transfer box. Plain DOM,
 * like the rest of the lobby; everything reads / writes the progression store.
 */
import { ACHIEVEMENTS } from '../game/progress/achievements';
import { challengeText } from '../game/progress/challenges';
import { MASTERY_NAME, MASTERY_TINT, STYLE, levelFromXp, masteryNext, masteryTier, styleItem, styleOwned, type StyleSlot } from '../game/progress/levels';
import { exportCode, importCode, loadProgress, mergeProgress, rollChallenges, saveProgress, todaysChallenges } from '../game/progress/store';
import { causeLabel, loadRuns, roomLabel, runInsights } from '../game/progress/runlog';
import { DIFFICULTY } from '../config';
import { WEAPONS } from '../sim/weapons';

export const PROGRESS_CSS = `
#lobby .lvl{display:flex;align-items:center;gap:10px;margin:-6px 0 14px;font-size:13px;letter-spacing:2px;color:#cfd6de}
#lobby .lvl b{color:#ffc46a;font-size:15px}
#lobby .xpbar{flex:1;height:7px;border-radius:4px;background:rgba(255,255,255,.08);overflow:hidden}
#lobby .xpbar i{display:block;height:100%;background:linear-gradient(90deg,#e7902c,#ffd27a)}
#lobby .tabs{display:flex;gap:6px;margin:0 0 12px;flex-wrap:wrap}
#lobby .tabs button{flex:1 1 calc(33.3% - 6px);min-width:0;padding:8px 4px;margin:0;font-size:12px;letter-spacing:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#lobby .tabs button.on{border-color:rgba(255,190,110,.75);color:#ffc46a}
#lobby .row{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 10px;margin:5px 0;background:rgba(12,16,23,.7);border:1px solid rgba(255,255,255,.07);border-radius:10px;text-align:left;font-size:14px}
#lobby .row .n{color:#f3eee6;font-weight:700;letter-spacing:1px}
#lobby .row .d{color:#8f99a8;font-size:12px;margin-top:2px}
#lobby .row .v{color:#ffc46a;white-space:nowrap}
#lobby .row.off{opacity:.45}
#lobby .row.done .v{color:#7dffa0}
#lobby .pbar{height:5px;border-radius:3px;background:rgba(255,255,255,.08);margin-top:6px;overflow:hidden}
#lobby .pbar i{display:block;height:100%;background:#ffc46a}
#lobby .row.done .pbar i{background:#7dffa0}
#lobby .list{max-height:52vh;overflow-y:auto;-webkit-overflow-scrolling:touch;margin:0 -4px;padding:0 4px}
#lobby .chips{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 12px}
#lobby .chips button{width:auto;flex:0 0 auto;margin:0;padding:7px 10px;font-size:12px;letter-spacing:1px}
#lobby .chips button.on{border-color:rgba(255,190,110,.8);color:#ffc46a}
#lobby .chips button.lock{opacity:.4}
#lobby .slot{color:#8f99a8;font-size:12px;letter-spacing:3px;text-align:left;margin:8px 2px 0}
#lobby textarea{width:100%;box-sizing:border-box;min-height:70px;background:rgba(4,6,9,.8);border:1px solid rgba(255,255,255,.14);border-radius:10px;color:#cfd6de;font-family:Menlo,monospace;font-size:11px;padding:8px;-webkit-user-select:text;user-select:text}
@media (max-height:560px) and (orientation:landscape){#lobby .list{max-height:44vh}}
`;

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const hex = (n: number): string => '#' + n.toString(16).padStart(6, '0');

/** The level strip under the title on the main menu. */
export function levelStrip(): string {
  const p = loadProgress();
  const L = levelFromXp(p.xp);
  const pct = L.need > 0 ? Math.round((L.into / L.need) * 100) : 100;
  return `<div class="lvl"><span>LV <b>${L.level}</b></span><span>${esc(styleItem('title', p.style.title).name)}</span><span class="xpbar"><i style="width:${pct}%"></i></span></div>`;
}

type Tab = 'profile' | 'challenges' | 'achievements' | 'armory' | 'style' | 'runs';

/** Render the PROGRESS screen into the lobby root; `back` returns to the menu. */
export function progressFlow(root: HTMLElement, back: () => void, tab: Tab = 'profile'): void {
  const p = rollChallenges(loadProgress(), new Date());
  saveProgress(p);
  const L = levelFromXp(p.xp);
  const tabs: [Tab, string][] = [['profile', 'PROFILE'], ['challenges', 'CHALLENGES'], ['achievements', 'AWARDS'], ['armory', 'ARMORY'], ['style', 'STYLE'], ['runs', 'RUNS']];
  let body = '';
  if (tab === 'profile') {
    const l = p.life;
    const bests = Object.entries(p.best)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([k, w]) => {
        const [mode, diff] = k.split(':');
        return `<div class="row"><span class="n">${mode === 'endless' ? 'SURVIVE' : mode === 'extraction' ? 'EXTRACT' : 'DEFEND'} · ${DIFFICULTY[diff as keyof typeof DIFFICULTY]?.label ?? diff}</span><span class="v">WAVE ${w}</span></div>`;
      })
      .join('');
    const stat = (n: string, v: number | string) => `<div class="row"><span class="n">${n}</span><span class="v">${typeof v === 'number' ? v.toLocaleString('en-US') : v}</span></div>`;
    body = `<div class="row"><span><div class="n">LEVEL ${L.level}</div><div class="d">${L.need ? `${L.into.toLocaleString('en-US')} / ${L.need.toLocaleString('en-US')} XP to ${L.level + 1}` : 'MAX LEVEL'}</div></span><span class="v">${p.xp.toLocaleString('en-US')} XP</span></div>
      <div class="list">${stat('RUNS', l.runs)}${stat('KILLS', l.kills)}${stat('HEADSHOTS', l.crits)}${stat('BOSSES', Object.values(l.bossKills).reduce((s, n) => s + n, 0))}${stat('REVIVES', l.revives)}${stat('BEST WAVE', l.bestWave)}${stat('WINS', l.wins)}${bests}</div>`;
  } else if (tab === 'challenges') {
    const sets = todaysChallenges(new Date());
    const rows = (defs: typeof sets.daily, bucket: typeof p.daily, label: string) =>
      `<div class="slot">${label}</div>` +
      defs
        .map((c) => {
          const have = Math.min(c.goal, bucket.prog[c.id] ?? 0);
          const done = bucket.done.includes(c.id);
          return `<div class="row${done ? ' done' : ''}"><span style="flex:1"><div class="n">${esc(challengeText(c))}</div><div class="pbar"><i style="width:${Math.round((have / c.goal) * 100)}%"></i></div></span><span class="v">${done ? '✓' : `${have.toLocaleString('en-US')}/${c.goal.toLocaleString('en-US')}`}</span></div>`;
        })
        .join('');
    body = `<div class="list">${rows(sets.daily, p.daily, 'DAILY · 400 XP EACH · NEW SET AT MIDNIGHT')}${rows(sets.weekly, p.weekly, 'WEEKLY · 1,500 XP EACH · NEW SET EVERY MONDAY')}</div>`;
  } else if (tab === 'achievements') {
    const got = ACHIEVEMENTS.filter((a) => p.ach[a.id]).length;
    body = `<div class="slot">${got} / ${ACHIEVEMENTS.length} UNLOCKED</div><div class="list">${ACHIEVEMENTS.map(
      (a) => `<div class="row${p.ach[a.id] ? ' done' : ' off'}"><span><div class="n">${p.ach[a.id] ? '★' : '☆'} ${esc(a.name)}</div><div class="d">${esc(a.desc)}</div></span></div>`,
    ).join('')}</div>`;
  } else if (tab === 'runs') {
    // #45 the run log: the last 10 runs and what keeps ending them
    const runs = loadRuns();
    const ins = runInsights(runs);
    const mapName = (m: string): string => (m === 'metro' ? 'METRO' : 'FACILITY');
    const ago = (iso: string): string => {
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    };
    const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const head = runs.length
      ? `<div class="slot">BEST WAVE ${ins.bestWave} · AVERAGE ${ins.avgWave}${ins.deadliest ? ` · DEADLIEST: ${esc(causeLabel(ins.deadliest.by).replace(/^AN? /, ''))} (${ins.deadliest.n})` : ''}${ins.room ? ` · WORST ROOM: ${esc(roomLabel(ins.room.room).replace(/^THE /, ''))}` : ''}</div>`
      : `<div class="slot">NO RUNS YET — GO DIE SOMEWHERE</div>`;
    body = `${head}<div class="list">${runs
      .slice(0, 10)
      .map(
        (r) =>
          `<div class="row${r.won ? ' done' : ''}"><span><div class="n">${r.won ? 'ESCAPED' : `WAVE ${r.wave}`} · ${mapName(r.map)}${r.coop ? ' · CO-OP' : ''}</div><div class="d">${r.won ? 'made it out alive' : `${esc(causeLabel(r.by))} in ${esc(roomLabel(r.room))}`} · ${r.kills} kills · ${mmss(r.secs)} · ${esc(r.diff.toUpperCase())}</div></span><span class="v">${esc(ago(r.at))}</span></div>`,
      )
      .join('')}</div>`;
  } else if (tab === 'armory') {
    const ids = [...Object.keys(WEAPONS), 'frag', 'molotov', 'lure'];
    body = `<div class="slot">KILLS UNLOCK BRONZE · SILVER · GOLD · CRIMSON · VOID CAMOS</div><div class="list">${ids
      .map((id) => {
        const k = p.wk[id] ?? 0;
        const t = masteryTier(k);
        const [have, need] = masteryNext(k);
        const name = id in WEAPONS ? WEAPONS[id as keyof typeof WEAPONS].name : id.toUpperCase();
        return `<div class="row${t === 5 ? ' done' : ''}"><span style="flex:1"><div class="n" style="color:${t ? hex(MASTERY_TINT[t]) : '#f3eee6'}">${esc(name.toUpperCase())}${t ? ` · ${MASTERY_NAME[t]}` : ''}</div><div class="pbar"><i style="width:${need ? Math.round((have / need) * 100) : 100}%"></i></div></span><span class="v">${need ? `${have}/${need}` : 'MAX'}</span></div>`;
      })
      .join('')}</div>`;
  } else {
    const slots: [StyleSlot, string][] = [['title', 'TITLE'], ['tracer', 'TRACERS'], ['light', 'FLASHLIGHT'], ['outfit', 'OUTFIT']];
    body = `<div class="list">${slots
      .map(([slot, label]) => {
        const chips = STYLE.filter((s) => s.slot === slot)
          .map((s) => {
            const own = styleOwned(s, L.level, p.ach);
            const on = p.style[slot] === s.id;
            const need = s.ach ? `★ ${ACHIEVEMENTS.find((a) => a.id === s.ach)?.name ?? s.ach}` : `LV ${s.level}`;
            const dot = s.color && slot !== 'title' ? `<span style="color:${hex(s.color)}">●</span> ` : '';
            return `<button data-slot="${slot}" data-id="${s.id}" class="${on ? 'on' : ''}${own ? '' : ' lock'}" ${own ? '' : 'disabled'}>${dot}${esc(s.name)}${own ? '' : ` · ${esc(need)}`}</button>`;
          })
          .join('');
        return `<div class="slot">${label}</div><div class="chips">${chips}</div>`;
      })
      .join('')}</div>`;
  }
  root.innerHTML = `<div class="box"><h1 style="font-size:24px;margin-bottom:14px">PROGRESS</h1>${levelStrip()}
    <div class="tabs">${tabs.map(([t, n]) => `<button data-tab="${t}" class="${t === tab ? 'on' : ''}">${n}</button>`).join('')}</div>
    ${body}
    <button class="ghost" id="back" style="margin-top:12px">← back</button></div>`;
  root.querySelector('#back')!.addEventListener('click', back);
  root.querySelectorAll<HTMLButtonElement>('button[data-tab]').forEach((b) => b.addEventListener('click', () => progressFlow(root, back, b.dataset.tab as Tab)));
  root.querySelectorAll<HTMLButtonElement>('button[data-slot]').forEach((b) =>
    b.addEventListener('click', () => {
      const q = loadProgress();
      q.style[b.dataset.slot as StyleSlot] = b.dataset.id!;
      saveProgress(q);
      progressFlow(root, back, 'style');
    }),
  );
}

/** Settings block: copy your save as a code / paste one from another device (merged, nothing lost). */
export function transferHtml(): string {
  return `<div class="set col"><div class="srow"><span class="sname">Save transfer</span></div>
    <div class="d" style="color:#8f99a8;font-size:12px;text-align:left">Copy the code here, paste it on your other device (or the web game). Both saves are merged — nothing is lost.</div>
    <div class="srow"><button id="xcopy">⧉ COPY CODE</button><button id="xpaste">⇲ PASTE CODE</button></div>
    <textarea id="xcode" placeholder="paste a DL1. code here" style="display:none"></textarea>
    <button id="xapply" style="display:none">APPLY</button>
    <div class="msg" id="xmsg" style="min-height:0"></div></div>`;
}

/** Wire the transfer block. `getProfile` / `setProfile` handle the meta profile (loadouts + currency). */
export function wireTransfer(root: HTMLElement, getProfile: () => unknown, setProfile: (p: unknown) => void): void {
  const msg = root.querySelector('#xmsg') as HTMLElement;
  const box = root.querySelector('#xcode') as HTMLTextAreaElement;
  const apply = root.querySelector('#xapply') as HTMLButtonElement;
  root.querySelector('#xcopy')?.addEventListener('click', () => {
    const code = exportCode(loadProgress(), getProfile());
    box.style.display = 'block';
    box.value = code;
    box.select();
    void navigator.clipboard?.writeText(code).then(
      () => (msg.textContent = 'code copied — paste it on the other device'),
      () => (msg.textContent = 'select the code above and copy it'),
    );
  });
  root.querySelector('#xpaste')?.addEventListener('click', async () => {
    box.style.display = 'block';
    apply.style.display = 'block';
    box.value = '';
    try {
      const t = await navigator.clipboard?.readText();
      if (t && t.startsWith('DL1.')) box.value = t;
    } catch {
      /* clipboard read not allowed: paste by hand */
    }
    box.focus();
  });
  apply.addEventListener('click', () => {
    const got = importCode(box.value);
    if (!got) {
      msg.textContent = 'that code is not valid — copy it again';
      return;
    }
    saveProgress(mergeProgress(loadProgress(), got.p));
    if (got.profile) setProfile(got.profile);
    msg.textContent = 'save merged ✓';
    apply.style.display = 'none';
  });
}
