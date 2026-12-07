import type { MarketId } from './data/types';
import type { BuildUp, BuildUpCode, Check, CheckLabelKey, CheckNoteKey, CheckVars, Side, WindowDef, WindowId } from './model/flow';
import type { UniverseDef, UniverseId } from './model/universe';

/**
 * Every word the board shows, in English and Thai.
 *
 * The model (src/model) keeps writing English, which the JSON API, the MCP
 * server and the tests read. The board looks its words up here instead, by
 * key, so switching language never changes the data.
 *
 * To add a language: add it to LANGS, then give it a copy of every table
 * below (TypeScript lists what is missing).
 */

export type Lang = 'en' | 'th';
export const LANGS: Array<{ id: Lang; label: string; name: string }> = [
  { id: 'en', label: 'EN', name: 'English' },
  { id: 'th', label: 'ไทย', name: 'ภาษาไทย' },
];

export const isLang = (v: unknown): v is Lang => v === 'en' || v === 'th';

/** `{name}` placeholders filled from vars; unknown names are left as written. */
export const fill = (template: string, vars: Record<string, string | number | undefined> = {}) =>
  template.replace(/\{(\w+)\}/g, (all, k: string) => (vars[k] == null ? all : String(vars[k])));

/* ---------------------------------------------------------------- the board's own words */

const en = {
  'market.us': 'US Stocks',
  'market.crypto': 'Crypto',
  'marketLong.us': 'US stocks',
  'marketLong.crypto': 'Crypto perpetual futures',
  'brand.by': 'by {author}',
  'action.copyAi': 'Copy for AI',
  'action.copyAiTitle': 'Copy the board as text for an AI chat',
  'action.saveImage': 'Save image',
  'action.saving': 'Saving…',
  'action.theme': 'Toggle theme',
  'action.language': 'Language',
  'page.title': 'Global Order Flow · where the money is flowing',
  'frame.timesIn': 'times in {zone}',
  'frame.hint': 'Hover any line, tile or sector · click for the full reading · press / to search',
  'toast.imageFailed': 'Could not make the image in this browser. A screenshot works just as well.',
  'toast.copied': 'Copied. Paste it into ChatGPT, Claude or any AI chat and ask your question.',
  'toast.clipboardBlocked': 'Your browser blocked the clipboard. Open {url} instead.',

  'foot.howTitle': 'How to read it.',
  'foot.how': 'Every name starts at 0% at the beginning of the window. Names going up rise above the zero line and run through the green tunnel; names going down fall below it through the red one; names that barely moved end on the middle bar.',
  'foot.howCrypto': 'For crypto, the build-up label compares price with open interest (how many futures positions are open): long build-up = price up and new positions; short covering = price up as shorts close; short build-up = price down and new positions; long unwinding = price down as longs close.',
  'foot.howUs': 'For stocks, the build-up label compares the move with relative volume (today’s volume against what the stock normally trades by this time). Support and resistance are the strikes with the most option open interest: the put wall below, the call wall above.',
  'foot.dataCrypto': 'Data: Binance, Bybit or OKX public market data; Deribit options for BTC and ETH.',
  'foot.dataUs': 'Data: Yahoo Finance 5-minute bars and Cboe delayed options, fetched by your local server. Prices can be a few minutes behind.',
  'foot.notAdvice': 'For information only, not investment advice.',
  'foot.openSource': 'Free and open source (MIT): {link}.',
  'foot.inspired': 'Board idea inspired by {link} by Mr. Chartist (Indian F&O).',

  'status.demoNoServer': 'This is the <b>simulated demo market</b>. For live {what} data, start the board with <code>npm start</code> (see the README).',
  'status.demoRequested': 'This is the <b>simulated demo market</b> (prices are made up). Remove <code>?demo</code> from the address for live data.',
  'status.demoFailed': 'This is the <b>simulated demo market</b> because live data could not be loaded: {reason}.',
  'status.demoServer': 'This is the <b>simulated demo market</b> (made-up prices). For live data, stop it and run <code>npm start</code>.',
  'status.whatUs': 'S&P 500',
  'status.whatCrypto': 'crypto',
  'status.updatedNow': 'updated just now',
  'status.updatedAgo': 'updated {n} min ago',
  'status.marketOpen': 'Market open',
  'status.marketClosed': 'Market closed',
  'status.liveSession': 'live session',
  'status.lastSession': 'showing the last session',
  'status.session': '{state}: {date}, bars to {time} {zone}',
  'status.names': '{n} names',
  'status.walls': 'option walls for {n}',
  'status.live': 'Live',
  'status.perps': '{n} perpetuals · trading 24/7',

  'loading.sp500': 'Loading the S&P 500',
  'loading.progress': '{loaded} of {total} names. The first start takes a minute or two; after that the board opens instantly.',
  'loading.crypto': 'Reading the most-traded perpetual futures…',
  'loading.server': 'Connecting to the local server…',

  'search.placeholder': 'Search ticker  /',
  'search.label': 'Search a ticker or company',

  'board.up': '{n} up',
  'board.flat': '{n} flat',
  'board.down': '{n} down',
  'board.of': 'of {n}',
  'board.asOf': 'As of {time} · {window} window {scope}',
  'board.leading': '▲ Leading',
  'board.lagging': '▼ Lagging',
  'board.spread': 'SPREAD OF THE {window}',
  'board.beyond': '{n} beyond',
  'board.now': 'now',
  'board.tunnelBull': '▲ BULLISH {n}',
  'board.tunnelBear': '▼ BEARISH {n}',
  'board.rangebound': 'Rangebound {n}',
  'board.moreChips': '+{n} more',
  'board.allMoved': 'every name moved past ±{floor}%',
  'board.moreSide': 'more {side}',
  'board.sectorTitle': '{sector}: {up} up, {flat} flat, {down} down',
  'board.benchmarkTitle': '{symbol}, the benchmark',
  'board.checksTitle': '{held} of {counted} checks of conviction hold',
  'board.checksShort': '{held}/{counted} checks',
  'board.noProfile': 'no profile',

  'level.support': 'Support',
  'level.resistance': 'Resistance',
  'level.zone': 'Zone',
  'level.putWall': '(put wall)',
  'level.callWall': '(call wall)',
  'level.volumeShelf': '(volume shelf)',

  'detail.label': '{symbol} detail',
  'detail.close': 'Close',
  'detail.ledeFlat': 'Moved less than ±{floor}% {scope}, so it sits on the zero bar.',
  'detail.lede': '{buildUp} {scope}. Rank <b>#{rank}</b> of {count} {side}; <b>{held} of {counted}</b> checks of conviction hold.',
  'detail.zoneCrypto': 'Zone: where the most open interest was added with the move',
  'detail.zoneUs': 'Zone: where the most volume traded with the move',
  'detail.why': 'Why it ranks here',
  'detail.readings': 'Readings',
  'detail.buildUp': 'Build-up',
  'detail.oi': 'Open interest',
  'detail.funding': 'Funding',
  'detail.taker': 'Taker buys',
  'detail.ofVolume': '{pct}% of volume',
  'detail.rvol': 'Relative volume',
  'detail.callPut': 'Call / put volume',
  'detail.volume': 'Volume (window)',
  'detail.sector': 'Sector',
  'detail.foot': 'Readings, not advice. {source}.',
};

