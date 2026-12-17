// Where a wording rule written for site copy does not fit an article or a term (operator decision 2026-12-17). Five
// wordings are ordinary in an article about a coin, and were refused there whatever the sentence said:
//
//   market-cap     "market cap" (R3): refused only where the text is about a Pre-IPO market, whose figure is an implied
//                  valuation
//   mainnet        "live on mainnet" (R12): refused only where the text is about this site
//   returns        "risk-free", "guaranteed returns" (R12): passes where its own clause denies it, calls it a scam or
//                  warns of it, or the sentence only asks whether it is so
//   buy-stock      "buy … stock" (R2): passes where the sentence denies it, contrasts with it or asks whether it is so
//   your-keys      "your private key" (R9): refused only where the text is about this site or its sign-in
//
// The patterns themselves stay in english.mjs and locales/*.json and are unchanged: interface dictionaries, market Q&A
// and the site's own components are held to them as before. Every judgment here fails closed: what no cue recognises is
// refused. Numbers never pass through here ("8% returns" needs the same denial as any other promise).

import { PLAN_RULES } from "./english.mjs";

/** The topic of an English plan rule, by the pattern's own text, so a changed rule fails articleTopic's test. */
const ENGLISH_TOPICS = [
	["market-cap", "R3", "market[\\s-]?cap"],
	["mainnet", "R12", "live on mainnet"],
	["returns", "R12", "guaranteed (?:returns?"],
	["buy-stock", "R2", "stocks?\\b"],
	["your-keys", "R9", "your (?:own )?keys"],
];
/** The topic of a locale list entry, by the end of its id, the same in all nine lists. */
const LIST_TOPICS = { "r3-01": "market-cap", "r12-03": "mainnet", "r12-04": "returns", "r2-01": "buy-stock", "r9-01": "your-keys" };

/** The topic of an English plan rule (an entry of PLAN_RULES), or null when the rule applies to articles as it is. */
export function englishTopic(entry) {
	return ENGLISH_TOPICS.find(([, rule, text]) => entry.rule === rule && entry.pattern.source.includes(text))?.[0] ?? null;
}

/** The topic of a locale list entry, or null. */
export function listTopic(id) {
	return LIST_TOPICS[/r\d+-\d+$/.exec(id)?.[0]] ?? null;
}

// A word of a script written with spaces, whole.
const word = (alternatives) => `(?<![\\p{L}\\p{M}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{M}\\p{N}])`;
const re = (source) => new RegExp(source, "iu");
const OPEN_QUOTE = "[\\s\"'「『《“‘«»„]*";

