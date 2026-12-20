// UI text in Chinese and English. Add a language by adding a dictionary with the same keys.

const DICT = {
  zh: {
    brand: '合画',
    reconnecting: '连接中断，正在重连…',
    heroTitle: '你画一半，我画一半。',
    heroLede: '看不到对方在画什么，时间一到，两半合成一张。',
    createRoom: '创建房间，邀请好友',
    haveCode: '有好友给的验证码？',
    join: '加入',
    howTitle: '怎么玩',
    how1: '创建房间，把 6 位验证码或链接发给好友。',
    how2: '好友输入验证码，配对成功自动开始。',
    how3: '你画左边，好友画右边。时间到，合成一张。',
    openSource: '开源代码',
    inspired: '玩法灵感来自 halfandhalf.art',
    createTitle: '开一个房间',
    durationLabel: '每局时长（秒）',
    sec25: '25',
    sec45: '45',
    sec60: '60',
    sec90: '90',
    sec120: '120',
    modeLabel: '玩法',
    modeBlind: '盲画',
    modeBlindDesc: '看不到对方那半边，时间到一起揭晓。',
    modeLive: '同画',
    modeLiveDesc: '实时看到对方每一笔，边看边接着画。',
    createConfirm: '创建房间',
    cancel: '取消',
    leaveRoom: '离开房间',
    sendCode: '把验证码发给好友',
    joinedWaitHost: '已加入房间',
    shareInvite: '分享邀请',
    copyLink: '复制邀请',
    waitingFriend: '等好友加入…',
    waitingHostBack: '等房主回来，回来就开始…',
    waitingFriendBack: '好友已加入，等他回来就开始…',
    roomOpts: '每局 {d} 秒，{m}模式，题库：{p}',
    packLabel: '题库',
    packMix: '全部混合',
    packCustom: '自己出题',
    packCustomN: '自己出的 {n} 个题目',
    packGroupWhole: '整句题目',
    packGroupCombo: '组合题目：修饰词 + 角色',
    packGroupPractice: '练习素材',
    practiceHint: '给小画家练习用：生物、人体姿势、场景。建议选同画模式和 90 秒以上。',
    modHint: '每局从勾选的词里随机抽一个，配上一个角色。',
    comboSample: '比如：{s}',
    comboName: '{p}（{m}）',
    reroll: '换一个',
    customPlaceholder: '每行写一个题目，比如：\n我们班主任\n周末的我\n会说话的奶茶',
    customHint: '每行一个，最多 50 个，每个不超过 40 字。好友在开局前看不到。',
    errCustomEmpty: '至少写一个题目',
    drawVerb: '画：',
    youDraw: '你画<b class="ink-{s}">{half}</b>',
    halfL: '左半边',
    halfR: '右半边',
    peerOnline: '好友在线',
    peerOffline: '好友掉线了，等他回来…',
    peerDone: '好友画好了',
    peerDrawing: '好友正在画',
    colors: '颜色',
    brushSize: '笔刷粗细',
    tool: '工具',
    toolPen: '画笔',
    toolFill: '填充',
    toolEraser: '橡皮',
    undo: '撤销',
    clear: '清空',
    done: '画好了',
    waitPeerDone: '等好友画完…',
    timeUp: '时间到，正在合成…',
    react: '发个表情',
    saveImage: '保存图片',
    shareImage: '分享图片',
    rematch: '再来一局',
    rematchWaiting: '等好友确认…',
    rematchPeer: '好友想再来一局',
    longPress: '长按图片即可保存或发送给好友',
    close: '关闭',
    inviteText: '来和我一起「合画」：你画一半，我画一半。验证码 {code}，或直接打开链接：',
    linkCopied: '链接已复制，发给好友吧',
    codeCopied: '已复制',
    copyFailed: '复制失败，请手动复制验证码',
    errNotFound: '没有找到这个房间，检查一下验证码',
    errFull: '这个房间已经有两个人了',
    errRateLimited: '尝试太频繁，请过几分钟再试',
    errExpired: '房间已失效，请重新创建',
    errBusy: '服务器有点忙，请稍后再试',
    peerLeft: '好友离开了，可以再邀请一位',
    confirmLeave: '确定离开房间吗？这一局会结束。',
    blank: '（空白）',
  },
  en: {
    brand: 'Hehua',
    reconnecting: 'Connection lost. Reconnecting…',
    heroTitle: 'You draw half. I draw half.',
    heroLede: "Neither of you sees the other side. When time's up, the halves become one picture.",
    createRoom: 'Create a room',
    haveCode: 'Got a code from a friend?',
    join: 'Join',
    howTitle: 'How it works',
    how1: 'Create a room and send the 6-digit code or link to a friend.',
    how2: 'Your friend enters the code and the round starts.',
    how3: "You draw the left half, they draw the right. When time's up, see the whole picture.",
    openSource: 'Source code',
    inspired: 'Inspired by halfandhalf.art',
    createTitle: 'New room',
    durationLabel: 'Round length (seconds)',
    sec25: '25',
    sec45: '45',
    sec60: '60',
    sec90: '90',
    sec120: '120',
    modeLabel: 'Mode',
    modeBlind: 'Blind',
    modeBlindDesc: "You can't see the other half until the reveal.",
    modeLive: 'Live',
    modeLiveDesc: 'Watch every stroke of your partner as it happens.',
    createConfirm: 'Create room',
    cancel: 'Cancel',
    leaveRoom: 'Leave room',
    sendCode: 'Send this code to a friend',
    joinedWaitHost: "You're in the room",
    shareInvite: 'Share invite',
    copyLink: 'Copy invite',
    waitingFriend: 'Waiting for your friend…',
    waitingHostBack: 'Waiting for the host to come back…',
    waitingFriendBack: 'Your friend joined. Starting when they come back…',
    roomOpts: '{d}-second rounds, {m} mode, {p}',
    packLabel: 'Prompts',
    packMix: 'Mix of all',
    packCustom: 'Write your own',
    packCustomN: '{n} custom prompts',
    packGroupWhole: 'Ready-made prompts',
    packGroupCombo: 'Mix and match: word + character',
    packGroupPractice: 'Practice',
    practiceHint: 'For young artists: creatures, poses and scenes. Live mode and 90 s or longer work best.',
    modHint: 'Each round pairs a random word from the ticked groups with a character.',
    comboSample: 'For example: {s}',
    comboName: '{p} ({m})',
    reroll: 'Another',
    customPlaceholder: 'One prompt per line, e.g.\nOur teacher\nMe on the weekend\nA talking bubble tea',
    customHint: "One per line, up to 50, 40 characters each. Your friend won't see them before each round.",
    errCustomEmpty: 'Write at least one prompt',
    drawVerb: 'Draw: ',
    youDraw: 'You draw the <b class="ink-{s}">{half}</b>',
    halfL: 'left half',
    halfR: 'right half',
    peerOnline: 'Friend online',
    peerOffline: 'Friend disconnected. Waiting…',
    peerDone: 'Friend is done',
    peerDrawing: 'Friend is drawing',
    colors: 'Colours',
    brushSize: 'Brush size',
    tool: 'Tool',
    toolPen: 'Brush',
    toolFill: 'Fill',
    toolEraser: 'Eraser',
    undo: 'Undo',
    clear: 'Clear',
    done: "I'm done",
    waitPeerDone: 'Waiting for your friend…',
    timeUp: "Time's up. Putting it together…",
    react: 'React',
    saveImage: 'Save image',
    shareImage: 'Share image',
    rematch: 'Play again',
    rematchWaiting: 'Waiting for your friend…',
    rematchPeer: 'Your friend wants to play again',
    longPress: 'Long-press the image to save or send it',
    close: 'Close',
    inviteText: "Let's draw together on Hehua: you draw half, I draw half. Code {code}, or open:",
    linkCopied: 'Link copied. Send it to a friend.',
    codeCopied: 'Copied',
    copyFailed: "Couldn't copy. Copy the code by hand.",
    errNotFound: 'No room with that code. Check the digits.',
    errFull: 'That room already has two players.',
    errRateLimited: 'Too many tries. Wait a few minutes and try again.',
    errExpired: 'That room has closed. Create a new one.',
    errBusy: 'The server is busy. Try again shortly.',
    peerLeft: 'Your friend left. You can invite someone else.',
    confirmLeave: 'Leave the room? This round will end.',
    blank: '(blank)',
  },
};

const KEY = 'hehua.lang';

function detect() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && DICT[saved]) return saved;
  } catch {
    /* storage unavailable */
  }
  return (navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

export let lang = detect();

export function setLang(next) {
  lang = DICT[next] ? next : 'zh';
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    /* ignore */
  }
  applyAll();
}

export function t(key, vars = {}) {
  const s = DICT[lang][key] ?? DICT.zh[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : ''));
}

export function applyAll(root = document) {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-ph]')) el.placeholder = t(el.dataset.i18nPh);
  for (const el of root.querySelectorAll('[data-i18n-aria]')) {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
    el.title = t(el.dataset.i18nAria);
  }
  document.title = lang === 'zh' ? '合画 Hehua · 你画一半，我画一半' : 'Hehua · You draw half, I draw half';
}