export type UiKey = keyof typeof en;

const th: Record<UiKey, string> = {
  'market.us': 'หุ้นสหรัฐฯ',
  'market.crypto': 'คริปโต',
  'marketLong.us': 'หุ้นสหรัฐฯ',
  'marketLong.crypto': 'คริปโต Perpetual Futures',
  'brand.by': 'โดย {author}',
  'action.copyAi': 'คัดลอกให้ AI',
  'action.copyAiTitle': 'คัดลอกกระดานเป็นข้อความ เพื่อวางในแชท AI',
  'action.saveImage': 'บันทึกรูปภาพ',
  'action.saving': 'กำลังบันทึก…',
  'action.theme': 'สลับโหมดสว่าง/มืด',
  'action.language': 'ภาษา',
  'page.title': 'Global Order Flow · เงินกำลังไหลไปทางไหน',
  'frame.timesIn': 'เวลา {zone}',
  'frame.hint': 'ชี้ที่เส้น ไทล์ หรือกลุ่มใดก็ได้ · คลิกเพื่อดูรายละเอียด · กด / เพื่อค้นหา',
  'toast.imageFailed': 'เบราว์เซอร์นี้สร้างรูปภาพไม่ได้ ใช้การจับภาพหน้าจอแทนได้เหมือนกัน',
  'toast.copied': 'คัดลอกแล้ว วางลงใน ChatGPT, Claude หรือแชท AI ใดก็ได้ แล้วพิมพ์คำถามของคุณ',
  'toast.clipboardBlocked': 'เบราว์เซอร์บล็อกคลิปบอร์ด เปิด {url} แทน',

  'foot.howTitle': 'วิธีอ่านกระดาน',
  'foot.how': 'ทุกตัวเริ่มที่ 0% ตอนต้นกรอบเวลา ตัวที่ขึ้นจะอยู่เหนือเส้นศูนย์และวิ่งผ่านอุโมงค์สีเขียว ตัวที่ลงจะอยู่ใต้เส้นศูนย์และวิ่งผ่านอุโมงค์สีแดง ส่วนตัวที่แทบไม่ขยับจะไปจบที่แถบตรงกลาง',
  'foot.howCrypto': 'สำหรับคริปโต ป้ายแรงสะสม (Build-up) เทียบราคากับ Open Interest (จำนวนสถานะฟิวเจอร์สที่เปิดค้างอยู่): เปิด Long เพิ่ม = ราคาขึ้นและมีสถานะใหม่ · ปิด Short = ราคาขึ้นขณะที่ฝั่ง Short ปิดสถานะ · เปิด Short เพิ่ม = ราคาลงและมีสถานะใหม่ · ปิด Long = ราคาลงขณะที่ฝั่ง Long ปิดสถานะ',
  'foot.howUs': 'สำหรับหุ้น ป้ายแรงสะสม (Build-up) เทียบการเคลื่อนไหวกับวอลุ่มสัมพัทธ์ (วอลุ่มวันนี้เทียบกับที่หุ้นตัวนั้นซื้อขายตามปกติ ณ เวลาเดียวกัน) แนวรับและแนวต้านคือราคาใช้สิทธิ (Strike) ที่มี Open Interest ของออปชันมากที่สุด: กำแพง Put อยู่ด้านล่าง กำแพง Call อยู่ด้านบน',
  'foot.dataCrypto': 'ข้อมูล: ข้อมูลตลาดสาธารณะจาก Binance, Bybit หรือ OKX และออปชันจาก Deribit สำหรับ BTC และ ETH',
  'foot.dataUs': 'ข้อมูล: แท่งราคา 5 นาทีจาก Yahoo Finance และข้อมูลออปชันแบบหน่วงเวลาจาก Cboe ดึงโดยเซิร์ฟเวอร์ในเครื่องของคุณ ราคาอาจช้ากว่าจริงไม่กี่นาที',
  'foot.notAdvice': 'เพื่อเป็นข้อมูลเท่านั้น ไม่ใช่คำแนะนำการลงทุน',
  'foot.openSource': 'ฟรีและเป็นโอเพนซอร์ส (MIT): {link}',
  'foot.inspired': 'แนวคิดกระดานได้แรงบันดาลใจจาก {link} โดย Mr. Chartist (F&O อินเดีย)',

  'status.demoNoServer': 'นี่คือ<b>ตลาดจำลอง</b> หากต้องการข้อมูล {what} แบบสด ให้เริ่มกระดานด้วย <code>npm start</code> (ดู README)',
  'status.demoRequested': 'นี่คือ<b>ตลาดจำลอง</b> (ราคาเป็นข้อมูลสมมติ) ลบ <code>?demo</code> ออกจากที่อยู่เว็บเพื่อดูข้อมูลสด',
  'status.demoFailed': 'นี่คือ<b>ตลาดจำลอง</b> เพราะโหลดข้อมูลสดไม่ได้: {reason}',
  'status.demoServer': 'นี่คือ<b>ตลาดจำลอง</b> (ราคาสมมติ) หากต้องการข้อมูลสด ให้หยุดแล้วรัน <code>npm start</code>',
  'status.whatUs': 'S&P 500',
  'status.whatCrypto': 'คริปโต',
  'status.updatedNow': 'อัปเดตเมื่อสักครู่',
  'status.updatedAgo': 'อัปเดตเมื่อ {n} นาทีที่แล้ว',
  'status.marketOpen': 'ตลาดเปิด',
  'status.marketClosed': 'ตลาดปิด',
  'status.liveSession': 'เซสชันสด',
  'status.lastSession': 'แสดงเซสชันล่าสุด',
  'status.session': '{state}: {date} · แท่งราคาถึง {time} {zone}',
  'status.names': '{n} ตัว',
  'status.walls': 'มีกำแพงออปชัน {n} ตัว',
  'status.live': 'สด',
  'status.perps': '{n} สัญญา Perpetual · ซื้อขาย 24/7',

  'loading.sp500': 'กำลังโหลด S&P 500',
  'loading.progress': 'โหลดแล้ว {loaded} จาก {total} ตัว การเปิดครั้งแรกใช้เวลาราวหนึ่งถึงสองนาที หลังจากนั้นกระดานจะเปิดได้ทันที',
  'loading.crypto': 'กำลังอ่านสัญญา Perpetual Futures ที่ซื้อขายมากที่สุด…',
  'loading.server': 'กำลังเชื่อมต่อเซิร์ฟเวอร์ในเครื่อง…',

  'search.placeholder': 'ค้นหาชื่อย่อ  /',
  'search.label': 'ค้นหาชื่อย่อหรือชื่อบริษัท',

  'board.up': 'ขึ้น {n}',
  'board.flat': 'ทรงตัว {n}',
  'board.down': 'ลง {n}',
  'board.of': 'จาก {n}',
  'board.asOf': 'ณ {time} · กรอบเวลา {window} {scope}',
  'board.leading': '▲ นำตลาด',
  'board.lagging': '▼ อ่อนสุด',
  'board.spread': 'การกระจายตัว · {window}',
  'board.beyond': 'เกินขอบ {n}',
  'board.now': 'ตอนนี้',
  'board.tunnelBull': '▲ ขาขึ้น {n}',
  'board.tunnelBear': '▼ ขาลง {n}',
  'board.rangebound': 'ไซด์เวย์ {n}',
  'board.moreChips': 'อีก {n}',
  'board.allMoved': 'ทุกตัวเคลื่อนไหวเกิน ±{floor}%',
  'board.moreSide': '{side}อื่นๆ',
  'board.sectorTitle': '{sector}: ขึ้น {up}, ทรงตัว {flat}, ลง {down}',
  'board.benchmarkTitle': '{symbol} ดัชนีอ้างอิง',
  'board.checksTitle': 'ผ่าน {held} จาก {counted} เกณฑ์ยืนยัน',
  'board.checksShort': 'ผ่าน {held}/{counted} เกณฑ์',
  'board.noProfile': 'ไม่มีโปรไฟล์',

  'level.support': 'แนวรับ',
  'level.resistance': 'แนวต้าน',
  'level.zone': 'โซน',
  'level.putWall': '(กำแพง Put)',
  'level.callWall': '(กำแพง Call)',
  'level.volumeShelf': '(ชั้นวอลุ่ม)',

  'detail.label': 'รายละเอียด {symbol}',
  'detail.close': 'ปิด',
  'detail.ledeFlat': 'เคลื่อนไหวน้อยกว่า ±{floor}% {scope} จึงอยู่บนแถบศูนย์',
  'detail.lede': '{buildUp} {scope} · อันดับ <b>#{rank}</b> จาก {count} ตัวในฝั่ง{side} · ผ่าน <b>{held} จาก {counted}</b> เกณฑ์ยืนยัน',
  'detail.zoneCrypto': 'โซน: ช่วงที่ Open Interest เพิ่มขึ้นมากที่สุดไปตามการเคลื่อนไหว',
  'detail.zoneUs': 'โซน: ช่วงที่มีวอลุ่มซื้อขายมากที่สุดไปตามการเคลื่อนไหว',
  'detail.why': 'ทำไมจึงอยู่อันดับนี้',
  'detail.readings': 'ค่าที่อ่านได้',
  'detail.buildUp': 'แรงสะสม',
  'detail.oi': 'Open Interest',
  'detail.funding': 'อัตรา Funding',
  'detail.taker': 'แรงซื้อ Taker',
  'detail.ofVolume': '{pct}% ของวอลุ่ม',
  'detail.rvol': 'วอลุ่มสัมพัทธ์',
  'detail.callPut': 'วอลุ่ม Call / Put',
  'detail.volume': 'วอลุ่ม (ในกรอบเวลา)',
  'detail.sector': 'กลุ่ม',
  'detail.foot': 'ค่าที่อ่านได้ ไม่ใช่คำแนะนำการลงทุน · {source}',
};