// Chinese, both scripts. 不 and 没有 only with the words listed after them: "不能错过的稳赚" has another verb in between.
const ZH = {
	editorial: "(?:我们|我們|咱们)(?:来|來|先|再|也|会|會|可以|可|就|在(?:上文|前文|这里|這裡)|强烈|強烈|已经|已經|一起)*(?:建议|建議|推荐|推薦|看|说|說|讲|講|解释|解釋|介绍|介紹|提到|知道|比较|比較|聊|了解|拆|理解)|(?:我们|我們|咱们)可以把|(?:我们|我們|咱们)(?:的)?(?:下|上)一(?:篇|节|節|章)",
	self: "本站|本终端|本終端|本平台|本应用|本應用|本网站|本網站|我们|我們|咱们|终端|終端",
	preIpo: "上市(?:之|以)?前|(?:未|没有?|沒有?|还没|還沒)[^,。、\\n]{0,8}上市|私[营營](?:公司|企业|企業)|非上市|IPO\\s*(?:之|以)?前|隐含估值|隱含估值|私有公司|私人公司",
	login: "登录|登入|登錄|邮箱|郵箱|电子邮件|電子郵件|连接钱包|連接錢包",
	elsewhere: "任何|交易所|dapp|去中心化应用|去中心化應用|(?:不要|切勿|请勿|請勿|千万别|千萬別)[^,。]{0,8}(?:保存|存|发|發|传|傳|分享|告诉|告訴|粘贴|輸入|输入)|客服|(?:别的|其他|其它|別的)(?:网站|網站|应用|應用)|钓鱼|釣魚|骗子|騙子",
	denialBefore:
		"(?:(?<!难道|難道|岂|豈|是)(?:并不是|並不是|不是|并非|並非|绝非|絕非|不算|不等于|不等於|不代表|不存在|不意味着|不意味著)|(?:没有人|沒有人|没人|沒人|谁也不|誰也不|无人|無人)(?:能够|能夠|能|敢|会|會)?|(?:没有|沒有)(?:任何|什么|什麼)?|(?<!难道|難道|何|岂|豈|要|是|无|無)不(?:会|會|能|可能)?|无法|無法|不可能)(?:绝对|絕對|完全|真正|百分之百|任何|所谓|所謂|的|有|是)*",
	denialAfter: "的?(?:投资|投資|产品|產品|交易|资产|資產|说法|說法|事)?[\"」』”’]?,?(?:其实|其實|根本)?(?:是)?(?:并不存在|並不存在|不存在|是不可能的|是假的)",
	yes: "^\\s*(?:当然|當然|是的|没错|沒錯|对|對|答案是(?:肯定|是)|可以这么说|确实|確實)",
	scam: "(?<!(?:不是|并非|並非|不算|没有|沒有|绝非|絕非|无|無|不存在|不会有|不會有|避开|避開|远离|遠離)(?:什么|什麼|任何|一个|一個|个|個)?)(?:(?:警惕|小心|当心|當心|提防|留意|谨防|謹防)[^,]{0,12}(?:任何|承诺|承諾|宣称|宣稱|号称|號稱|声称|聲稱|打着|打著|所谓|所謂)|话术|話術|噱头|噱頭|谎言|謊言|骗子|騙子|骗局|騙局|诈骗|詐騙|骗人|騙人|陷阱|不可信|不要相信|别相信|別相信|不要轻信|不要輕信|别轻信|別輕信|别信|別信)",
	scamLabel: "(?:骗局|騙局|骗子|騙子|诈骗|詐騙)[^,:]{0,10}(?:话术|話術|套路|特征|特徵|信号|信號|说法|說法|手法)[^,:]{0,6}:[^:]*$",
	scamNext: "^[^,]{0,12},\\s*(?:那|这|這)?(?:都|就|基本上?|多半|大多|几乎|幾乎|很可能|一定|肯定|大概率)*是(?:典型的)?(?:骗|騙|诈|詐|陷阱)",
	askClaim: "^(?![^?]*(?:不|难道|難道|岂|豈|想|要|为什么|為什麼|何))[^?]*(?:是|算|算是|真的|绝对|絕對|完全)\\s*$",
	askClaimAfter: "^的?(?:投资|投資|产品|產品|资产|資產)?(?:吗|嗎|么|麼)\\s*(?:\\?|$)",
	stockBefore: "(?:(?<!难道|難道|岂|豈|是)(?:无法|無法|不能|没法|沒法|没办法|沒辦法|不可能|不可以|不是|并非|並非|不等于|不等於|不同于|不同於|不像|而非|不算|不代表|区别于|區別於|有别于|有別於)|并不是|並不是)(?:在|去|直接|真的|真正)*",
	stockAfter: "的?(?:并不|並不|不)(?:同|一样|一樣)|的?(?:不是一回事|是两回事|是兩回事)|的?有(?:本质|本質|很大)?(?:区别|區別)",
	stockDenied: "^[买買][^,]{0,2}不到|^[买買]不了",
	stockAfterNeeds: "和|与|與|跟|同",
	compareAfter: "的?(?:有(?:什么|什麼|哪些|何|没有|沒有)(?:本质|本質)?(?:区别|區別|不同|差别|差別)|(?:是)?(?:一样|一樣|一回事|同一回事)(?:吗|嗎))",
	askBefore: "(?:等于|等於|等同于|等同於|相当于|相當於|算是?|是不是)(?:在|去)?",
	askAfter: "的?(?:吗|嗎|么|麼)?\\s*\\?",
};

/**
 * The cues of each language, as regular-expression sources. `*Before` must end where the refused wording starts and
 * `*After` start where it ends, inside its sentence. `self`: the text speaks of this site (the brand token and the
 * brand's literals count in every language).
 */
