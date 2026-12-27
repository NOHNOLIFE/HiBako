import type { DecodeOptions } from '../types/doc.ts';

export type TextLang = 'zh-Hans' | 'zh-Hant' | 'ja' | 'ko' | 'en';
export interface Decoded {
  text: string;
  encoding: string;
  lang: TextLang;
}

export const ENCODINGS = [
  'utf-8',
  'utf-16le',
  'utf-16be',
  'gb18030',
  'big5',
  'shift_jis',
  'euc-jp',
  'iso-2022-jp',
  'euc-kr',
  'windows-1252',
] as const;
type Encoding = (typeof ENCODINGS)[number];

const LEGACY = ['shift_jis', 'euc-jp', 'gb18030', 'big5', 'euc-kr', 'windows-1252'] as const;
type Legacy = (typeof LEGACY)[number];

const SAMPLE = 48 * 1024;
const TIE = 0.2;

const HAN_SHARED =
  '的一是在不了有和人我他中大上以到地出就也子而自年得可下天能多然都好看起成事只作想心主意同面所工己身把理机前开因些小其样现分正实日行十用无定法手方力二三五六七八九四两本如部高长水长公己月它度家入外先内全此位比更相明性气问回信最重门并老受代即打直通题员走命安世白金路没声太少记教西必由男女美名重提保任各口至望更眼早完别风取色空打接快活知决处许海文真问求具史非目几住反放走张未做万间被什从使表见第情话新点已给当合快跟边今难笑听死爱怎喜欢吃喝走路书画字请谢你她们很吗呢吧啊哦嗯呀哪那这着过还没么什为说要会对时个来里后头发现样经学实进种将两应开问间认话让几无体车东马鸟鱼龙云电视声音卷章节册版者序言简介封底插图附录话篇剧台词旁场景幕版权所有转载禁止汉语简繁字幕翻译组制作' +
  '等都应第化给内由利把济立己或解建月公无系军很情者最立代想已通并提直题党程展五果料象员革位入常文总次品式活设及管特件长求老头基资边流路级少图山统接知较将组见计别她手角期根论运农指几九区强放决西被干做必战先回则任取据处队南给色光门即保治北造百规热领七海口东导器压志世金增争济阶油思术极交受联认六共权收证改清己美再采转更单风切打白教速花带安场身车例真务具万每目至达走积示议声报斗完类八离华名确才科张信马节话米整空元况今集温传土许步群广石记需段研界拉林律叫且究观越织装影算低持音众书布复容儿须际商非验连断深难近矿千周委素技备半办青省列习响约支般史感劳便团往酸历市克何除消构府称太准精值号率族维划选标写存候毛亲快效斯院查江型眼王按格养易置派层片始却专状育厂京识适属圆包火住调满县局照参红细引听该铁价严跑哥弟姐妹爸耳朵痒舒服睡醒轻啦喔诶哎唔嘛呗咯';