const UI: Record<Lang, Record<UiKey, string>> = { en, th };

/* ---------------------------------------------------------------- words that come from the model */

const TH_WINDOW_LABEL: Record<WindowId, string> = { '24h': '24 ชม.', '4h': '4 ชม.', '1h': '1 ชม.', day: 'รายวัน', '15m': '15 นาที' };

const SCOPE: Record<Lang, Record<WindowId, string>> = {
  en: {
    '24h': 'over the last 24 hours',
    '4h': 'over the last 4 hours',
    '1h': 'over the last hour',
    day: 'since the previous close',
    '15m': 'over the last 15 minutes',
  },
  th: {
    '24h': 'ในช่วง 24 ชั่วโมงที่ผ่านมา',
    '4h': 'ในช่วง 4 ชั่วโมงที่ผ่านมา',
    '1h': 'ในช่วง 1 ชั่วโมงที่ผ่านมา',
    day: 'นับจากราคาปิดครั้งก่อน',
    '15m': 'ในช่วง 15 นาทีที่ผ่านมา',
  },
};

/** "The last ___ agrees": the shorter window, as a span of time. */
const SPAN: Record<Lang, Record<WindowId, string>> = {
  en: { '24h': '24h', '4h': '4h', '1h': 'hour', day: 'Day', '15m': '15 minutes' },
  th: { '24h': '24 ชั่วโมง', '4h': '4 ชั่วโมง', '1h': '1 ชั่วโมง', day: 'ทั้งวัน', '15m': '15 นาที' },
};