const CUES = {
	en: {
		editorial: word("(?:we|let us|let's|as we)(?:'ll|'ve| will| have| can| would| now| strongly| also| just| already)* (?:recommend|suggest|advise|say|talk|saw|see|seen|look|explain|explained|cover|covered|mention|mentioned|describe|described|said|call|mean|compare|know)|our (?:next|previous|last|other|first) (?:article|guide|post|section|chapter)"),
		self: word("we|our|ours|us|this (?:site|website|terminal|app|interface|platform)|the (?:terminal|app|interface)"),
		preIpo: `pre[\\s-]?ipo|${word("implied valuations?|private compan(?:y|ies)|unlisted|privately held|still private|not (?:yet )?(?:gone |been )?(?:public|listed)|(?:has|have) ?n[o']t (?:yet )?(?:gone public|listed)|yet to (?:go public|list)|(?:is|are|was|were)(?:n't| not) (?:yet )?(?:public|listed|traded|publicly (?:traded|listed))|not publicly (?:traded|listed)|no ipo|before (?:(?:its|an|the|their) )?(?:ipo|listing|going public)")}`,
		login: word("sign(?:s|ed|ing)?[\\s-]?in|log(?:s|ged|ging)?[\\s-]?in|login|e-?mail|connect(?:s|ed|ing)? (?:your|a) wallet"),
		elsewhere: word("any (?:site|website|app|page|one)|anyone|exchanges?|support|phishing|scammers?|another|other (?:sites?|websites?|apps?)|dapps?|(?:never|do not|don't) (?:send|share|give|enter|paste|store|type|save|email)"),
		denialBefore: `(?<!why )${word("nothing in [\\p{L}-]+ is|far from|no [\\p{L}-]+ (?:can|could) (?:offer|promise|guarantee)|no [\\p{L}-]+ (?:is|are|offers?)|not|never|no|isn't|aren't|nothing is|neither|don't|doesn't|cannot|can't|won't")}(?:\\s+(?:an?|any|truly|really|completely|entirely|fully|absolutely|such thing as|there|be|is|are|offer|offers|promise|promises|mean|means))*`,
		denialAfter: "(?:\\s+(?:investments?|products?|trades?|trading|returns?|income|yields?))?\\s+(?:do(?:es)? not|don't|doesn't) exist",
		scam: `(?<!(?:not|n't|no|never|hardly|without)(?: an?| some| any| the)*\\s)(?!\\p{L}+-free)${word("scams?|scammers?|frauds?|fraudsters?|fraudulent|red flags?|do not trust|don't trust|do not believe|don't believe|(?:be )?(?:wary|careful|sceptical|skeptical|suspicious) (?:of|with) (?:any|anyone|anybody|those|people|projects?|offers?|sites?|platforms?|promises|claims|whoever)|(?:beware|watch out for)(?: of)?")}`,
		scamLabel: `${word("red flags?|scam(?:mer)?(?:s|'s)? (?:signs?|phrases?|lines?|promises?|pitch(?:es)?)")}[^,:]{0,16}:[^:]*$`,
		scamNext: "^[^,]{0,24},\\s*(?:it|that|this)(?:'s| is)(?: (?:almost|certainly|always|probably|likely|usually|very))*(?: an?)? (?:scam|fraud|red flag|lie)(?![\\p{L}])|^,? but (?:they|it|that|this)(?: is| are|'s|'re)?(?: not|n't)\\s*(?:[.;]|$)",
		yes: word("yes|absolutely|of course|certainly|sure|definitely"),
		askClaim: "^[\\s\"']*(?:is|are)(?![\\p{L}])(?![^?]*(?<![\\p{L}])(?:not|your?|ready|why|want|looking)(?![\\p{L}]))[^?]*$",
		stockBefore: `(?:(?<!why )${word("not|never|isn't|doesn't|don't|can't|cannot|can not|unable to|no way to")}(?:\\s+(?:mean|the same (?:thing )?as|like|equal to|equivalent to|an?|the same))*|${word("different from|differs from|unlike|rather than|instead of")})`,
		stockAfter: "\\s+(?:is|are) (?:different|not the same)",
		askBefore: word("difference between [^?.]{1,40} and|the same (?:thing )?as|like|equal to|equivalent to|count as|mean|means"),
		askAfter: "[^.!?]{0,20}\\?",
	},
	"zh-Hans": ZH,
	"zh-Hant": ZH,
	ja: {
		editorial: "私たちは(?:前の章で|ここで)?(?:見|説明|確認)",
		self: "当サイト|本サイト|当社|私たち|弊社|ターミナル|取引端末|当プラットフォーム",
		preIpo: "上場前|未上場|非上場|未公開|上場して(?:い)?ない|上場していません|IPO\\s*(?:の)?前|インプライド|プレIPO",
		login: "ログイン|サインイン|メールアドレス|ウォレットを接続",
		elsewhere: "どの(?:サイト|アプリ)|取引所|サポート|フィッシング|詐欺",
		denialAfter: "(?:の|な|という|といった)?(?:取引|投資|商品|もの|資産|話|わけ)?(?:で)?は(?:ありません|ない|なく|存在しません|存在しない)(?!か|でしょうか|だろうか)",
		scam: "(?:詐欺|信じないで|信じてはいけません|疑ってください|(?:に|は)(?:ご)?注意(?:してください|しましょう|が必要)|気をつけ(?!れば))(?!では|じゃ|トークンを|プロジェクトを)",
		askClaimAfter: "^(?:の)?(?:投資|商品|資産)?(?:です|でしょう)か\\s*(?:\\?|$)",
		stockAfter: "[うえいっ]?(?:する|う)?ことは?が?でき(?:ません|ない)(?!か|でしょうか)|[うえいっ]?(?:入れ?)?(?:する|う|える|い)?(?:こと|の|わけ)(?:と同じ)?(?:では(?:ありません|ない|なく)(?!か|でしょうか|だろうか)|とは(?:異な|違|別))",
		askAfter: "[うえいっ]?(?:入)?(?:する|う)?(?:こと|の)と(?:同じ|は違う)[^。!?]{0,6}か\\??$",
	},
	ko: {
		editorial: "우리(?:는|가)? ?(?:앞서|위에서|이미|지금)? ?(?:살펴|보았|봤|설명|알아)",
		self: "당사|저희|우리|터미널|본 사이트|이 사이트",
		preIpo: "상장 ?전|비상장|상장(?:하|되)지 ?않|상장 안|IPO ?(?:이)?전|내재 ?가치|프리 ?IPO",
		login: "로그인|이메일|지갑(?:을)? 연결",
		elsewhere: "어떤 사이트|거래소|고객 ?센터|고객 ?지원|피싱|사기",
		denialAfter: "(?:(?:하|되)지(?:는)? ?않|(?:인|은|는|한|이란|이라는)?\\s*(?:거래|투자|상품|자산|것|수익)?(?:은|는|이|가)?\\s*(?:아닙니다(?!까)|아니며|없습니다(?!까)|없으며|존재하지 않))",
		scam: "(?:사기(?!가? ?아| 코인만| ?만)|믿지 마|속지 마|(?:조심|주의)(?:하세요|하십시오|해야|가 필요))",
		askClaimAfter: "^(?:인|한)?(?: ?(?:투자|상품|자산))?(?:인가요|입니까|일까요|한가요|할까요)\\s*(?:\\?|$)",
		stockAfter: "\\s*(?:(?:할 )?수)?(?:는|가)?\\s*없(?!나요|습니까|을까)|[가-힣]{0,2}\\s*(?:할 )?수(?:는|가)?\\s*없(?!나요|습니까|을까)|[가-힣]{0,2}\\s*(?:것|일)(?:이|은|과는?)\\s*(?:아닙니다(?!까)|아니며|아니라|다릅니다|다르)",
		askAfter: "[가-힣]{0,2}\\s*것(?:과)? 같(?:은가요|나요|습니까)\\s*\\??$",
	},
	es: {
		editorial: word("nosotros (?:recomendamos|vimos|veremos|explicamos)"),
		self: word("nosotros|nuestr[oa]s?|este sitio|esta web|(?:el|este|la|esta) (?:terminal|plataforma|aplicación|interfaz)"),
		preIpo: word("no cotizan?|no ha salido a bolsa|sigue siendo privada|antes de (?:su |la |una )?(?:ipo|cotizar)|no cotizad[oa]s?|(?:antes de|previ[oa]s? a) (?:la |su )?(?:salida a bolsa|opi|opv)|valoraci[oó]n impl[ií]cita|empresas? privadas?"),
		login: word("inicia(?:r|s)? sesi[oó]n|correo(?: electr[oó]nico)?|e-?mail|conecta(?:r)? (?:tu|su|la|una) (?:cartera|billetera|wallet)"),
		elsewhere: word("cualquier (?:sitio|web|aplicación)|exchanges?|soporte|phishing|estafador(?:es)?|otr[oa]s? (?:sitios?|webs?)"),
		denialBefore: `(?<!por qu[eé] )${word("no|nunca|ning[uú]n|ninguna|jam[aá]s")}(?:\\s+(?:es|son|existen?|hay|est[aá]n?|ofrecen?|prometen?|un|una|unas?|inversi[oó]n(?:es)?|totalmente|realmente|completamente))*`,
		scam: `(?<!(?:no|ningun[oa]?)(?: es| son)?(?: una?| unas| ninguna)?\\s)${word("estafas?|estafador(?:es)?|fraudes?|no te f[ií]es|desconf[ií][ae]n?")}`,
		askClaim: "^[\\s¿]*(?:es|son)(?![\\p{L}])(?![^?]*(?<![\\p{L}])(?:no|tu|tus|quieres)(?![\\p{L}]))[^?]*$",
		stockBefore: `(?:(?<!por qu[eé] )${word("no")}(?:\\s+(?:se puede[n]?|puede[ns]?|podr[aá]s?|es|significa|implica|equivale a|lo mismo que|igual que|como))*|${word("a diferencia de|en lugar de|en vez de|distinto de|diferente de")})`,
		askBefore: word("lo mismo que|equivale a|igual que|como|significa"),
		askAfter: "[^.!?]{0,30}\\?",
	},
	fr: {
		editorial: word("nous (?:vous )?(?:recommandons|conseillons|avons vu|verrons|expliquons)"),
		self: word("nous|notre|nos|ce site|(?:le|ce) terminal|(?:la|cette) plateforme|(?:l'|cette )(?:application|interface)"),
		preIpo: word("pas (?:encore )?cot[eé]e?s?|pas encore en bourse|avant (?:son |l'|une )?ipo|non cot[eé]e?s?|avant (?:l'|son )?(?:introduction en bourse|entr[eé]e en bourse)|valorisation implicite|soci[eé]t[eé]s? priv[eé]es?"),
		login: word("connectez-vous|se connecter|connexion|e-?mail|adresse [eé]lectronique|connecte[rz]? (?:votre|un) portefeuille"),
		elsewhere: word("n'importe quel(?:le)? (?:site|application)|tout site|plateformes? d'[eé]change|exchanges?|support|phishing|hame[cç]onnage|escrocs?|autres? (?:sites?|applications?)"),
		denialBefore: `(?<!pourquoi ne )${word("pas|aucune?|jamais")}(?:\\s+(?:de|un|une|des|totalement|vraiment|compl[eè]tement|investissements?|placements?))*(?:\\s+d')?`,
		scam: `(?<!(?:pas|aucune?)(?: une?| des| d'une)?\\s)${word("arnaques?|escroqueries?|escrocs?|fraudes?|m[eé]fiez-vous|ne croyez pas")}`,
		askClaim: "^(?![^?]*(?<![\\p{L}])(?:pas|votre|vos|voulez)(?![\\p{L}]))[^?]*est-(?:ce|il|elle)(?![\\p{L}])[^?]*$",
		stockBefore: `(?:(?<!pourquoi ne )${word("pas")}(?:\\s+(?:la m[eê]me chose|[aà]|comme|une?|[eé]quivalent [aà]))*(?:\\s+(?:que(?: d')?|qu'|d'))?|${word("au lieu")} d'|contrairement [aà] (?:l')?)`,
		askBefore: "(?:la m[eê]me chose (?:que(?: d')?|qu')|[eé]quivaut(?:-il)? [aà]|revient(?:-il)? [aà]|comme)",
		askAfter: "[^.!?]{0,30}\\?",
	},
	de: {
		editorial: word("wir (?:empfehlen|sehen|raten|erkl[aä]ren|zeigen)"),
		self: word("wir|uns|unser(?:e|er|es|em|en)?|(?:das|dieses|unser) terminal|diese (?:website|seite|app|plattform|oberfl[aä]che)"),
		preIpo: word("noch nicht (?:an der b[oö]rse|b[oö]rsennotiert|gelistet)|nicht an der b[oö]rse|vor dem ipo|vorb[oö]rslich(?:e|en|er|es)?|vor (?:dem )?b[oö]rsengang|nicht b[oö]rsennotiert(?:e|en|er|es)?|implizite(?:n|r)? (?:unternehmens)?bewertung|privatunternehmen"),
		login: word("anmelde(?:n|st|t)?|anmeldung|einloggen|login|e-?mail|wallet verbinden"),
		elsewhere: word("jede[rns]? (?:website|seite|app)|b[oö]rsen?|support|phishing|betr[uü]ger|andere[nr]? (?:websites?|seiten?|apps?)"),
		denialBefore: `(?<!warum )${word("kein(?:e|en|er|es)?|nicht|nie|niemals")}(?:\\s+(?:wirklich|v[oö]llig|absolut|vollkommen|ganz|echte?n?))*`,
		scam: `(?<!(?:kein|keine|nicht)\\s)${word("betrug|betr[uü]ger|abzocke|glaube? nicht|misstraue|vorsicht (?:vor|bei)")}`,
		askClaim: "^[\\s\"]*(?:ist|sind)(?![\\p{L}])(?![^?]*(?<![\\p{L}])(?:nicht|kein\\p{L}*|dein\\p{L}*|ihr\\p{L}*)(?![\\p{L}]))[^?]*$",
		stockBefore: `(?<!warum )${word("nicht|kein(?:e|en)?")}(?:\\s+(?:dasselbe wie|das gleiche wie|mit dem|wie|der|den|als|gleichbedeutend mit dem))*`,
		askBefore: word("dasselbe wie|das gleiche wie|so wie|wie"),
		askAfter: "[^.!?]{0,30}\\?",
	},
	ar: {
		editorial: "نحن (?:ننصح|نوصي|نرى|نشرح)",
		self: "نحن|موقعنا|منصتنا|هذا الموقع|المحطة|الواجهة|هذه المنصة|تطبيقنا",
		preIpo: "لم (?:تُ?درج|تُ?طرح)|قبل (?:الاكتتاب|الطرح|الإدراج)|غير (?:ال)?مدرجة|التقييم الضمني|تقييم ضمني|شرك(?:ة|ات) خاصة",
		login: "تسجيل الدخول|سجّ?ل الدخول|البريد الإلكتروني|بريدك|(?:ربط|اربط|توصيل) (?:ال)?محفظ",
		elsewhere: "أي موقع|أي تطبيق|منصات? التداول|الدعم|تصيد|محتال",
		denialBefore: `(?<!لماذا )${word("ليس|ليست|لا|لن")}(?:\\s+(?:يوجد|توجد|هناك|أي|هو|هي|استثمار|تداول|تمامًا|حقًا))*`,
		askClaim: "^\\s*هل(?!.*(?:ليس|لا|تريد)\\s)[^?؟]*$",
		scam: "(?<!ليس |ليست |ليس هذا )(?:احتيال|عملية نصب|محتال(?:ون|ين)?|لا تصدق|لا تثق|احذر)",
		stockBefore: `(?:${word("ليس|ليست|لا")}(?:\\s+(?:يمكن(?:ك)?|مثل|يعني|تعني|يعادل|يساوي|هو|نفس))*|${word("يختلف عن|تختلف عن|بدلًا من|بدلا من|بخلاف")})`,
		askBefore: word("مثل|يعني|يعادل|يساوي"),
		askAfter: "[^.!?؟]{0,30}[؟?]",
	},
	hi: {
		editorial: "हम (?:सलाह|सुझाव|देख|जान|बता)",
		self: "हम|हमार[ाीे]|यह साइट|इस साइट|टर्मिनल|यह ऐप|इस प्लेटफ़?ॉर्म",
		preIpo: "(?:सूचीबद्ध|लिस्ट) नहीं|आईपीओ के पहले|प्री[\\s-]?आईपीओ|आईपीओ से पहले|गैर[\\s-]?सूचीबद्ध|असूचीबद्ध|निहित (?:मूल्यांकन|वैल्यूएशन)|निजी कंपनी",
		login: "लॉग[\\s-]?इन|साइन[\\s-]?इन|ईमेल|वॉलेट (?:कनेक्ट|जोड़)",
		elsewhere: "किसी भी (?:साइट|ऐप)|एक्सचेंज|सपोर्ट|फ़?िशिंग|ठग",
		askClaim: "^\\s*क्या(?![^?]*(?:नहीं|आप))[^?]*$",
		denialAfter: "(?:\\s+(?:निवेश|ट्रेडिंग|रिटर्न|मुनाफ़ा|जैसा|जैसी|कुछ|कोई|चीज़))*\\s+(?:नहीं(?!\\s+तो)|मौजूद नहीं)",
		scam: "(?:धोखाधड़ी|धोखा|ठगी|घोटाला|भरोसा न करें|विश्वास न करें|सावधान)(?!\\s+नहीं)",
		stockAfter: "(?:\\p{L}|\\p{M})*\\s+(?:जैसा|के बराबर|के समान)\\s+नहीं(?!\\s+तो)",
		askAfter: "(?:\\p{L}|\\p{M})*\\s+(?:जैसा|के बराबर|के समान)\\s+है\\s*\\?",
	},
};