const HAN_PAIRS =
  '这這个個们們来來为為说說国國时時会會过過对對发發还還后後么麼里裡开開样樣现現实實无無机機学學经經进進种種将將应應问問间間认認话話让讓几幾体體车車东東马馬鸟鳥鱼魚龙龍云雲电電视視声聲书書画畫请請谢謝吗嗎着著从從两兩没沒气氣门門头頭长長见見关關点點听聽爱愛欢歡难難边邊给給当當亲親变變战戰党黨员員业業产產动動劳勞华華单單卖賣买買卫衛历歷压壓厅廳县縣参參双雙叶葉号號叹嘆响響团團园園围圍图圖圆圓场場坏壞块塊坚堅处處备備复復够夠夸誇夺奪奋奮妇婦妈媽娱娛孙孫宁寧宝寶审審写寫军軍农農冲衝决決况況冻凍净淨凉涼减減凤鳳凯凱击擊划劃刘劉则則刚剛创創删刪别別剑劍剧劇劝勸办辦务務励勵劲勁势勢区區医醫协協却卻厉厲厌厭厨廚叠疊丛叢丝絲丢丟严嚴丧喪丰豐临臨丽麗举舉义義乌烏乐樂乔喬习習乡鄉乱亂争爭于於亏虧亚亞亩畝亿億仅僅仆僕众眾优優伙夥伞傘伟偉传傳伤傷伦倫伪偽佣傭侠俠侣侶侦偵侧側俩倆俭儉债債倾傾偿償储儲儿兒兰蘭兴興养養兽獸内內冈岡冯馮凭憑凶兇识識记記讲講许許论論设設访訪证證评評诉訴词詞译譯试試诗詩诚誠该該详詳语語误誤读讀课課谁誰调調谈談谋謀谎謊谜謎贝貝负負贡貢财財责責贤賢败敗货貨质質贪貪贫貧购購贯貫贵貴贷貸贸貿费費贺賀贼賊赏賞赐賜赔賠赖賴赚賺赛賽赞贊赠贈赢贏赶趕趋趨跃躍踪蹤躯軀轨軌转轉轮輪软軟轰轟轻輕载載较較辅輔辆輛辈輩辉輝输輸辞辭达達迁遷迈邁运運远遠违違连連迟遲适適选選递遞逻邏遗遺邮郵邻鄰郑鄭酱醬释釋针針钉釘钓釣钟鐘钢鋼钥鑰钱錢钻鑽铁鐵铃鈴铜銅铭銘银銀铺鋪链鏈销銷锁鎖锅鍋锋鋒错錯锦錦键鍵镇鎮镜鏡闪閃闭閉闯闖闲閒闷悶闹鬧闻聞阁閣阅閱队隊阳陽阴陰阵陣阶階际際陆陸陈陳险險随隨隐隱雾霧静靜韩韓页頁顶頂项項顺順须須顾顧顿頓预預领領频頻颗顆题題颜顏额額风風飘飄飞飛饭飯饮飲饰飾饱飽饼餅饿餓馆館驱驅驶駛驻駐驾駕骂罵骄驕验驗骑騎骗騙鲜鮮鸡雞鸣鳴麦麥黄黃齐齊齿齒龄齡总總虽雖断斷热熱爷爺牵牽状狀犹猶独獨狱獄狮獅猎獵猫貓献獻环環盖蓋盘盤盗盜监監码碼础礎确確礼禮祸禍离離积積称稱稳穩穷窮窃竊窝窩竖豎竞競笔筆笼籠筑築签簽简簡类類粮糧紧緊红紅约約级級纪紀纯純纲綱纳納纵縱纷紛纸紙纹紋纺紡线線练練组組细細织織终終绍紹绑綁结結绕繞绘繪络絡绝絕统統继繼绩績绪緒续續维維绵綿综綜绿綠缓緩编編缘緣缝縫缠纏缩縮网網罗羅罚罰罢罷职職联聯聪聰肃肅肠腸肤膚肿腫胁脅胆膽胜勝胶膠脉脈脏臟脑腦脚腳脱脫脸臉腊臘舰艦舱艙艰艱艺藝节節苏蘇苹蘋范範荐薦荡蕩荣榮药藥莲蓮获獲营營萨薩蓝藍虑慮虚虛虫蟲虾蝦蚁蟻蛮蠻补補衬襯袜襪装裝裤褲观觀规規觅覓览覽觉覺誉譽计計订訂讨討训訓议議讯訊';