const TH_BUILDUP: Record<BuildUpCode, string> = {
  LONG_BUILD: 'เปิด Long เพิ่ม',
  SHORT_COVER: 'ปิด Short',
  SHORT_BUILD: 'เปิด Short เพิ่ม',
  LONG_UNWIND: 'ปิด Long',
  ACCUMULATION: 'ซื้อด้วยวอลุ่มหนาแน่น',
  DRIFT_UP: 'ขึ้นด้วยวอลุ่มเบาบาง',
  DISTRIBUTION: 'ขายด้วยวอลุ่มหนาแน่น',
  DRIFT_DOWN: 'ลงด้วยวอลุ่มเบาบาง',
  NEUTRAL: 'การมีส่วนร่วมไม่เปลี่ยน',
};

/** Short build-up words for tiles. */
const SHORT_BUILDUP: Record<Lang, Record<BuildUpCode, string>> = {
  en: {
    LONG_BUILD: 'Long build-up',
    SHORT_COVER: 'Short covering',
    SHORT_BUILD: 'Short build-up',
    LONG_UNWIND: 'Long unwinding',
    ACCUMULATION: 'Heavy buying',
    DRIFT_UP: 'Quiet rise',
    DISTRIBUTION: 'Heavy selling',
    DRIFT_DOWN: 'Quiet dip',
    NEUTRAL: 'No new positions',
  },
  th: {
    LONG_BUILD: 'เปิด Long เพิ่ม',
    SHORT_COVER: 'ปิด Short',
    SHORT_BUILD: 'เปิด Short เพิ่ม',
    LONG_UNWIND: 'ปิด Long',
    ACCUMULATION: 'แรงซื้อหนัก',
    DRIFT_UP: 'ขึ้นเงียบๆ',
    DISTRIBUTION: 'แรงขายหนัก',
    DRIFT_DOWN: 'ย่อเงียบๆ',
    NEUTRAL: 'ไม่มีสถานะใหม่',
  },
};