const compiled = new Map();
function cuesOf(locale) {
	let cues = compiled.get(locale);
	if (!cues) {
		// The English patterns run on a draft of every language, so the English cues do too.
		const sources = locale === "en" ? [CUES.en] : [CUES[locale] ?? {}, CUES.en];
		const all = (key, wrap = (source) => source) => sources.filter((source) => source[key]).map((source) => re(wrap(`(?:${source[key]})`)));
		cues = {
			editorial: sources.filter((source) => source.editorial).map((source) => new RegExp(source.editorial, "giu")),
			self: all("self"),
			elsewhere: all("elsewhere"),
			scamLabel: all("scamLabel"),
			scamNext: all("scamNext"),
			askClaims: sources.filter((source) => source.askClaim || source.askClaimAfter).map((source) => ({ before: re(source.askClaim ?? ""), after: re(source.askClaimAfter ?? "^[^?؟]{0,30}[?؟]") })),
			askParticle: all("askClaimAfter"),
			yes: all("yes"),
			compareAfter: all("compareAfter", (source) => `^${source}`),
			stockDenied: all("stockDenied"),
			preIpo: all("preIpo"),
			login: all("login"),
			scam: all("scam"),
			denialBefore: all("denialBefore", (source) => `${source}${OPEN_QUOTE}$`),
			denialAfter: all("denialAfter", (source) => `^[\\s"'」』》”’»]*${source}`),
			stockBefore: all("stockBefore", (source) => `${source}\\s*$`),
			stockAfter: sources.filter((source) => source.stockAfter).map((source) => ({ after: re(`^(?:${source.stockAfter})`), needs: source.stockAfterNeeds ? re(source.stockAfterNeeds) : null })),
			askBefore: all("askBefore", (source) => `${source}\\s*$`),
			askAfter: all("askAfter", (source) => `^${source}`),
			askNeedsBefore: sources.some((source) => source.askBefore),
		};
		compiled.set(locale, cues);
	}
	return cues;
}