const KANJI =
  '一人日大年出本中子見国上分生行二間時気十女三前入小手事私自方思会者何月今地下合新後目場代言立明力彼学高長部同的回外家問話通発社作世現金意度取内当業開言身体実対相田名連不理用持野主聞心道物知来全定地方少山京都教車最法正強決表近声顔別関男頭口足無様死先真考信味感変数点要特万面白切書付川木水火土円車駅図読込働畑峠辻枠戸両単帰黒毎姉妹兄弟父母親友君僕俺嬢達誰故然絶丈夫勿論緒番初昨朝昼夜色々謝願頼待笑泣怒喜楽悲寝起食飲買売歩走使休始終止閉置貸借習覚忘呼返送届受渡拾捨落投打押引脱着履被洗浴好嫌欲音曲歌画写映版巻章節編序典台収録集販表紙漫誌翻訳字幕説注禁転載複製断想購利可能予関係存在必題状況界相屋電仕葉齢配安約束結婚恋愛秘密魔戦闘冒険勇王姫神東紅郷乃之也於夢空海風花雪星光闇影夏春秋冬雨雲森林島港町村市区県府州次告了再選択設保削除窓降続影訪温机尋答掛古写真覧示' +
  '効果義議民連対建進選調成点相新約的政経済法制度挙権支統党治保改第結派府査委軍案策団各島革村勢減再税営比防補境導副算輸述線農州武象域額欧担準賞辺造被技低復移個門課脳極含蔵量型況針専谷史階管兵接細丸湾録省旧橋岸周材央券編捜竹超並療採森競介根販歴将幅般貿講林装諸劇河航鉄児禁印逆換久短油暴輪占植清倍均億圧芸署伸停爆陸玉波帯延羽固則乱普測';
const HANGUL =
  '이다는에의하고가한지을기서로도리아사자대인그나시해수있어게은라니일정보장주적부상여전들오우원를무내만신국과동제스요습없었했할것거까네데면며좀때더또안못왜뭐누구디언얼마저희너녀씨님말씀생각람간늘제금여정진짜예응럼런떤같른많조너무주매잘먹셔듣읽쓰알모르좋싫미감합녕세반갑괜찮랑친족엄빠형언빠동생선학교회집방문밖앞뒤위래속옆처음지막번째년월분초책권화편역작품막공록성되돼됐된될든듯던더셨겠였았겁군죠려러렇서만도록게끼조차뿐큼럼터께테써거든라면때덕분위관통따깐깜꼭꿈끝딸떻떨뜻뜨빨빠뿌쁘싸써쏘쓸씩씨짜쪽찍참찾채책천첫청체쳐초총최추출춤충취치칠침카커컴켜코콘크큰클키타탁탄탈탕태택터털텐토톱통투트특틀티파판팔패퍼페편평포폭표품풍프플피필핑함합항행향허험헤혀현혈협형혜호혹혼홀화확환활황회효후훈휴흐흔흘흥희힘' +
  '야슨빠또밤샜봐갈간감갑강같개객걱건걸검겉겨격견결겸경계골곳공곶과관광괴교구군굴궁권귀규균그극근글금급긍기긴길김깊까깨꺼께꼬꽃꾸끄끌끼낌나난날남납낫났낭낮낯낳내냄냈냐냥너넌널넘넣네넥넷녁년념녕노녹논놀놈농높놓뇌눈눌눠뉴느늑는늘능늦니닌닐님닙다닥단닫달닭닮담답닷당닿대댁댄댓더덕던덜덤덥덧덩덮데델뎌도독돈돌돕동돼두둑둔둘둠둡둥뒤뒷드득든듣들듬듭등디딘딜따딱딴딸땀땅때땐떠떡떤떨떻떼또똑뚜뚫뛰뜨뜩뜬뜯뜰뜻띄라락란랄람랍랏랑랗래랜램랫략량러럭런럴럼럽럿렀렁렇레렉렌려력련렬렴렵렷렸령례로록론롤롭롯료룡루룩룬룰룸룹류륙률륭르른를름릇릎리릭린릴림립릿링마막만많말맑맘맙맛망맞맡매맥맨맵맺머먹먼멀멈멋멍멎메멘며면멸명몇모목몫몬몰몸몹못몽묘무묵묶문묻물뭐뭘므미민믿밀밉밌밑바박밖반받발밝밟밤밥방밭배백뱀뱃버번벌범법벗벙벚베벤벨벼벽변별볍병볕보복볶본볼봄봇봉뵈부북분불붉붐붓붕붙뷰브블비빈빌빔빗빙빚빛';
const KANA_COMMON = 'のにはをたがでてとしれさいるなかっうもまりすく';
const PUNCT = '。、，！？：；「」『』（）《》【】〈〉“”‘’…—―～·・♪★☆';