const SIDE: Record<Lang, Record<Side, string>> = {
  en: { bullish: 'Bullish', bearish: 'Bearish', rangebound: 'Rangebound' },
  th: { bullish: 'ขาขึ้น', bearish: 'ขาลง', rangebound: 'ไซด์เวย์' },
};

/** Sector names by id (US and crypto ids never collide). */
const TH_SECTOR: Record<string, string> = {
  tech: 'เทคโนโลยี',
  comm: 'สื่อสาร',
  discretionary: 'สินค้าฟุ่มเฟือย',
  staples: 'สินค้าจำเป็น',
  financials: 'การเงิน',
  health: 'สุขภาพ',
  industrials: 'อุตสาหกรรม',
  energy: 'พลังงาน',
  materials: 'วัตถุดิบ',
  utilities: 'สาธารณูปโภค',
  realestate: 'อสังหาฯ',
  etf: 'ETF ดัชนี',
  popular: 'ยอดนิยม (นอก S&P)',
  majors: 'เหรียญหลัก',
  l1: 'Layer 1',
  l2: 'Layer 2',
  defi: 'DeFi',
  meme: 'มีม',
  ai: 'AI',
  rwa: 'RWA และ Oracle',
  exchange: 'เอ็กซ์เชนจ์',
  payments: 'การชำระเงิน',
  other: 'อื่นๆ',
};

const TH_UNIVERSE: Record<UniverseId, { label: string; hint: string }> = {
  top50: { label: 'ท็อป 50', hint: '50 ตัวที่ซื้อขายมากที่สุดวันนี้' },
  top100: { label: 'ท็อป 100', hint: '100 ตัวที่ซื้อขายมากที่สุดวันนี้' },
  sp500: { label: 'S&P 500', hint: 'หุ้น S&P 500 ทุกตัว รวม ETF ดัชนี' },
  all: { label: 'ทั้งหมด', hint: 'S&P 500 รวมหุ้นยอดนิยมนอกดัชนี' },
  top20: { label: 'ท็อป 20', hint: '20 สัญญา Perpetual ที่ซื้อขายมากที่สุด' },
  top40: { label: 'ท็อป 40', hint: '40 สัญญา Perpetual ที่ซื้อขายมากที่สุด' },
  top80: { label: 'ท็อป 80', hint: '80 สัญญา Perpetual ที่ซื้อขายมากที่สุด' },
};

