import { icon } from '../core/icons.js';
import { esc, h, toast, confirmSheet, openSheet } from '../core/ui.js';
import * as store from '../core/store.js';
import * as notify from '../core/notify.js';
import { BOOKS } from '../data/books.js';
import { hasLLM, lookupEntry } from '../core/ai.js';
import { speechSupported } from '../core/speech.js';
import { sensHint } from '../core/sens.js';
import { searchButtonHTML, bindSearchButton } from './search.js';
import { themeButtonHTML, setDarkMode, applyTheme } from '../core/theme.js';

export function createMeView({ onGoReview, onNotifyChange } = {}) {
  const el = h('<div class="screen"></div>');
  let notifState = { display: 'prompt', native: false };
  // 异步读取真实通知权限（原生插件需要 await）
  notify.status().then((st) => { notifState = st; if (el.isConnected) render(); });

  function render() {
    const st = store.getState();
    const s = st.settings;
    const cur = ['green', 'blue', 'gray'].includes(s.palette) ? s.palette : 'green';
    /* 背词模式：上下刷词（停留时长自动判定）/ 选择模式（必须点三档，不看时间） */
    const recall = store.recallMode();
    const stats = store.stats();
    const book = store.currentBook();
    const progress = store.bookProgress();
    /* 闯关设置与汇总：与闯关页读同一份 settings / challengeState */
    const challenge = store.challengeSummary();
    const chSet = store.challengeSettings();
    const notifOn = notifState.display === 'granted';
    const notifPerm = notifState.display;
    const notifHint = notifState.native
      ? (notifOn ? '已授权，App 关闭时也能按设定时间提醒' : '开启后，App 关闭时也能收到每日复习提醒')
      : (notifOn ? '网页环境，仅在前台时提醒' : '未开启，目前只有应用内提醒条');

    el.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div><h1>我的</h1><p class="sub">${st.demo ? '示例数据 · 可随时清空' : '所有数据保存在本机'}</p></div>
        <div class="row" style="gap:6px">
          ${themeButtonHTML()}
          ${searchButtonHTML()}
          <button class="icon-btn" data-export aria-label="导出">${icon('download', 18)}</button>
        </div>
      </div>

      <section class="review-hero" style="background:var(--surface);color:var(--ink);border:1px solid var(--line);box-shadow:var(--shadow-sm)">
        <div class="row between" style="position:relative;z-index:1">
          <div>
            <div class="k" style="color:var(--muted)">连续打卡</div>
            <div class="big" style="color:var(--ink);font-size:38px">${stats.streak}<small style="color:var(--muted)">天</small></div>
          </div>
          <div class="row" style="gap:18px;text-align:right">
            <div><b style="font-size:19px;display:block">${stats.totalLearned}</b><span class="tiny muted">累计学词</span></div>
            <div><b style="font-size:19px;display:block">${stats.favCount}</b><span class="tiny muted">收藏</span></div>
          </div>
        </div>
        <div class="desc" style="color:var(--muted);margin-top:8px;position:relative;z-index:1">
          今日新学 ${stats.today.learn} · 复习 ${stats.today.review} · 待复习 ${stats.dueCount}
        </div>
        <div class="desc" style="color:var(--muted);margin-top:4px;position:relative;z-index:1">
          闯关 ${challenge.total} ★ / ${challenge.maxStars} · ${esc(challenge.title.name)} · 星币 ✦ ${challenge.coins}
        </div>
      </section>

      <div class="section-title">外观与主题</div>
      <div class="card" style="padding:4px 16px">
        <div class="setting col">
          <div class="lbl">
            <b>日间 / 夜间模式</b>
            <span>${s.dark ? '当前为夜间深色模式，低眩光更护眼' : '当前为日间清透纸感模式，顶部太阳/月亮图标也可随时一键切换'}</span>
          </div>
          <div class="segmented" role="radiogroup" aria-label="外观模式" style="margin:10px 0 2px">
            <button class="${!s.dark ? 'on' : ''}" data-theme-mode="light" role="radio" aria-checked="${!s.dark}">${icon('sun', 14)} 日间</button>
            <button class="${s.dark ? 'on' : ''}" data-theme-mode="dark" role="radio" aria-checked="${!!s.dark}">${icon('moon', 14)} 夜间</button>
          </div>
        </div>
        <div class="setting palette-setting">
          <div class="lbl"><b>颜色系统</b><span>绿 / 蓝 / 灰，随你喜欢</span></div>
          <div class="palette-row" role="radiogroup" aria-label="颜色系统">
            <button class="palette-opt${cur === 'green' ? ' on' : ''}" data-palette-opt="green" role="radio" aria-checked="${cur === 'green'}">
              <i style="background:#1E8A5F"></i><span>绿</span>
            </button>
            <button class="palette-opt${cur === 'blue' ? ' on' : ''}" data-palette-opt="blue" role="radio" aria-checked="${cur === 'blue'}">
              <i style="background:#23689E"></i><span>蓝</span>
            </button>
            <button class="palette-opt${cur === 'gray' ? ' on' : ''}" data-palette-opt="gray" role="radio" aria-checked="${cur === 'gray'}">
              <i style="background:#4A5551"></i><span>灰</span>
            </button>
          </div>
        </div>
      </div>

      <div class="section-title">当前词书</div>
      <button class="book-card on" data-book>
        <span class="cover" style="background:${book.color}">${esc(book.short)}</span>
        <span class="info">
          <b>${esc(book.name)}</b>
          <span>${esc(book.subtitle)} · ${progress.total} 词 · 已学 ${progress.learned}</span>
          <span class="prog"><i style="width:${Math.round(progress.pct * 100)}%"></i></span>
        </span>
        <span class="chev" style="color:var(--line-strong)">${icon('chevronRight', 16)}</span>
      </button>

      <div class="section-title">学习设置</div>
      <div class="card" style="padding:4px 16px">
        <div class="setting col">
          <div class="lbl">
            <b>背词模式</b>
            <span>${recall === 'choose' ? '选择模式：必须点三档，不看时间' : '上下刷词：按停留时长自动判定'}</span>
          </div>
          <div class="segmented" role="radiogroup" aria-label="背词模式" style="margin:10px 0 2px">
            <button class="${recall === 'swipe' ? 'on' : ''}" data-recall="swipe" role="radio" aria-checked="${recall === 'swipe'}">上下刷词</button>
            <button class="${recall === 'choose' ? 'on' : ''}" data-recall="choose" role="radio" aria-checked="${recall === 'choose'}">选择模式</button>
          </div>
        </div>
        <div class="setting">
          <div class="lbl"><b>弹性计划</b><span>不设每日配额，随时开始、随时停下</span></div>
          <button class="switch ${s.flexible ? 'on' : ''}" data-switch="flexible" aria-label="弹性计划"></button>
        </div>
        <div class="setting">
          <div class="lbl"><b>${s.flexible ? '每组新词' : '每日新词'}</b><span>${s.flexible ? '一组刷完可以停，也可以再来一组' : '超过这个量，学习页会提示先复习'}</span></div>
          <input type="number" min="5" max="100" step="5" value="${s.dailyNew}" data-daily>
        </div>
        <div class="setting">
          <div class="lbl"><b>复习提醒</b><span>每天到这个时间，提醒今天到期的词</span></div>
          <input type="time" value="${esc(s.remindAt)}" data-remind>
        </div>
        <div class="setting">
          <div class="lbl"><b>系统通知</b><span>${notifHint}</span></div>
          ${notifOn ? '<span class="chip accent">已开启</span>' : notifPerm === 'unsupported' ? '<span class="chip">不支持</span>' : notifPerm === 'denied' ? '<span class="chip">已被拒绝，请在系统设置中开启</span>' : `<button class="chip-btn" data-notify>开启通知</button>`}
        </div>
        <div class="setting">
          <div class="lbl" title="开启后，没有待复习词的日子不会提醒；若期间有新词到期且未打开应用，不会收到通知"><b>仅在有到期词时提醒</b><span>没有待复习词的日子不提醒</span></div>
          <button class="switch ${s.notifyOnlyDue ? 'on' : ''}" data-switch="notifyOnlyDue" aria-label="仅在有到期词时提醒"></button>
        </div>
        <div class="setting">
          <div class="lbl"><b>智能提醒时间</b><span>按你的复习高峰自动选提醒时间</span></div>
          <button class="switch ${s.notifySmart !== false ? 'on' : ''}" data-switch="notifySmart" aria-label="智能提醒时间"></button>
        </div>
        <div class="setting">
          <div class="lbl"><b>每日提醒次数</b><span>一天最多提醒几次</span></div>
          <select data-notify-max style="width:90px;padding:7px 8px;border-radius:9px;border:1px solid var(--line-strong);background:var(--surface);font-size:12.5px">
            ${[1, 2, 3].map((n) => `<option value="${n}" ${Number(s.notifyMax) === n ? 'selected' : ''}>${n} 次</option>`).join('')}
          </select>
        </div>
        <div class="setting">
          <div class="lbl"><b>提醒语气</b><span>通知文案的口吻</span></div>
          <select data-notify-tone style="width:90px;padding:7px 8px;border-radius:9px;border:1px solid var(--line-strong);background:var(--surface);font-size:12.5px">
            <option value="gentle" ${(s.notifyTone || 'gentle') === 'gentle' ? 'selected' : ''}>温和</option>
            <option value="lively" ${s.notifyTone === 'lively' ? 'selected' : ''}>轻快</option>
            <option value="plain" ${s.notifyTone === 'plain' ? 'selected' : ''}>简洁</option>
          </select>
        </div>
        <div class="setting">
          <div class="lbl"><b>目标保持率</b><span>影响间隔拉长的速度</span></div>
          <select data-target style="width:90px;padding:7px 8px;border-radius:9px;border:1px solid var(--line-strong);background:var(--surface);font-size:12.5px">
            ${[0.85, 0.9, 0.95].map((r) => `<option value="${r}" ${Number(s.targetRetention || 0.9) === r ? 'selected' : ''}>${Math.round(r * 100)}%</option>`).join('')}
          </select>
        </div>
        <div class="setting">
          <div class="lbl"><b>每日复习上限</b><span>弱的词优先排；「不限」= 到期多少复习多少</span></div>
          <select data-review-max style="width:90px;padding:7px 8px;border-radius:9px;border:1px solid var(--line-strong);background:var(--surface);font-size:12.5px">
            ${[0, 30, 60, 100, 200].map((n) => `<option value="${n}" ${Number(s.reviewDailyMax ?? 60) === n ? 'selected' : ''}>${n || '不限'}</option>`).join('')}
          </select>
        </div>
        <div class="setting">
          <div class="lbl"><b>停留判定</b><span>${sensHint(s.sensitivity)}</span></div>
          <select data-sens style="width:90px;padding:7px 8px;border-radius:9px;border:1px solid var(--line-strong);background:var(--surface);font-size:12.5px">
            <option value="loose" ${s.sensitivity === 'loose' ? 'selected' : ''}>宽松</option>
            <option value="standard" ${s.sensitivity === 'standard' ? 'selected' : ''}>标准</option>
            <option value="strict" ${s.sensitivity === 'strict' ? 'selected' : ''}>严格</option>
          </select>
        </div>
        <div class="setting">
          <div class="lbl"><b>显示停留计时</b><span>词卡右上角的判定环</span></div>
          <button class="switch ${s.showDwell ? 'on' : ''}" data-switch="showDwell" aria-label="显示停留计时"></button>
        </div>
        <div class="setting">
          <div class="lbl"><b>闯关音效</b><span>答对 / 答错提示音；每关固定 20 题，在闯关页切换模式</span></div>
          <button class="switch ${chSet.sound ? 'on' : ''}" data-challenge-sound aria-label="闯关音效"></button>
        </div>
        <div class="setting">
          <div class="lbl"><b>换词自动朗读</b><span>${speechSupported() ? '依次朗读单词和例句，不计入判定' : '当前浏览器不支持发音'}</span></div>
          <button class="switch ${s.autoSpeak ? 'on' : ''}" data-switch="autoSpeak" aria-label="换词自动朗读"></button>
        </div>
        <div class="setting">
          <div class="lbl"><b>默认口音</b><span>串播与例句默认口音；词卡上的 US / UK 按钮可单独覆盖</span></div>
          <select data-accent style="width:90px;padding:7px 8px;border-radius:9px;border:1px solid var(--line-strong);background:var(--surface);font-size:12.5px">
            <option value="us" ${s.accent !== 'uk' ? 'selected' : ''}>美音 US</option>
            <option value="uk" ${s.accent === 'uk' ? 'selected' : ''}>英音 UK</option>
          </select>
        </div>
        <div class="setting col">
          <div class="lbl"><b>视频课地址</b><span>默认已接入云端视频；如需换成自己的存储，填直链前缀（结尾不要带斜杠）</span></div>
          <input type="url" data-videobase inputmode="url" autocapitalize="off" spellcheck="false"
            value="${esc(s.videoBase || '')}" placeholder="留空使用内置云端视频"
            style="width:100%;margin-top:8px;padding:9px 11px;border-radius:10px;border:1px solid var(--line-strong);background:var(--surface);font-size:12.5px" />
        </div>
        <div class="setting">
          <div class="lbl"><b>真人在线发音</b><span>${speechSupported() ? '单词优先用英美录音，失败时回退系统语音' : '当前浏览器不支持发音'}</span></div>
          <button class="switch ${s.onlineVoice !== false ? 'on' : ''}" data-switch="onlineVoice" aria-label="真人在线发音"></button>
        </div>
        <div class="setting">
          <div class="lbl"><b>发音语速</b><span>${speechSupported() ? '使用系统语音合成' : '当前浏览器不支持发音'}</span></div>
          <select data-rate style="width:90px;padding:7px 8px;border-radius:9px;border:1px solid var(--line-strong);background:var(--surface);font-size:12.5px">
            ${[0.75, 0.9, 1, 1.15].map((r) => `<option value="${r}" ${Number(s.ttsRate) === r ? 'selected' : ''}>${r}×</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="section-title">大模型（可选）</div>
      <div class="card" style="padding:16px">
        <p class="tiny" style="margin:0 0 12px;color:var(--muted);line-height:1.65">
          密钥只存在本机，不会上传。
          ${hasLLM(s) ? '<span class="chip accent" style="margin-left:4px">已配置</span>' : '<span class="chip" style="margin-left:4px">未配置 · 使用本地引擎</span>'}
        </p>
        <div class="field">
          <label>接口地址</label>
          <input type="text" data-api="base" value="${esc(s.api.base)}" placeholder="https://api.openai.com/v1" autocomplete="off">
        </div>
        <div class="field">
          <label>模型</label>
          <input type="text" data-api="model" value="${esc(s.api.model)}" placeholder="gpt-4o-mini / deepseek-chat" autocomplete="off">
        </div>
        <div class="field" style="margin-bottom:10px">
          <label>API Key</label>
          <input type="text" data-api="key" value="${esc(s.api.key)}" placeholder="sk-..." autocomplete="off">
        </div>
        <button class="btn ghost block" data-save-api>保存接口配置</button>
        <button class="btn ghost block" data-test-api style="margin-top:8px">测试连接</button>
        <div class="api-test tiny" data-api-test style="margin-top:8px;line-height:1.6"></div>
      </div>

      <div class="section-title">数据</div>
      <div class="card" style="padding:4px 16px">
        <button class="setting" style="width:100%;text-align:left" data-export-row>
          <div class="lbl"><b>导出备份</b><span>下载 JSON，换设备也能恢复</span></div>
          ${icon('download', 18)}
        </button>
        <button class="setting" style="width:100%;text-align:left" data-import-row>
          <div class="lbl"><b>导入备份</b><span>合并覆盖当前进度</span></div>
          ${icon('upload', 18)}
        </button>
        <button class="setting" style="width:100%;text-align:left" data-demo-row>
          <div class="lbl"><b>载入示例进度</b><span>看复习与统计页的真实样子</span></div>
          ${icon('sparkles', 18)}
        </button>
        <button class="setting" style="width:100%;text-align:left" data-reset-row>
          <div class="lbl"><b style="color:var(--rose)">清空所有数据</b><span>包含词书进度、收藏与设置</span></div>
          ${icon('trash', 18)}
        </button>
      </div>
      <input type="file" accept="application/json" data-file hidden>

      <div class="section-title">关于</div>
      <div class="card" style="padding:16px">
        <div class="row between" style="align-items:baseline">
          <b style="font-size:16px;letter-spacing:0.2px">WordHive · Gemini Edition</b>
          <span class="tiny muted">v2.0</span>
        </div>
        <p class="small" style="margin:6px 0 10px;line-height:1.7">把单词酿成记忆。</p>
      </div>

      <div class="card" style="padding:16px">
        <p class="tiny" style="margin:0 0 8px;color:var(--ink);line-height:1.7;font-weight:600">数据来源</p>
        <p class="tiny" style="margin:0;color:var(--muted);line-height:1.7">
          词库释义参考 ECDICT（MIT License）及公开考研词汇资料整理；真题阅读、听力与长难句据公开真题语境改写，用于教学演示。发音由系统语音合成提供，不同设备音色会有差异。
        </p>
      </div>
    </div>`;

    bind();
  }

  function bind() {
    el.querySelectorAll('[data-theme-mode]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const dark = btn.dataset.themeMode === 'dark';
        setDarkMode(dark);
        render();
      })
    );
    el.querySelectorAll('[data-palette-opt]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const p = btn.dataset.paletteOpt;
        if (!['green', 'blue', 'gray'].includes(p) || p === store.getState().settings.palette) return;
        store.setSetting('palette', p);
        applyTheme();
        render();
        toast(p === 'green' ? '已切换到绿色系' : p === 'blue' ? '已切换到蓝色系' : '已切换到灰色系');
      })
    );
    /* 背词模式：写 settings.recallMode，学习 / 复习 / 收藏队列共用这一份设置 */
    el.querySelectorAll('[data-recall]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const next = btn.dataset.recall === 'choose' ? 'choose' : 'swipe';
        if (next === store.recallMode()) return;
        store.setRecallMode(next);
        render();
        toast(next === 'choose'
          ? '已切换「选择模式」：必须点三档才进下一张'
          : '已切换「上下刷词」：按停留时长自动判定');
      })
    );
    el.querySelectorAll('[data-switch]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const key = btn.dataset.switch;
        const next = !store.getState().settings[key];
        store.setSetting(key, next);
        if (key === 'dark') document.documentElement.dataset.theme = next ? 'dark' : 'light';
        if (key === 'notifySmart' || key === 'notifyOnlyDue') onNotifyChange?.();
        render();
      })
    );
    el.querySelector('[data-daily]')?.addEventListener('change', (e) => {
      const v = Math.max(5, Math.min(100, Number(e.target.value) || 20));
      store.setSetting('dailyNew', v);
      toast(`每日新词设为 ${v}`);
      render();
    });
    /* 闯关设置：写的是同一份 settings.challenge，闯关页读到的立刻就是新值。
       每关题数固定 20，不再提供档位选择（换档 UI 已删除）。 */
    el.querySelector('[data-challenge-sound]')?.addEventListener('click', () => {
      const next = !store.challengeSettings().sound;
      store.setChallengeSetting('sound', next);
      toast(next ? '闯关音效已开启' : '闯关音效已关闭');
      render();
    });
    el.querySelector('[data-remind]')?.addEventListener('change', async (e) => {
      const value = e.target.value || '20:00';
      store.setSetting('remindAt', value);
      const perm = await notify.status();
      if (perm.display === 'granted') {
        onNotifyChange?.();
        toast(perm.native ? `每日提醒已设为 ${value}` : `已设为 ${value}（打开应用时生效）`);
      } else {
        toast(`提醒时间 ${value}，开启系统通知后生效`);
      }
    });
    el.querySelector('[data-notify]')?.addEventListener('click', async () => {
      const granted = await notify.request();
      notifState = await notify.status();
      /* 用户已经走过一次授权流程（无论同意还是拒绝），启动时不再自动弹系统框 */
      store.setSetting('notifyAsked', true);
      if (granted) {
        onNotifyChange?.();
        toast('已开启：每天到点提醒，App 关闭也有效');
      } else {
        toast('未授权，仍会在应用内提醒');
      }
      render();
    });
    el.querySelector('[data-sens]')?.addEventListener('change', (e) => {
      store.setSetting('sensitivity', e.target.value);
      toast('判定灵敏度已更新');
      render();
    });
    el.querySelector('[data-notify-max]')?.addEventListener('change', (e) => {
      store.setSetting('notifyMax', Number(e.target.value));
      onNotifyChange?.();
      toast(`每日提醒设为 ${e.target.value} 次`);
    });
    el.querySelector('[data-notify-tone]')?.addEventListener('change', (e) => {
      store.setSetting('notifyTone', e.target.value);
      onNotifyChange?.();
      toast('提醒语气已更新');
    });
    el.querySelector('[data-review-max]')?.addEventListener('change', (e) => {
      const v = Math.max(0, Math.round(Number(e.target.value) || 0));
      store.setSetting('reviewDailyMax', v);
      toast(v ? `每日复习上限设为 ${v}` : '每日复习不限量');
      render();
    });
    el.querySelector('[data-target]')?.addEventListener('change', (e) => {
      store.setSetting('targetRetention', Number(e.target.value));
      onNotifyChange?.();
      toast(`目标保持率设为 ${Math.round(Number(e.target.value) * 100)}%`);
    });
    el.querySelector('[data-accent]')?.addEventListener('change', (e) => {
      const accent = e.target.value === 'uk' ? 'uk' : 'us';
      store.setSetting('accent', accent);
      toast(accent === 'uk' ? '默认口音已设为英音 UK' : '默认口音已设为美音 US');
    });
    const vbase = el.querySelector('[data-videobase]');
    if (vbase) {
      const save = () => {
        const v = vbase.value.trim().replace(/\/+$/, '');
        if (v === (store.getState().settings.videoBase || '')) return;
        store.setSetting('videoBase', v);
        toast(v ? '视频课地址已保存' : '已清空视频课地址');
      };
      vbase.addEventListener('change', save);
      vbase.addEventListener('blur', save);
      vbase.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); vbase.blur(); } });
    }
    el.querySelector('[data-rate]')?.addEventListener('change', (e) => {
      store.setSetting('ttsRate', Number(e.target.value));
    });
    el.querySelector('[data-save-api]')?.addEventListener('click', () => {
      const api = {
        base: el.querySelector('[data-api="base"]').value.trim(),
        model: el.querySelector('[data-api="model"]').value.trim(),
        key: el.querySelector('[data-api="key"]').value.trim()
      };
      store.setSetting('api', api);
      toast(api.base && api.key ? '接口已保存，生成时会优先调用' : '未填写完整，继续使用本地引擎');
      render();
    });
    el.querySelector('[data-test-api]')?.addEventListener('click', async () => {
      const line = el.querySelector('[data-api-test]');
      const base = el.querySelector('[data-api="base"]').value.trim();
      const model = el.querySelector('[data-api="model"]').value.trim();
      const key = el.querySelector('[data-api="key"]').value.trim();
      /* 用输入框当前值探测，不要求先保存；不写回 store，也不持久化测试结果 */
      const probe = { ...store.getState().settings, api: { base, model, key } };
      if (!key) {
        if (line) {
          line.textContent = '请先填写 API Key';
          line.style.color = 'var(--rose)';
        }
        return;
      }
      if (line) {
        line.textContent = '测试中…';
        line.style.color = 'var(--muted)';
      }
      const started = Date.now();
      const res = await lookupEntry('hello', probe);
      const ms = Date.now() - started;
      if (!line) return;
      if (res.ok) {
        line.textContent = `连接成功 · ${model || base} · ${ms}ms`;
        line.style.color = 'var(--accent)';
        return;
      }
      if (res.code === 'no_key') {
        line.textContent = '未填写 API Key';
        line.style.color = 'var(--rose)';
        return;
      }
      if (res.code === 'timeout') {
        line.textContent = '请求超时（12 秒），检查网络或换模型';
        line.style.color = 'var(--rose)';
        return;
      }
      line.textContent = `失败（${res.code}）：${res.message || '未知错误'}`;
      line.style.color = 'var(--rose)';
    });
    el.querySelector('[data-export]')?.addEventListener('click', () => store.exportData());
    el.querySelector('[data-export-row]')?.addEventListener('click', () => store.exportData());
    el.querySelector('[data-import-row]')?.addEventListener('click', () => el.querySelector('[data-file]').click());
    el.querySelector('[data-file]')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        await store.importData(file);
        toast('已导入备份');
        render();
      } catch {
        toast('文件格式不正确');
      }
    });
    el.querySelector('[data-demo-row]')?.addEventListener('click', () => {
      store.seedDemo();
      toast('已载入示例进度');
      render();
    });
    el.querySelector('[data-reset-row]')?.addEventListener('click', async () => {
      const ok = await confirmSheet({
        title: '清空所有数据？',
        text: '词书进度、收藏、复习记录与设置都会被删除，且无法恢复。建议先导出备份。',
        confirmText: '清空',
        danger: true
      });
      if (ok) {
        store.resetAll();
        render();
        toast('已清空');
      }
    });
    el.querySelector('[data-book]')?.addEventListener('click', () => {
      const content = h(`<div class="book-list">
        ${BOOKS.map((b) => {
          const p = store.bookProgress(b.id);
          const on = store.getState().settings.bookId === b.id;
          return `<button class="book-card ${on ? 'on' : ''}" data-b="${b.id}">
            <span class="cover" style="background:${b.color}">${esc(b.short)}</span>
            <span class="info"><b>${esc(b.name)}</b><span>${p.total} 词 · 已学 ${p.learned}</span>
            <span class="prog"><i style="width:${Math.round(p.pct * 100)}%;background:${b.color}"></i></span></span>
          </button>`;
        }).join('')}
      </div>`);
      const sheet = openSheet({ title: '选择单词书', content });
      content.querySelectorAll('[data-b]').forEach((btn) =>
        btn.addEventListener('click', () => {
          store.switchBook(btn.dataset.b);
          sheet.close();
          render();
        })
      );
    });
    bindSearchButton(el);
  }

  render();
  return { el, destroy() {}, rerender: render };
}