const setOf = (...s: string[]): ReadonlySet<string> => new Set(s.join(''));
const pairs = [...HAN_PAIRS],
  side = (k: number): string => pairs.filter((c, i) => i % 2 === k && c !== pairs[i ^ 1]).join('');
const SIMP = side(0),
  TRAD = side(1);
const SC = setOf(HAN_SHARED, SIMP),
  TC = setOf(HAN_SHARED, TRAD),
  JA = setOf(KANJI),
  KO = setOf(HANGUL),
  KANA = setOf(KANA_COMMON),
  MARKS = setOf(PUNCT),
  SIMP_ONLY = setOf(SIMP),
  TRAD_ONLY = setOf(TRAD);

function zone(enc: string, leads: [number, number], trails: [number, number][]): ReadonlySet<string> {
  const bytes: number[] = [];
  for (let a = leads[0]; a <= leads[1]; a++)
    for (const [from, to] of trails) for (let b = from; b <= to; b++) bytes.push(a, b);
  return new Set(new TextDecoder(enc).decode(new Uint8Array(bytes)));
}
type Zones = Record<Exclude<Legacy, 'windows-1252'>, ReadonlySet<string>>;
let zones: Zones | undefined;
function buildZones(): Zones {
  const jis = zone(
    'shift_jis',
    [0x89, 0x97],
    [
      [0x40, 0x7e],
      [0x80, 0xfc],
    ],
  );
  return {
    gb18030: zone('gb18030', [0xb0, 0xd7], [[0xa1, 0xfe]]),
    big5: zone(
      'big5',
      [0xa4, 0xc6],
      [
        [0x40, 0x7e],
        [0xa1, 0xfe],
      ],
    ),
    shift_jis: jis,
    'euc-jp': jis,
    'euc-kr': zone('euc-kr', [0xb0, 0xc8], [[0xa1, 0xfe]]),
  };
}

const isHan = (c: number): boolean => c >= 0x4e00 && c <= 0x9fff;
const isKana = (c: number): boolean => c >= 0x3041 && c <= 0x30ff;
const isHangul = (c: number): boolean => c >= 0xac00 && c <= 0xd7a3;
const isText = (c: number): boolean => (c >= 0x20 && c < 0x7f) || c === 9 || c === 10 || c === 12 || c === 13;
const asciiPenalty = (c: number): number => (isText(c) || c === 0x1a || c === 0x1b ? 0 : 8);

type Cjk = keyof Zones;
function hanScore(ch: string, enc: Cjk, frequent: ReadonlySet<string>): number {
  if (enc === 'euc-kr') return -1;
  const common = enc === 'big5' ? TC : enc === 'gb18030' ? SC : JA;
  if (common.has(ch)) return 4;
  if (enc === 'gb18030' && TC.has(ch)) return 3;
  return frequent.has(ch) ? 0.5 : -2;
}
function cjkScore(text: string, enc: Cjk): number {
  const ja = enc === 'shift_jis' || enc === 'euc-jp',
    frequent = (zones ??= buildZones())[enc];
  let score = 0,
    kanaRun = false;
  for (const ch of text) {
    const c = ch.codePointAt(0) as number;
    const kana = isKana(c);
    if (c < 0x80) score -= asciiPenalty(c);
    else if (c === 0xfffd) score -= 10;
    else if (c < 0xa0 || (c >= 0xe000 && c <= 0xf8ff)) score -= 8;
    else if (MARKS.has(ch)) score += 3;
    else if (kana) score += ja ? (KANA.has(ch) ? 5 : 4) + (kanaRun ? 1 : 0) : 1;
    else if (isHan(c)) score += hanScore(ch, enc, frequent);
    else if (isHangul(c)) score += enc !== 'euc-kr' ? -2 : KO.has(ch) ? 4 : frequent.has(ch) ? 0.5 : -4;
    else if (c >= 0x3130 && c <= 0x318f) score += enc === 'euc-kr' ? 1 : -1;
    else if (c === 0x3000 || (c >= 0xff01 && c <= 0xff5e)) score += 1;
    else if (c >= 0xff61 && c <= 0xff9f) score -= 2;
    else if (c >= 0xf900 && c <= 0xfaff) score -= enc === 'euc-kr' ? 1 : 3;
    else if ((c >= 0x3400 && c <= 0x4dbf) || c > 0xffff) score -= 3;
    else if (c < 0x2500 || c > 0x27bf) score -= 1;
    kanaRun = kana;
  }
  return score;
}