/** Data sources and notes the feeds write, and reasons the board fell back to the demo. */
const TH_PHRASES: Record<string, string> = {
  'Demo market': 'ตลาดจำลอง',
  'Demo session': 'เซสชันจำลอง',
  'US stocks': 'หุ้นสหรัฐฯ',
  'simulated prices': 'ราคาจำลอง',
  'Yahoo Finance 5-min bars · Cboe options': 'แท่ง 5 นาทีจาก Yahoo Finance · ออปชันจาก Cboe',
  'no local server': 'ไม่พบเซิร์ฟเวอร์ในเครื่อง',
  'no source': 'ไม่มีแหล่งข้อมูล',
  'the server could not load this market': 'เซิร์ฟเวอร์โหลดตลาดนี้ไม่ได้',
  'the US board is turned off in the settings': 'กระดานหุ้นสหรัฐฯ ถูกปิดไว้ในการตั้งค่า',
  'the crypto board is turned off in the settings': 'กระดานคริปโตถูกปิดไว้ในการตั้งค่า',
};
const TH_PREFIXES: Array<[string, string]> = [
  ['the exchanges are not reachable from this network', 'เข้าถึงเอ็กซ์เชนจ์จากเครือข่ายนี้ไม่ได้'],
];

/* ---------------------------------------------------------------- checks of conviction */

const CHECK_LABEL: Record<Lang, Record<CheckLabelKey, string>> = {
  en: {
    freshOi: 'New positions opened with the move',
    freshVolume: 'Heavy volume behind the move',
    confirm: 'The last {span} agrees',
    buyersLead: 'Aggressive buyers lead',
    sellersLead: 'Aggressive sellers lead',
    optionsLean: 'Options traders lean the same way',
    market: '{benchmark} moves the same way',
    sector: 'The sector agrees',
  },
  th: {
    freshOi: 'มีการเปิดสถานะใหม่ไปตามการเคลื่อนไหว',
    freshVolume: 'มีวอลุ่มหนาแน่นหนุนการเคลื่อนไหว',
    confirm: '{span}ล่าสุดไปทางเดียวกัน',
    buyersLead: 'ฝั่งซื้อเชิงรุก (Taker) นำ',
    sellersLead: 'ฝั่งขายเชิงรุก (Taker) นำ',
    optionsLean: 'นักเทรดออปชันเอนไปทางเดียวกัน',
    market: '{benchmark} ไปทางเดียวกัน',
    sector: 'กลุ่มไปทางเดียวกัน',
  },
};

const CHECK_NOTE: Record<Lang, Record<CheckNoteKey, string>> = {
  en: {
    noOiHistory: 'no open interest history from the venue',
    oiWithPrice: 'open interest {pct} with price {price}',
    noVolumeHistory: 'no volume history to compare with',
    rvol: 'volume at {rvol}× its usual pace for this time of day',
    notEnoughBars: 'not enough bars yet',
    moveOver: '{pct} {scope}',
    noTaker: 'this venue does not report taker volume',
    takerShare: '{share}% of volume was market buys',
    noOptions: 'no options volume for this name',
    callPut: 'call/put volume {cp} against a board median of {median}',
    isBenchmark: 'this is the benchmark',
    benchmarkMissing: '{benchmark} is not on the board',
    benchmarkMove: '{benchmark} {pct} {scope}',
    sectorTooSmall: 'too few names in the sector to say',
    sectorMedian: '{sector} median {pct}',
  },
  th: {
    noOiHistory: 'เอ็กซ์เชนจ์ไม่มีประวัติ Open Interest',
    oiWithPrice: 'Open Interest {pct} ขณะที่ราคา {price}',
    noVolumeHistory: 'ไม่มีประวัติวอลุ่มให้เปรียบเทียบ',
    rvol: 'วอลุ่มอยู่ที่ {rvol}× ของระดับปกติในช่วงเวลานี้ของวัน',
    notEnoughBars: 'ยังมีแท่งราคาไม่พอ',
    moveOver: '{pct} {scope}',
    noTaker: 'เอ็กซ์เชนจ์นี้ไม่รายงานวอลุ่ม Taker',
    takerShare: '{share}% ของวอลุ่มเป็นคำสั่งซื้อแบบ Market',
    noOptions: 'ไม่มีวอลุ่มออปชันสำหรับตัวนี้',
    callPut: 'วอลุ่ม Call/Put {cp} เทียบกับค่ามัธยฐานของกระดาน {median}',
    isBenchmark: 'ตัวนี้คือดัชนีอ้างอิง',
    benchmarkMissing: '{benchmark} ไม่อยู่บนกระดาน',
    benchmarkMove: '{benchmark} {pct} {scope}',
    sectorTooSmall: 'มีตัวในกลุ่มน้อยเกินไปที่จะสรุป',
    sectorMedian: 'ค่ามัธยฐานกลุ่ม{sector} {pct}',
  },
};

