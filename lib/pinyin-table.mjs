// Zero-dependency Mandarin pinyin & initial lookup using V8/ICU zh-CN-u-co-pinyin collation.
// Covers all 20,892 CJK Unified Ideographs (U+4E00..U+9FA5) with 411 verified boundary anchors
// plus a compact polyphone map for high-frequency tech/everyday multi-reading characters.

const ANCHOR_SPEC = '吖a 哎ai 安an 肮ang 凹ao 丷ba 挀bai 扳ban 邦bang 勹bao 卑bei 奔ben 伻beng 屄bi 边bian 灬biao 憋bie 汃bin 冫bing 癶bo 峬bu 嚓ca 偲cai 参can 仓cang 撡cao 冊ce 嵾cen 曽ceng 叉cha 芆chai 辿chan 伥chang 抄chao 车che 抻chen 阷cheng 吃chi 充chong 抽chou 出chu 歘chua 揣chuai 巛chuan 刅chuang 吹chui 旾chun 逴chuo 呲ci 匆cong 凑cou 粗cu 汆cuan 崔cui 邨cun 搓cuo 咑da 呆dai 丹dan 当dang 刀dao 嘚de 扥den 灯deng 氐di 嗲dia 敁dian 刁diao 爹die 丁ding 丟diu 东dong 吺dou 厾du 耑duan 垖dui 吨dun 多duo 妸e 诶ei 奀en 鞥eng 儿er 发fa 帆fan 匚fang 飞fei 分fen 丰feng 覅fiao 仏fo 紑fou 夫fu 旮ga 侅gai 甘gan 冈gang 皋gao 戈ge 给gei 根gen 刯geng 工gong 勾gou 估gu 瓜gua 乖guai 关guan 光guang 归gui 丨gun 呙guo 哈ha 咍hai 佄han 夯hang 茠hao 诃he 黒hei 拫hen 亨heng 噷hm 叿hong 齁hou 乎hu 花hua 怀huai 欢huan 巟huang 灰hui 昏hun 吙huo 丌ji 加jia 戋jian 江jiang 艽jiao 阶jie 巾jin 坕jing 冂jiong 丩jiu 凥ju 姢juan 噘jue 军jun 咔ka 开kai 刊kan 忼kang 尻kao 匼ke 剋kei 肎ken 劥keng 空kong 抠kou 扝ku 夸kua 蒯kuai 宽kuan 匡kuang 亏kui 坤kun 扩kuo 垃la 来lai 兰lan 啷lang 捞lao 仂le 勒lei 崚leng 哩li 俩lia 奁lian 良liang 撩liao 毟lie 拎lin 伶ling 溜liu 囖lo 龙long 瞜lou 噜lu 娈luan 掠lue 抡lun 啰luo 呣m 妈ma 埋mai 嫚man 牤mang 猫mao 嚒me 呅mei 椚men 擝meng 咪mi 宀mian 喵miao 乜mie 民min 名ming 谬miu 摸mo 哞mou 毪mu 拏na 腉nai 囡nan 囔nang 孬nao 疒ne 娞nei 恁nen 能neng 嗯ng 妮ni 拈nian 娘niang 鸟niao 捏nie 囜nin 宁ning 妞niu 农nong 羺nou 奴nu 奻nuan 疟nue 黁nun 郍nuo 喔o 讴ou 妑pa 拍pai 眅pan 乓pang 抛pao 呸pei 喷pen 匉peng 丕pi 囨pian 剽piao 氕pie 姘pin 乒ping 钋po 剖pou 仆pu 七qi 掐qia 千qian 呛qiang 悄qiao 苆qie 亲qin 靑qing 卭qiong 丘qiu 区qu 奍quan 炔que 夋qun 呥ran 穣rang 娆rao 惹re 人ren 扔reng 日ri 戎rong 厹rou 邚ru 挼rua 堧ruan 婑rui 瞤run 捼ruo 仨sa 毢sai 三san 桒sang 掻sao 閪se 森sen 僧seng 杀sha 筛shai 山shan 伤shang 弰shao 奢she 谁shei 申shen 升sheng 尸shi 収shou 书shu 刷shua 衰shuai 闩shuan 双shuang 脽shui 吮shun 说shuo 厶si 忪song 凁sou 苏su 狻suan 夊sui 孙sun 唆suo 他ta 囼tai 坍tan 汤tang 夲tao 忑te 熥teng 剔ti 天tian 旫tiao 帖tie 厅ting 囲tong 偷tou 凸tu 湍tuan 推tui 吞tun 乇tuo 屲wa 歪wai 弯wan 尢wang 危wei 昷wen 翁weng 挝wo 乌wu 夕xi 呷xia 仙xian 乡xiang 灱xiao 些xie 心xin 星xing 凶xiong 休xiu 吁xu 吅xuan 削xue 坃xun 丫ya 恹yan 央yang 幺yao 倻ye 一yi 囙yin 应ying 哟yo 佣yong 优you 込yu 囦yuan 曰yue 晕yun 帀za 災zai 兂zan 匨zang 傮zao 则ze 贼zei 怎zen 増zeng 扎zha 夈zhai 枬zhan 张zhang 佋zhao 蜇zhe 贞zhen 凧zheng 之zhi 中zhong 州zhou 朱zhu 抓zhua 跩zhuai 专zhuan 妆zhuang 隹zhui 宒zhun 拙zhuo 乲zi 宗zong 邹zou 租zu 钻zuan 厜zui 尊zun 嘬zuo';