const LATIN = /[A-Za-z]/,
  ACCENTED = /[À-ÖØ-öø-ÿŒœŠšŽžŸ]/,
  WESTERN_MARK = /[‘’‚“”„…–—«»¿¡°€£§©®•·\xa0]/;
function latinScore(text: string): number {
  const high = (i: number): boolean => text.charCodeAt(i) >= 0x80;
  let score = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i),
      ch = text[i];
    if (c < 0x80) {
      score -= asciiPenalty(c);
      continue;
    }
    const near = (high(i - 1) ? 1 : 0) + (high(i + 1) ? 1 : 0);
    if (ACCENTED.test(ch))
      score += near === 2 ? -2 : near ? 0 : LATIN.test((text[i - 1] ?? '') + (text[i + 1] ?? '')) ? 2 : 1;
    else if (WESTERN_MARK.test(ch)) score += near ? -1 : 1;
    else score -= c < 0xa0 ? 8 : 2;
  }
  return score;
}

const isTraditional = (tag: string): boolean => /^zh[-_](tw|hk|mo|hant)/i.test(tag);
function tagsOf({ lang, locales = [] }: DecodeOptions): string[] {
  const ui = lang === 'zh' ? (locales.find(isTraditional) ?? lang) : lang;
  return (ui ? [ui, ...locales] : [...locales]).map((t) => t.toLowerCase());
}
const encodingsFor = (tag: string): Legacy[] => {
  if (isTraditional(tag)) return ['big5', 'gb18030'];
  if (tag.startsWith('zh')) return ['gb18030', 'big5'];
  if (tag.startsWith('ja')) return ['shift_jis', 'euc-jp'];
  if (tag.startsWith('ko')) return ['euc-kr'];
  return ['windows-1252'];
};

const decodeAs = (enc: string, a: Uint8Array, partial = false): string =>
  new TextDecoder(enc).decode(a, { stream: partial });

function guessLegacy(a: Uint8Array, from: number, opts: DecodeOptions): Legacy {
  const sample = a.subarray(from, from + SAMPLE),
    partial = from + SAMPLE < a.length;
  let high = 0;
  for (const b of sample) if (b >= 0x80) high++;
  const scores = LEGACY.map((enc) => {
    const text = decodeAs(enc, sample, partial);
    return { enc, score: enc === 'windows-1252' ? latinScore(text) : cjkScore(text, enc) };
  });
  const best = Math.max(...scores.map((s) => s.score)),
    close = scores.filter((s) => best - s.score <= TIE * high),
    liked = tagsOf(opts).flatMap(encodingsFor),
    rank = (enc: Legacy): number => (liked.includes(enc) ? liked.indexOf(enc) : liked.length);
  close.sort((x, y) => rank(x.enc) - rank(y.enc) || y.score - x.score);
  return close[0].enc;
}

function plausibility(text: string): number {
  let good = 0,
    n = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) as number;
    n++;
    if (isText(c) || (c >= 0xa0 && c < 0x500) || (c >= 0x2000 && c < 0x2070) || (c >= 0x3000 && c < 0x3100)) good++;
    else if (MARKS.has(ch) || SC.has(ch) || TC.has(ch) || JA.has(ch) || KO.has(ch) || (c >= 0xff01 && c <= 0xff5e))
      good++;
    else if (isHan(c) || isHangul(c)) good += 0.5;
  }
  return n ? good / n : 0;
}
function guessUtf16(a: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  const sample = a.subarray(0, SAMPLE);
  if (!sample.includes(0)) return null;
  const le = plausibility(decodeAs('utf-16le', sample, true)),
    be = plausibility(decodeAs('utf-16be', sample, true));
  return Math.max(le, be) < 0.7 ? null : le >= be ? 'utf-16le' : 'utf-16be';
}