/* ---------------------------------------------------------------- the text brief (Copy for AI, /api/flow?format=text) */

export interface BriefWords {
  title: (market: MarketId, universe: string, window: string, scope: string) => string;
  asOf: (when: string, closed: boolean, source: string) => string;
  breadth: (up: number, flat: number, down: number, total: number, benchmark: string, pct: string) => string;
  sectors: string;
  sectorLine: (sector: string, pct: string, up: number, flat: number, down: number) => string;
  bullish: string;
  bearish: string;
  checks: (held: number, counted: number) => string;
  key: Record<MarketId, string>;
  disclaimer: string;
}

export const BRIEF: Record<Lang, BriefWords> = {
  en: {
    title: (m, u, w, s) => `GLOBAL ORDER FLOW: ${m === 'us' ? 'US STOCKS' : 'CRYPTO PERPETUALS'} (${u}, ${w} window, ${s})`,
    asOf: (when, closed, source) => `As of ${when}${closed ? ' (market closed: last session)' : ''}. Source: ${source}.`,
    breadth: (up, flat, down, total, b, pct) => `Breadth: ${up} bullish, ${flat} flat, ${down} bearish of ${total}. Benchmark ${b} ${pct}.`,
    sectors: 'SECTORS (median move):',
    sectorLine: (s, pct, up, flat, down) => `  ${s.padEnd(20)} ${pct.padStart(8)}  up ${up} / flat ${flat} / down ${down}`,
    bullish: 'STRONGEST BULLISH (move + participation + checks):',
    bearish: 'STRONGEST BEARISH:',
    checks: (held, counted) => `${held}/${counted} checks`,
    key: {
      crypto: 'Key: build-up reads price against open interest (long build-up = price up + OI up; short covering = up + OI down; short build-up = down + OI up; long unwinding = down + OI down). S/R = support/resistance from option walls (BTC, ETH) or volume shelves.',
      us: 'Key: build-up reads price against relative volume (RVOL = volume vs its usual pace for the time of day). S/R = put wall / call wall from listed option open interest, or volume shelves. Checks: participation, shorter window agrees, options or aggressor flow, benchmark agrees, sector agrees.',
    },
    disclaimer: 'Readings for information only, not investment advice.',
  },
  th: {
    title: (m, u, w, s) => `GLOBAL ORDER FLOW: ${m === 'us' ? 'หุ้นสหรัฐฯ' : 'คริปโต PERPETUAL FUTURES'} (${u}, กรอบเวลา ${w}, ${s})`,
    asOf: (when, closed, source) => `ณ ${when}${closed ? ' (ตลาดปิด: แสดงเซสชันล่าสุด)' : ''} · แหล่งข้อมูล: ${source}`,
    breadth: (up, flat, down, total, b, pct) => `ภาพรวมตลาด: ขาขึ้น ${up}, ทรงตัว ${flat}, ขาลง ${down} จากทั้งหมด ${total} ตัว · ดัชนีอ้างอิง ${b} ${pct}`,
    sectors: 'กลุ่ม (ค่ามัธยฐานของการเคลื่อนไหว):',
    sectorLine: (s, pct, up, flat, down) => `  ${s}  ${pct}  ขึ้น ${up} / ทรงตัว ${flat} / ลง ${down}`,
    bullish: 'ขาขึ้นที่แข็งแกร่งที่สุด (การเคลื่อนไหว + การมีส่วนร่วม + เกณฑ์ยืนยัน):',
    bearish: 'ขาลงที่แข็งแกร่งที่สุด:',
    checks: (held, counted) => `ผ่าน ${held}/${counted} เกณฑ์`,
    key: {
      crypto: 'คำอธิบาย: แรงสะสม (Build-up) อ่านจากราคาเทียบกับ Open Interest (เปิด Long เพิ่ม = ราคาขึ้น + OI เพิ่ม; ปิด Short = ราคาขึ้น + OI ลด; เปิด Short เพิ่ม = ราคาลง + OI เพิ่ม; ปิด Long = ราคาลง + OI ลด) · S/R = แนวรับ/แนวต้านจากกำแพงออปชัน (BTC, ETH) หรือชั้นวอลุ่ม',
      us: 'คำอธิบาย: แรงสะสม (Build-up) อ่านจากราคาเทียบกับวอลุ่มสัมพัทธ์ (RVOL = วอลุ่มเทียบกับระดับปกติ ณ ช่วงเวลาเดียวกันของวัน) · S/R = กำแพง Put / กำแพง Call จาก Open Interest ของออปชัน หรือชั้นวอลุ่ม · เกณฑ์ยืนยัน: การมีส่วนร่วม, กรอบเวลาที่สั้นกว่าไปทางเดียวกัน, ออปชันหรือแรงซื้อขายเชิงรุก, ดัชนีอ้างอิงไปทางเดียวกัน, กลุ่มไปทางเดียวกัน',
    },
    disclaimer: 'เป็นค่าที่อ่านได้เพื่อเป็นข้อมูลเท่านั้น ไม่ใช่คำแนะนำการลงทุน',
  },
};

