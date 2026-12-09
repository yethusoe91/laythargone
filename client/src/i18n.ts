export type Lang = 'en' | 'my';

const dict = {
  tagline: ['Kite fighting with friends', 'သူငယ်ချင်းတွေနဲ့ စွန်လွှတ်ပွဲ'],
  pickPlace: ['Where are we flying today?', 'ဒီနေ့ ဘယ်မှာ စွန်လွှတ်မလဲ?'],
  next: ['Next', 'ရှေ့ဆက်'],
  back: ['Back', 'နောက်သို့'],
  yourName: ['What should we call you?', 'နာမည် ဘယ်လိုခေါ်မလဲ?'],
  namePh: ['Your name', 'နာမည်'],
  kiteSetup: ['Build your kite', 'စွန် ပြင်ဆင်ရန်'],
  shape: ['Shape', 'ပုံစံ'],
  pattern: ['Pattern', 'ဒီဇိုင်း'],
  colours: ['Colours', 'အရောင်'],
  string: ['String (manja)', 'ကြိုး'],
  strength: ['Strength', 'ခိုင်မာမှု'],
  maxLine: ['Max line', 'ကြိုးအရှည်'],
  play: ['Play', 'ကစားမည်'],
  createRoom: ['Create a room', 'အခန်းဖွင့်မည်'],
  joinRoom: ['Join friends', 'သူငယ်ချင်းဆီ ဝင်မည်'],
  codePh: ['Room code', 'အခန်းကုဒ်'],
  join: ['Join', 'ဝင်မည်'],
  teamSize: ['Team size', 'အသင်းဝင်'],
  target: ['First to', 'ပထမဆုံး'],
  cuts: ['cuts', 'ပြတ်'],
  time: ['Time', 'အချိန်'],
  team: ['Team', 'အသင်း'],
  blue: ['Blue', 'အပြာ'],
  red: ['Red', 'အနီ'],
  anyTeam: ['Any', 'ဘယ်အသင်းမဆို'],
  lobby: ['Room', 'အခန်း'],
  share: ['Send this to friends', 'ဒီလင့်ကို သူငယ်ချင်းတွေဆီ ပို့ပါ'],
  copy: ['Copy link', 'လင့်ကူးမည်'],
  copied: ['Copied!', 'ကူးပြီး!'],
  switchTeam: ['Switch team', 'အသင်းပြောင်းမည်'],
  start: ['Start match', 'ပွဲစမည်'],
  waitHost: ['Waiting for the host to start…', 'အိမ်ရှင် စတင်ရန် စောင့်နေသည်…'],
  botsFill: ['Empty spots are filled by bots.', 'လွတ်နေတဲ့နေရာတွေကို bot တွေ ဖြည့်ပေးမယ်။'],
  pull: ['PULL', 'ဆွဲ'],
  letOut: ['LET OUT', 'လွှတ်'],
  altitude: ['Altitude', 'အမြင့်'],
  wind: ['Wind', 'လေ'],
  lineOut: ['Line out', 'ကြိုးထွက်'],
  firstTo: ['First to {n} cuts', 'ပထမဆုံး {n} ပြတ်'],
  cheer: ['ပြတ်ပြီဟေ့!', 'ပြတ်ပြီဟေ့!'],
  cheerSub: ['CUT!', 'ပြတ်သွားပြီ!'],
  youWereCut: ['Your kite was cut!', 'မင်းစွန် ပြတ်သွားပြီ!'],
  respawn: ['New kite in a moment…', 'စွန်အသစ် ခဏနေရင် လာမယ်…'],
  streak: ['{n}x STREAK! +{p}', '{n} ဆက်တိုက်! +{p}'],
  win: ['{team} team wins!', '{team} အသင်း နိုင်ပြီ!'],
  draw: ["It's a draw!", 'သရေ!'],
  rematch: ['Rematch', 'နောက်တစ်ပွဲ'],
  leave: ['Leave', 'ထွက်မည်'],
  menu: ['Menu', 'မီနူး'],
  resume: ['Back to the sky', 'ဆက်ကစားမည်'],
  controls: ['Controls', 'ထိန်းချုပ်ပုံ'],
  help1: ['A / D or ← / →: turn the kite', 'A / D သို့ ← / →: စွန်လှည့်'],
  help2: ['Space / W / left click: PULL — kite flies where its nose points', 'Space / W / ဘယ်ကလစ်: ဆွဲ — နှာခေါင်းဘက် ပျံ'],
  help3: ['Shift / S / right click: LET OUT — give line', 'Shift / S / ညာကလစ်: လွှတ် — ကြိုးထုတ်'],
  help4: ['Cross an enemy line and keep moving to cut it.', 'ရန်သူကြိုးကို ဖြတ်ပြီး ဆက်ရွေ့ရင် ပြတ်မယ်။'],
  players: ['players', 'ယောက်'],
  helpShort: ['<kbd>A</kbd><kbd>D</kbd> turn · <kbd>Space</kbd> pull · <kbd>Shift</kbd> let out · <kbd>V</kbd> talk · <kbd>Esc</kbd> menu', '<kbd>A</kbd><kbd>D</kbd> လှည့် · <kbd>Space</kbd> ဆွဲ · <kbd>Shift</kbd> လွှတ် · <kbd>V</kbd> ပြော · <kbd>Esc</kbd> မီနူး'],
  you: ['YOU', 'မင်း'],
  connecting: ['Connecting…', 'ချိတ်ဆက်နေသည်…'],
  disconnected: ['Lost connection to the game server.', 'ဆာဗာနဲ့ ချိတ်ဆက်မှု ပြတ်သွားသည်။'],
  reconnecting: ['Reconnecting…', 'ပြန်ချိတ်နေသည်…'],
  reconnectingSub: ['A bot is flying your kite until you are back.', 'ပြန်ရောက်တဲ့အထိ ဘော့က ကိုယ့်စွန်ကို လွှတ်ပေးထားမယ်။'],
  roomGone: ['Could not get back into the room. It may have ended.', 'အခန်းထဲ ပြန်မဝင်နိုင်ပါ။ ပွဲပြီးသွားနိုင်ပါတယ်။'],
  away: ['away', 'ချိတ်ဆက်မှုပြတ်'],
  joiningRoom: ['Joining room {code}', 'အခန်း {code} သို့ ဝင်နေသည်'],
  roomPlace: ['This room flies at', 'ဒီအခန်းက ကစားမယ့်နေရာ'],
  battle: ['TEAM BATTLE', 'အသင်းလိုက်ပွဲ'],
  score: ['Score', 'အမှတ်'],
  bot: ['bot', 'bot'],
  voiceJoin: ['Voice chat', 'အသံဖြင့် စကားပြော'],
  voiceStarting: ['Starting mic…', 'မိုက် ဖွင့်နေသည်…'],
  voiceHold: ['Hold V to talk', 'V ကိုဖိပြီး ပြောပါ'],
  voiceHoldTouch: ['Hold to talk', 'ဖိပြီး ပြောပါ'],
  voiceLive: ['Talking…', 'ပြောနေသည်…'],
  voiceTeam: ['Team radio', 'အသင်းရေဒီယို'],
  voiceNear: ['Nearby', 'အနီးနားက'],
  voiceBlocked: ['Mic blocked. Allow the microphone for this site, then try again.', 'မိုက်ပိတ်ထားသည်။ ဒီဆိုက်အတွက် မိုက်ခွင့်ပြုပြီး ထပ်ကြိုးစားပါ။'],
  voiceNeedsHttps: ['Voice chat needs the secure link:', 'အသံစကားပြောရန် လုံခြုံသောလင့်ကို ဖွင့်ပါ:'],
  voiceOff: ['Leave voice', 'အသံမှ ထွက်မည်'],
  touching: ['Strings touching!', 'ကြိုးချင်း ထိနေပြီ!'],
  touchingSub: ['Keep pulling to cut!', 'ဆက်ဆွဲ၊ ဖြတ်လိုက်!'],
  practice: ['Practice', 'လေ့ကျင့်ရန်'],
  practiceNote: ['Learn step by step with a target kite that stays still.', 'မလှုပ်တဲ့ ပစ်မှတ်စွန်နဲ့ တစ်ဆင့်ချင်း သင်ယူပါ။'],
  practiceGo: ['Start practice', 'လေ့ကျင့်မည်'],
  coach1: ['Hold <kbd>Space</kbd> or <b>ဆွဲ PULL</b>: the kite flies where its nose points', '<kbd>Space</kbd> (သို့) <b>ဆွဲ</b> ကို ဖိထားပါ — စွန်ခေါင်းဘက် ပျံမယ်'],
  coach2: ['Turn the kite with <kbd>A</kbd> <kbd>D</kbd> or ◀ ▶', '<kbd>A</kbd> <kbd>D</kbd> (သို့) ◀ ▶ နဲ့ လှည့်ပါ'],
  coach3: ['Hold <kbd>Shift</kbd> or <b>လွှတ် LET OUT</b> to give more line', '<kbd>Shift</kbd> (သို့) <b>လွှတ်</b> နဲ့ ကြိုးလျှော့ပါ'],
  coach4: ['Follow the arrow 🎯. Cross your string over the Target\'s string', 'မြှား 🎯 နောက်လိုက်ပါ။ ကိုယ့်ကြိုးကို ပစ်မှတ်ကြိုးနဲ့ ကန့်လန့်ဖြတ်ပါ'],
  coach5: ['Strings touching! Keep holding PULL or LET OUT until it cuts', 'ကြိုးထိပြီ! ပြတ်တဲ့အထိ ဆွဲ (သို့) လွှတ် ဆက်ဖိထားပါ'],
  coach6: ['You cut it! 🎉 Now play with friends. Cut more targets for practice.', 'ဖြတ်နိုင်ပြီ! 🎉 သူငယ်ချင်းတွေနဲ့ ကစားလို့ရပြီ။'],
  step: ['Step {n} of {m}', 'အဆင့် {n} / {m}'],
} satisfies Record<string, [string, string]>;

export type Key = keyof typeof dict;

let lang: Lang = (localStorage.getItem('lang') as Lang) || 'en';

export function getLang(): Lang {
  return lang;
}

export function setLang(l: Lang): void {
  lang = l;
  localStorage.setItem('lang', l);
}

export function t(key: Key, vars: Record<string, string | number> = {}): string {
  let s = dict[key][lang === 'en' ? 0 : 1];
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}