// A clause ends at a comma (not the 、 of a list), a colon, a dash or a word for "but": a scam named in another clause says
// nothing about the claim ("avoid the scams, and staking is risk-free").
const CLAUSE = /[,،;؛:—–]|\s-\s|(?<![\p{L}])(?:but|yet|pero|mais|aber)(?![\p{L}])|但|لكن|लेकिन|하지만|지만|だが|ですが/giu;
function clauseAround(before, after) {
	const last = [...before.matchAll(CLAUSE)].at(-1);
	const next = after.search(CLAUSE);
	return { before: last ? before.slice(last.index + last[0].length) : before, after: next < 0 ? after : after.slice(0, next) };
}

const some = (patterns, text) => patterns.some((pattern) => pattern.test(text));

/** The sentence around [start, end) of `text`: a line break or a closing mark ends one, a full stop before white space. */
function sentenceAround(text, start, end) {
	// `text` is one line of a draft, so a long draft costs no more per match than a short one.
	const stops = [...text.matchAll(/[\n。!?！？؟।]|\.(?=\s|$)/gu)].map((match) => match.index + match[0].length);
	const from = stops.findLast((stop) => stop <= start) ?? 0;
	const to = stops.find((stop) => stop >= end) ?? text.length;
	return { before: text.slice(from, start), after: text.slice(end, to), all: text.slice(from, to), next: text.slice(to) };
}