/* ---------------------------------------------------------------- one language's words */

function words(lang: Lang) {
  const isEn = lang === 'en';
  const ui = UI[lang];
  const sector = (id: string | undefined, fallback = '') => (isEn || !id ? fallback : TH_SECTOR[id] ?? fallback);
  const scope = (w: WindowDef | WindowId) => {
    const id = typeof w === 'string' ? w : w.id;
    return isEn && typeof w !== 'string' ? w.scope : SCOPE[lang][id];
  };
  const checkVars = (v: CheckVars, fallbackSector = '') => ({
    ...v,
    span: v.window ? SPAN[lang][v.window] : undefined,
    scope: v.window ? SCOPE[lang][v.window] : undefined,
    sector: v.sector ? (isEn ? fallbackSector : TH_SECTOR[v.sector] ?? fallbackSector) : undefined,
  });

  return {
    lang,
    /** For Intl date formatting. */
    locale: isEn ? 'en-US' : 'th-TH',
    raw: (key: UiKey) => ui[key],
    t: (key: UiKey, vars?: Record<string, string | number | undefined>) => fill(ui[key], vars),
    market: (m: MarketId) => ui[m === 'us' ? 'market.us' : 'market.crypto'],
    marketLong: (m: MarketId) => ui[m === 'us' ? 'marketLong.us' : 'marketLong.crypto'],
    windowLabel: (w: WindowDef) => (isEn ? w.label : TH_WINDOW_LABEL[w.id] ?? w.label),
    windowScope: scope,
    universe: (u: UniverseDef) => (isEn ? { label: u.label, hint: u.hint } : TH_UNIVERSE[u.id] ?? { label: u.label, hint: u.hint }),
    buildUp: (b: BuildUp) => (isEn ? b.label : TH_BUILDUP[b.code] ?? b.label),
    shortBuildUp: (code: BuildUpCode) => SHORT_BUILDUP[lang][code],
    /** "Bullish"; in a sentence ("of 42 bullish") English wants lower case. */
    side: (s: Side, inSentence = false) => (isEn && inSentence ? s : SIDE[lang][s]),
    sector,
    /** A data source, note or fallback reason written by the feeds; unknown text is left as is. */
    phrase: (text: string) => {
      if (isEn) return text;
      if (TH_PHRASES[text]) return TH_PHRASES[text];
      for (const [from, to] of TH_PREFIXES) if (text.startsWith(from)) return to + text.slice(from.length);
      return text;
    },
    checkLabel: (c: Check) => (isEn ? c.label : fill(CHECK_LABEL[lang][c.say.label], checkVars(c.say.vars))),
    checkNote: (c: Check, sectorLabel = '') => (isEn ? c.note : fill(CHECK_NOTE[lang][c.say.note], checkVars(c.say.vars, sectorLabel))),
  };
}

export type Words = ReturnType<typeof words>;

const ALL: Record<Lang, Words> = { en: words('en'), th: words('th') };

export const wordsFor = (lang: Lang): Words => ALL[lang];

/** The template tables, for the tests. */
export const TABLES = { UI, CHECK_LABEL, CHECK_NOTE, SCOPE, SPAN };