const POLYPHONES = {
  '重': ['chong', 'zhong'],
  '调': ['tiao', 'diao'],
  '行': ['xing', 'hang'],
  '长': ['chang', 'zhang'],
  '传': ['chuan', 'zhuan'],
  '参': ['can', 'shen'],
  '校': ['jiao', 'xiao'],
  '弹': ['tan', 'dan'],
  '度': ['du', 'duo'],
  '便': ['bian', 'pian'],
  '还': ['hai', 'huan'],
  '省': ['sheng', 'xing'],
  '藏': ['cang', 'zang'],
  '率': ['lv', 'shuai'],
  '模': ['mo', 'mu'],
  '露': ['lu', 'lou'],
  '卡': ['ka', 'qia'],
  '乐': ['le', 'yue'],
  '差': ['cha', 'chai'],
  '单': ['dan', 'shan'],
  '给': ['gei', 'ji'],
  '降': ['jiang', 'xiang'],
  '着': ['zhe', 'zhao', 'zhuo'],
  '数': ['shu'],
  '查': ['cha'],
  '解': ['jie'],
  '间': ['jian'],
  '应': ['ying'],
  '处': ['chu'],
  '分': ['fen'],
  '种': ['zhong']
};

const ANCHORS = ANCHOR_SPEC.split(' ').map(entry => [entry[0], entry.slice(1)]);

let collator = null;
try {
  collator = new Intl.Collator('zh-CN-u-co-pinyin', { sensitivity: 'base' });
} catch {
  try {
    collator = new Intl.Collator('zh-CN', { sensitivity: 'base' });
  } catch {
    collator = null;
  }
}

const CHAR_CACHE = new Map();

function isHanzi(code) {
  return code >= 0x4e00 && code <= 0x9fa5;
}

export function charPinyins(ch) {
  if (!ch) return [];
  const cached = CHAR_CACHE.get(ch);
  if (cached) return cached;

  const code = ch.charCodeAt(0);
  if (!isHanzi(code)) return [];

  if (Object.hasOwn(POLYPHONES, ch)) {
    const list = POLYPHONES[ch];
    CHAR_CACHE.set(ch, list);
    return list;
  }

  if (!collator) return [];

  let lo = 0;
  let hi = ANCHORS.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (collator.compare(ANCHORS[mid][0], ch) <= 0) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const result = ans >= 0 ? [ANCHORS[ans][1]] : [];
  CHAR_CACHE.set(ch, result);
  return result;
}

export function buildPinyinIndex(text, { maxVariants = 6 } = {}) {
  const str = String(text || '');
  if (!str) return { fullVariants: [], initialVariants: [] };

  let fullAcc = [''];
  let initAcc = [''];
  let hasHanzi = false;

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const code = ch.charCodeAt(0);
    if (isHanzi(code)) {
      hasHanzi = true;
      const pys = charPinyins(ch);
      if (!pys.length) continue;
      if (pys.length === 1 || fullAcc.length >= maxVariants) {
        const py = pys[0];
        const init = py[0] || '';
        for (let j = 0; j < fullAcc.length; j++) {
          fullAcc[j] += py;
          initAcc[j] += init;
        }
      } else {
        const nextFull = [];
        const nextInit = [];
        for (let j = 0; j < fullAcc.length; j++) {
          for (const py of pys) {
            if (nextFull.length >= maxVariants) break;
            nextFull.push(fullAcc[j] + py);
            nextInit.push(initAcc[j] + (py[0] || ''));
          }
        }
        fullAcc = nextFull;
        initAcc = nextInit;
      }
    } else if (/[a-zA-Z0-9]/.test(ch)) {
      const low = ch.toLowerCase();
      for (let j = 0; j < fullAcc.length; j++) {
        fullAcc[j] += low;
        initAcc[j] += low;
      }
    }
  }

  if (!hasHanzi) return { fullVariants: [], initialVariants: [] };
  return {
    fullVariants: [...new Set(fullAcc)],
    initialVariants: [...new Set(initAcc)]
  };
}