/** Standard terms that only contain the wording: the risk-free rate, 保本价 (the break-even price). */
const NO_PROMISE = [
	{ matched: /^(?:risk-free|无风险|無風險|零风险|零風險)$/iu, after: /^\s*(?:(?:interest )?rates?(?![\p{L}])(?!\s+of\s)|利率|基准|基準)/iu },
	{ matched: /保本$/u, after: /^(?:价|價|点|點|线|線|位|止损|止損)/u },
];
/** A coin's listing on an exchange is no Pre-IPO market. */
const COIN_LISTING = /(?:交易所|币安|幣安)(?:正式)?(?:上市|上线|上線)(?:之|以)?前|before (?:(?:its|the) )?(?:listing|being listed) on (?:an? |the |any |major |crypto )*exchanges?/giu;
/** "…, you can buy it here" offers the stock, whatever came before it. */
const OFFER = /这里|這裡|这儿|本站|(?:就|都|也)(?:能|可以|可)买|(?<![\p{L}])(?:here|on this (?:site|app|platform)|with us)(?![\p{L}])/iu;
const PRONOUN = /^\s*(?:它|他们|這|这|it(?![\p{L}])|they(?![\p{L}])|this(?![\p{L}]))/iu;

/** Whether a sentence speaks of this site in words of its own ("本站", "our terminal"), apart from the brand. */
export function namesSite(text, locale) {
	const plain = text.replace(/(?<![\p{L}])our (?=(?:terminal|app|platform|site|website|interface)(?![\p{L}]))/giu, "this ").replace(/我们的?|我們的?|咱们的?|(?<![\p{L}])(?:we|our|ours|us)(?![\p{L}])/giu, " ");
	return some(cuesOf(locale).self, plain);
}