function cutTail(a: Uint8Array): number {
  for (let k = 1; k <= 3 && k <= a.length; k++) {
    const b = a[a.length - k];
    if (b < 0x80) return 0;
    if (b >= 0xc0) return b >= 0xc2 && b <= 0xf4 && (b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : 2) > k ? k : 0;
  }
  return 0;
}
function isUtf8(a: Uint8Array, firstHigh: number): boolean {
  const tail = cutTail(a);
  if (tail === 1 && firstHigh === a.length - 1) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(a.subarray(0, a.length - tail));
    return true;
  } catch {}
  let good = 0,
    bad = 0;
  for (const ch of decodeAs('utf-8', a.subarray(firstHigh, firstHigh + SAMPLE), true))
    if (ch === '\u{fffd}') bad++;
    else if (ch.charCodeAt(0) >= 0x80) good++;
  return good > bad * 20;
}

function detect(a: Uint8Array, opts: DecodeOptions): Encoding {
  if (a[0] === 0xef && a[1] === 0xbb && a[2] === 0xbf) return 'utf-8';
  if (a[0] === 0xff && a[1] === 0xfe) return 'utf-16le';
  if (a[0] === 0xfe && a[1] === 0xff) return 'utf-16be';
  const wide = guessUtf16(a);
  if (wide) return wide;
  const firstHigh = a.findIndex((b) => b >= 0x80);
  if (firstHigh < 0) {
    for (let i = a.indexOf(0x1b); i >= 0; i = a.indexOf(0x1b, i + 1))
      if (a[i + 1] === 0x24 && (a[i + 2] === 0x40 || a[i + 2] === 0x42)) return 'iso-2022-jp';
    return 'utf-8';
  }
  return isUtf8(a, firstHigh) ? 'utf-8' : guessLegacy(a, firstHigh, opts);
}

const FIXED_LANG: Record<string, TextLang> = {
  shift_jis: 'ja',
  'euc-jp': 'ja',
  'iso-2022-jp': 'ja',
  'euc-kr': 'ko',
  'windows-1252': 'en',
};
function langOf(text: string, encoding: string, opts: DecodeOptions): TextLang {
  const fixed = FIXED_LANG[encoding];
  if (fixed) return fixed;
  let han = 0,
    kana = 0,
    hangul = 0,
    simp = 0,
    trad = 0;
  for (const ch of text.slice(0, SAMPLE)) {
    const c = ch.codePointAt(0) as number;
    if (isHan(c)) {
      han++;
      if (SIMP_ONLY.has(ch)) simp++;
      else if (TRAD_ONLY.has(ch)) trad++;
    } else if (isKana(c) && c !== 0x30fb && c !== 0x30fc) kana++;
    else if (isHangul(c)) hangul++;
  }
  if (!han && !kana && !hangul) return 'en';
  if (hangul > han && hangul >= kana) return 'ko';
  const chinese = encoding === 'gb18030' || encoding === 'big5';
  if (kana > (chinese ? han : (han + kana + hangul) * 0.15)) return 'ja';
  if (trad !== simp) return trad > simp ? 'zh-Hant' : 'zh-Hans';
  if (chinese) return encoding === 'big5' ? 'zh-Hant' : 'zh-Hans';
  const tag = tagsOf(opts).find((t) => t.startsWith('zh') || t.startsWith('ja'));
  return tag?.startsWith('ja') ? 'ja' : tag && isTraditional(tag) ? 'zh-Hant' : 'zh-Hans';
}

const supported = (label: string): boolean => {
  try {
    new TextDecoder(label);
    return true;
  } catch {
    return false;
  }
};

export function decodeText(bytes: Uint8Array, opts: DecodeOptions = {}): Decoded {
  const encoding = opts.encoding && supported(opts.encoding) ? opts.encoding : detect(bytes, opts);
  const text = decodeAs(encoding, bytes);
  return { text, encoding, lang: langOf(text, encoding, opts) };
}