/**
 * Whether an article or a term may keep the wording of `topic` found at [start, end) of `text`.
 *
 * - `text`: the text the rule was matched in (the checker's wording view: NFKC, straight quotes, one block a line)
 * - `section`: the H2 section it stands in, heading included; `heading`: that heading's text
 * - `front`: the title, description and key points
 * - `brand`: the R11 brand pattern
 */
export function articleAllows(topic, { text, start, end, locale, section = text, heading = "", front = "", brand }) {
	const cues = cuesOf(locale);
	// "We recommend", "我们来看" is the article's own voice, not the site.
	const aboutSite = (written) => {
		const value = cues.editorial.reduce((rest, pattern) => rest.replace(pattern, " "), written);
		return /\{\{value:brand\./.test(value) || (brand ? new RegExp(brand.source, "i").test(value) : false) || some(cues.self, value);
	};
	const lineStart = text.lastIndexOf("\n", start - 1) + 1;
	const lineEnd = text.indexOf("\n", end);
	const block = text.slice(lineStart, lineEnd < 0 ? text.length : lineEnd);
	const sentence = sentenceAround(block, start - lineStart, end - lineStart);
	// "It is live on mainnet." under a paragraph about the site is about the site.
	const about = PRONOUN.test(block) ? `${text.slice(0, Math.max(0, lineStart - 1)).trimEnd().split("\n").at(-1)}\n${block}` : block;
	const matched = text.slice(start, end);
	// "Isn't it risk-free?" denies nothing.
	const question = /[?？؟]\s*$/u.test(sentence.all);
	switch (topic) {
		case "market-cap":
			return ![section, heading, front].some((value) => some(cues.preIpo, value.replace(COIN_LISTING, " ")));
		case "mainnet":
			return !aboutSite(about) && !aboutSite(heading);
		case "your-keys":
			if (aboutSite(about) || aboutSite(heading)) return false;
			// Signing in, with no word of where, is signing in here.
			return ![block, heading].some((value) => some(cues.login, value)) || some(cues.elsewhere, `${heading}\n${block}`);
		case "returns": {
			if (NO_PROMISE.some((term) => term.matched.test(matched) && term.after.test(sentence.after))) return true;
			if (question || some(cues.askParticle, sentence.after)) {
				// "Is it risk-free? Yes."
				if (some(cues.yes, sentence.next.slice(0, 12))) return false;
				return !aboutSite(sentence.all) && cues.askClaims.some((ask) => ask.before.test(sentence.before) && ask.after.test(sentence.after));
			}
			// "don't offer the guaranteed returns that staking does" promises them of something else.
			if (/^\s+(?:that|as|like|than)\s/i.test(sentence.after)) return false;
			if (some(cues.denialBefore, sentence.before) || some(cues.denialAfter, sentence.after)) return true;
			if (aboutSite(sentence.all)) return false;
			const clause = clauseAround(sentence.before, sentence.after);
			return some(cues.scam, `${clause.before}\n${clause.after}`) || some(cues.scamLabel, sentence.before) || some(cues.scamNext, sentence.after);
		}
		case "buy-stock":
			if (aboutSite(sentence.after) || OFFER.test(sentence.after)) return false;
			if (some(cues.stockDenied, matched)) return true;
			if (cues.compareAfter.some((pattern) => pattern.test(sentence.after)) && /[和跟与與同]/u.test(sentence.before + matched)) return true;
			if (!question && some(cues.stockBefore, sentence.before)) return true;
			if (!question && cues.stockAfter.some(({ after, needs }) => after.test(sentence.after) && (needs === null || needs.test(sentence.before + matched)))) return true;
			return some(cues.askAfter, sentence.after) && (!cues.askNeedsBefore || some(cues.askBefore, sentence.before));
		default:
			return false;
	}
}

/** Everything above as data, for rulesVersion and the tests. */
export const ARTICLE_WORDING = { terms: NO_PROMISE.map(({ matched, after }) => [matched.source, after.source]), topics: ENGLISH_TOPICS, lists: LIST_TOPICS, cues: CUES };
export const ARTICLE_TOPICS = ENGLISH_TOPICS.map(([topic]) => topic);
export const RELAXED_PLAN_RULES = PLAN_RULES.filter((entry) => englishTopic(entry) !== null);
