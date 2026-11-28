# 多语言底座的接口说明（工作包 B 第一步：接口骨架）

状态：2026-11-28 骨架提交。范围：语言表、页面注册接口、发布台账的读取、取数标记登记模块和功能主张登记表的空壳、界面词典目录、构建后写 `dist/` 的挂接点、出计划的命令。路由、布局、站点地图、发布清单和对象清单是工作包 B 第二步的交付，这里只写它们会怎样接到这些接口上。

约定的来源是本地研究仓库的开发文档（共用契约第 1–3、6、7、10 节，工作包 B 文档）。那些文档不在本仓库里；下文和代码不一致时以代码和本文为准，并回头改契约。

骨架不改变现有页面的产物：没有任何现有页面导入注册接口，`astro build` 的 `dist/` 与改动前逐文件相同（任务记录里有核对方法）。

## 1 语言表

`src/i18n/locales.ts`，全站只有这一张表。

| 导出 | 签名 | 用途 |
|---|---|---|
| `LOCALE_CODES` | `readonly ["en","zh-Hans","zh-Hant","ja","es","fr","hi","ar","ko","de"]` | 代号，按表的顺序 |
| `LocaleCode` | `(typeof LOCALE_CODES)[number]` | 代号类型 |
| `LocaleInfo` | `{ code, segment: string \| null, file, lang, direction: "ltr" \| "rtl", terminalLang: string \| null }` | 一行：目录（英语为 `null`）、文件名、`lang` 与 hreflang、方向、进终端的 `lang` 参数（德语为 `null`，不带） |
| `LOCALES` | `readonly LocaleInfo[]` | 整张表 |
| `DEFAULT_LOCALE` | `"en"` | |
| `isLocaleCode(value)` | `(value: unknown) => value is LocaleCode` | 区分大小写 |
| `getLocale(code)` | `(code: string) => LocaleInfo` | 未知代号抛错 |
| `localeFromFile(file)` | `(file: string) => LocaleInfo \| undefined` | `zh-hans` → `zh-Hans` 那一行 |
| `localeIndex(code)` | `(code: string) => number` | 排序用 |
| `localePath(code, englishPath)` | `(code: string, englishPath: string) => string` | `("zh-Hans", "/learn/x/")` → `/zh-hans/learn/x/` |
| `localeOfPath(path)` | `(path: string) => LocaleCode` | 路径的第一段是语言目录就是那种语言，否则英语 |

```ts
import { getLocale, localePath } from "@/i18n/locales";
const href = localePath("ar", "/markets/xyz-tsm/"); // "/ar/markets/xyz-tsm/"
const { lang, direction } = getLocale("ar");         // "ar", "rtl"
```

在 node 脚本和测试里用相对路径加 `.ts` 后缀导入（`../src/i18n/locales.ts`），跑的时候带 `--experimental-strip-types`，和现有测试一样。

## 2 页面注册接口

代码在 `src/lib/publication/`：

| 文件 | 内容 |
|---|---|
| `types.ts` | 全部类型 |
| `registry.ts` | `resolvePublication()`，纯函数，不读文件、不依赖 Astro |
| `ledger.ts` | 读台账（第 3 节） |
| `paths.ts` | `marketSlug()`、`distFile()`、路径检查 |
| `site.ts` | 构建里的入口：自动发现提供者、读仓库里的台账，交给 `source.ts` |
| `source.ts` | `site.ts` 除自动发现以外的部分：读开关、定默认模式、一次构建只取一次 `now`、按模式各算一次。不用 `import.meta.glob`，node 测试直接测它 |
| `providers/*.ts` | 提供者，一个文件一个 |
| `plan-endpoint.ts` | 出计划时临时注入的路由（第 7 节） |

### 2.1 提供者

每个 `providers/*.ts` 导出一个名为 `provider` 的对象，`site.ts` 用 `import.meta.glob("./providers/*.ts", { eager: true })` 按文件名顺序全部取到，不需要改任何汇总文件。C 加 `providers/learn.ts`、`providers/glossary.ts`，D 加 `providers/markets.ts` 之类，文件名自己定，`id` 全局唯一。

```ts
interface PageProvider {
  id: string;
  fixture?: boolean;                 // 夹具提供者：只在夹具开关打开时运行
  pages?(context: ProviderContext): readonly ProvidedPage[] | Promise<readonly ProvidedPage[]>;
  derived?(context: ProviderContext): readonly DerivedDeclaration[] | Promise<readonly DerivedDeclaration[]>;
  onResolved?(publication: Publication, context: ProviderContext): void | Promise<void>;
                                     // 合并台账并算完状态后按提供者顺序各调一次，传入本次结果与同一个 context.now
  ledger?: Ledger;                   // 只有夹具提供者可以带，开关打开时并进台账
}
interface ProviderContext { mode: "plan" | "build"; now: Date; fixtures: boolean }
```

`pages()` 对每种语言报出它管的全部页面，**不管有没有台账**，只判断资格，不读台账：

```ts
interface ProvidedPage {
  key: string;              // learn/<slug>、glossary/<term>、markets/<市场 slug>，或现有页面的编号
  type: "learn" | "glossary" | "market" | "existing";
  locale: LocaleCode;
  path: string;             // 本语言的网址路径，小写、带尾斜线：localePath(locale, "/learn/<slug>/")
  title: string;
  indexable: boolean;
  eligible: boolean;        // 内容条件
  ineligibleReason: IneligibleReason | null;   // eligible 为假时必填；english-unavailable、
                                               // migration-target-unavailable、migration-never-published
                                               // 由接口算，提供者不报
  revision: number | null;        // 文章和术语：本语言这一稿的 revision；市场页和现有页面为 null
  translatedFrom: number | null;  // 文章和术语的译文必填；英文稿和其他类型为 null
  fingerprint: string | null;     // 文章和术语的 valuesHash，市场页的 factsHash；有资格的页面必填
  answers: readonly PageAnswer[]; // { group, anchor }；市场页另可 { intent, anchor }
  hreflangGroup: string | null;   // 同组互相标注；一般就写 key
  coin?: string;                  // 只有市场页，必填
  intents?: readonly string[];    // 只有市场页，必填（没有就写 []）
  batchOpen?: boolean;            // 只有市场页，必填：这个合约的批次对这种语言开放没有，和 ineligibleReason 分开报
  migratedTo?: string | null;     // 只有市场页：这个合约迁到了哪个市场页（页面编号）
  subtree?: boolean;              // 只有现有页面：这一条也代表它下面的全部路由
}
```

接口在合并之前检查输入，有问题就抛错，构建失败：同一页面同一语言报了两次；两个页面同一个网址；网址不合规（大写、没有尾斜线、语言前缀和 `locale` 不符、用了保留的 `/releases/`）；编号和类型对不上；文章、术语、市场页的网址不等于 `localePath(locale, "/<key>/")`（各语言沿用英文 slug，译文不能换 slug）；市场页的编号不等于 `markets/` 加 `marketSlug(coin)`、slug 撞上 `category` 或 `deployers`；两个不同的合约代码归一成同一个 slug（不管报在哪种语言，所以同一个市场页编号在各语言里报的 `coin` 必须相同）；市场页没有 `batchOpen`、`batchOpen: false` 却 `eligible: true`、报 `batch-closed` 却 `batchOpen` 不是 `false`；字段放错了类型；有资格的页面没有指纹；答案的锚点不合规；报了只由接口算的原因代号（`english-unavailable`、`migration-target-unavailable`、`migration-never-published`）。现有页面只有 `key === "404"` 可以用 `/404.html`，其余现有页面和其他类型一律要求带尾斜线（如 `/terms.html`、`/500.html` 均报错）。

### 2.2 合并台账、算状态

```ts
function resolvePublication(input: {
  providers: readonly PageProvider[];
  ledger: Ledger;
  mode: "plan" | "build";
  now?: Date;
  fixtures?: boolean;
}): Promise<Publication>;
```

计算顺序固定：先英文版，再译文，然后是带 `migratedTo` 的旧市场页，最后是派生页面。有台账的三类页面：

| 条件（按先后） | 状态 | 原因代号 |
|---|---|---|
| 台账记了 `withdrawn` | `withdrawn` | `withdrawn` |
| 市场页有台账、没有撤下，提供者报 `batchOpen: false` | 正式构建和出计划都失败（批次只能开放，不能关闭；要下线走撤下清单）。只看 `batchOpen`，不管 `ineligibleReason` 报的是 `batch-closed`、`market-missing` 还是别的 | — |
| 有 `migratedTo`、没有台账 | `ineligible`（不管提供者报的资格和原因） | `migration-never-published` |
| 有 `migratedTo`、有台账、是译文，而英文的旧网址不是 `notice`（已撤下、被抑制、没报） | `suppressed` | `english-unavailable` |
| 有 `migratedTo`、有台账、新合约的页面在这种语言里「本批将生成」 | `notice`（不收录，不参与互指） | — |
| 有 `migratedTo`、有台账、新合约的页面不生成 | `suppressed` | `migration-target-unavailable` |
| 译文，而英文版不生成 | 下面两行之一 | `english-unavailable`（优先于译文自己的原因） |
| 有资格、有台账 | `live` | — |
| 有资格、没有台账 | `pending` | — |
| 没有资格、有台账 | `suppressed` | 提供者报的原因 |
| 没有资格、没有台账 | `ineligible` | 提供者报的原因（含 `batch-closed`） |

现有页面一律 `live`。「生成」在两种模式下不同：

- **build**（正式构建）：`live`、`notice`，以及 `live` 的派生页面和现有页面。
- **plan**（出计划）：另加 `pending`。计划描述的是发布脚本给 `pending` 写完台账之后的样子，所以「英文版可生成」「新合约可生成」「目录页有子页」都把 `pending` 算进去。

返回的 `Publication`：

| 成员 | 签名 | 说明 |
|---|---|---|
| `mode` | `"plan" \| "build"` | |
| `pages` | `readonly ResolvedPage[]` | 每个页面每种语言一条，按编号再按语言表排序 |
| `get(key, locale)` | `=> ResolvedPage \| undefined` | |
| `isGenerated(key, locale)` | `=> boolean` | 「某个页面编号在某种语言能不能生成」 |
| `generatedLocales(key)` | `=> string[]` | 「它有哪些可生成的语言版本」，按语言表顺序 |
| `alternates(key, locale)` | `=> ResolvedPage[]` | 同一 `hreflangGroup` 里生成了的页面，含自己；不生成的页、组为空的页、迁移说明页返回 `[]` |
| `generatedPages()` | `=> ResolvedPage[]` | 路由的 `getStaticPaths` 从这里取 |
| `indexablePages()` | `=> ResolvedPage[]` | 生成并且 `indexable`：站点地图和发布清单的 `pages` |
| `excluded()` | `=> { key, locale, reason }[]` | 有台账或属于派生页面、但没有生成的页面 |
| `notices()` | `=> { key, locale, path, target }[]` | 生成了的迁移说明页 |
| `plan(commit)` | `=> { commit, pages: PlanEntry[] }` | 只在 plan 模式可用，build 模式抛错 |
| `unpairedLedgerRecords()` | `=> { key, locale }[]` | 没有任何提供者报的台账记录。配对规则的测试（C、D）用它 |

`ResolvedPage` 在 `ProvidedPage` 的字段之外另有 `status`、`reason`、`generated`、`target`（迁移说明页的新页面编号）、`ledger`（原始记录或 `null`）、`publishedAt`、`modifiedAt`、`stale`（译文的 `translatedFrom` 小于英文稿当前的 `revision`）。

**变旧告警归谁**：注册接口只算 `stale`，不看时间、不发告警。共用契约第 7 节「从英文稿的 `revisionAt` 起算超过 14 天构建时报警」由工作包 C 在文章和术语提供者的 `onResolved(publication, context)` 钩子里发：合并台账并算完状态后，注册接口把 `publication` 和同一次构建的 `context`（含 `context.now`、`context.mode`）直接传给每个已启用的提供者的 `onResolved()`。C 在钩子里遍历 `publication.pages`（取 `stale === true` 的译文与对应英文页的 `ledger?.revisionAt`，和 `context.now` 比较），**不在 `pages()` 里读台账，也不在 `pages()` 或 `onResolved()` 里重入调用 `getPublication()`**。

构建里不要自己调 `resolvePublication`，用 `site.ts`：

```ts
// src/pages/learn/[slug].astro 一类路由（第二步和 C、D 的模板）
import { getPublication } from "@/lib/publication/site";

export async function getStaticPaths() {
  const publication = await getPublication(); // 不带参数：出计划的那次构建里是 "plan"，否则 "build"
  return publication.generatedPages()
    .filter((page) => page.type === "learn" && page.locale === "en")
    .map((page) => ({ params: { slug: page.key.slice("learn/".length) }, props: { page } }));
}
```

| `site.ts` 导出 | 签名 |
|---|---|
| `getPublication(mode?)` | `(mode?: "plan" \| "build") => Promise<Publication>`。不带参数时取 `defaultMode()`：出计划的那次构建里（`WEBSITE_PUBLICATION_MODE=plan`）是 `plan`，否则 `build`。每种模式只算一次；一次构建只取一次 `now`，各模式共用 |
| `discoverProviders()` | `() => PageProvider[]` |
| `fixturesEnabled(env?)` | `(env?) => boolean`，只有 `WEBSITE_FIXTURES=1` 为真 |
| `planModeEnabled(env?)` | `(env?) => boolean`，只有 `WEBSITE_PUBLICATION_MODE=plan` 为真；和 `integrations/publication.mjs` 里同名函数的判断相同 |
| `defaultMode(env?)` | `(env?) => "plan" \| "build"` |

所以出计划时，C、D 的路由照常写 `getPublication()`，和计划端点拿到的是同一份 plan 模式的结果（同一个对象），临时构建里渲染的页面和计划不会出自两次计算。计划端点会核对这一点，不成立就让出计划失败。正式构建里不带参数就是 `build`。

`source.ts` 的 `createPublicationSource({ providers, ledger, env?, clock? })` 是 `site.ts` 背后的同一段逻辑，node 测试用它（`tests/publication-source.test.mjs`）；`site.ts` 本身由 `tests/publication-plan.test.mjs` 在真实的出计划构建里跑。

node 脚本和测试不能用 `import.meta.glob`。`tests/publication-providers.mjs` 的 `loadProviders()` 读同一个目录、同样的顺序，但只在目录里每个提供者都不导入 `astro:*` 时能用：node 加载不了 `astro:content` 这类模块，有一个这样的提供者它就抛错。所以测试按名字导入自己要用的提供者（B 的测试和 `tests/built/site.test.mjs` 都这样做），不加载整个目录；C、D 的提供者测试如果要在 node 里跑，就把判断资格的部分写成不依赖 `astro:*` 的纯函数，单独测。

### 2.3 现有页面的提供者

`providers/existing.ts`，英语一种语言：

| 编号 | 路径 | 可收录 |
|---|---|---|
| `home` | `/` | 是 |
| `terms`、`privacy`、`risk`、`support` | `/terms/` 等 | 是 |
| `blog` | `/blog/`，`subtree: true`，代表它下面的全部路由 | 否 |
| `404` | `/404.html` | 否 |

`EXISTING_PAGES` 也导出了。`tests/built/site.test.mjs` 里只有共用契约第 10 节点名的两条断言（`utm_campaign` 是 `en_home`、风险句是英文那一句）限定到这几页（含 `/blog/` 下面的路由），断言本身没改；营销强调色的断言照旧对全部非法律页生效，新页面生成后也在其内。

### 2.4 派生页面的声明

目录页和语言首页没有台账：某种语言里至少有一个「它下面的页面」会生成，它才生成，否则状态 `suppressed`、原因 `no-children`，进 `excluded`。能不能生成由接口统一算，声明的一方只写清楚页面编号、网址和哪些页面算它下面的：

```ts
interface DerivedDeclaration {
  key: string;                       // 页面编号，不能是 learn/、glossary/、markets/ 加 slug 这种有台账的形式
                                     // （markets/category、markets/deployers 是保留字，不算市场页，可以声明）
  path: string;                      // 英语网址，接口按语言加前缀
  title: string;
  locales?: readonly LocaleCode[];   // 默认十种语言都可能有
  includes(page: ProvidedPage): boolean;   // 同一种语言里，哪些报上来的页面算它下面的
  indexable?: boolean;               // 默认 true
  hreflangGroup?: string | null;     // 默认等于 key；null 表示不参与互指
}
```

- 子页只看提供者报的页面（文章、术语、市场页），不看现有页面和别的派生页面。品类目录、部署方页这类也直接按市场页判断，不要写成「某个目录页生成了」。
- 计划里 `pending` 的页面算子页，正式构建里只有 `live` 的算。`withdrawn`、`notice`、只有 `withdrawn` 记录的市场页都不算。
- 声明写在拥有它模板的工作包自己的提供者文件里，和 `pages` 放在同一个 `provider` 对象上（也可以单独一个只有 `derived` 的文件）。

工作包 D 的写法示例：

```ts
// src/lib/publication/providers/markets.ts（D）
import type { PageProvider } from "../types.ts";

const CATEGORIES = ["crypto", "stocks", "indices", "commodities", "fx", "pre-ipo", "rates"] as const;

export const provider: PageProvider = {
  id: "markets",
  pages: (context) => marketPages(context),          // D 自己的实现
  derived: () => [
    { key: "markets", path: "/markets/", title: "Markets", includes: (page) => page.type === "market" },
    ...CATEGORIES.map((category) => ({
      key: `markets/category/${category}`,
      path: `/markets/category/${category}/`,
      title: category,
      includes: (page) => page.type === "market" && categoryOf(page.coin) === category,
    })),
  ],
};
```

语言首页的声明在 `providers/home.ts`（B）：编号 `home`，英语网址 `/`，九种非英语语言，子页是这种语言的文章、术语和市场页，`hreflangGroup: null`。英语首页是现有页面，同一个编号 `home`，语言不同，不冲突。

### 2.5 夹具和开关

`providers/fixtures.ts` 是 `fixture: true` 的提供者，带自己的台账 `FIXTURE_LEDGER`。编号和网址都带 `fixture`，不会和真实页面撞；德语没有任何夹具页面。它覆盖：只在部分语言可生成的文章（其中一份译文变旧、一份待首发、一份 `stale-critical`）、已撤下的文章和跟着被抑制的译文、`critical-fact-expired` 和 `value-changed`、待首发的术语和它的待首发译文、`batch-closed`（`batchOpen: false`、从没发布过）、从没发布过的 `market-ineligible`、只有 `withdrawn` 的市场页记录、`market-missing`、一个迁移了的旧合约 OLD（英语出说明页，日语在计划里出说明页而正式构建里被抑制，繁体中文 `migration-target-unavailable`，法语从没发布过所以 `ineligible` / `migration-never-published`）、另一个迁移了的旧合约 RETIRED（英语旧网址已撤下，日语旧网址虽然新合约在计划里可生成，也是 `suppressed` / `english-unavailable`），以及一个有子页、一个没有子页的目录页声明。每种状态、每个原因代号都有，`tests/publication-registry.test.mjs` 逐条钉着。

- **打开**：构建或出计划时设环境变量 `WEBSITE_FIXTURES=1`（只有 `1` 算开），或者出计划时加 `--fixtures`；在 node 里直接传 `resolvePublication({ ..., fixtures: true })`。
- **关闭**：不设，或设成别的值。**发布脚本和 CI 都不设 `WEBSITE_FIXTURES`**，正式构建（不是出计划、也没有显式要求夹具的发布构建）不得带夹具。夹具的台账和真实台账同一页同一语言都有记录时抛错。`tests/publication-plan.test.mjs` 在真实的出计划构建里核对：不设开关（或设成 `0`）时计划里没有任何夹具页面。
- **待办（留给工作包 E）**：发布脚本跑正式构建时，如果环境里是 `WEBSITE_FIXTURES=1`，让构建失败。怎样让构建知道「这是发布脚本的正式构建」由 E 定（B 不另造发布脚本的开关）；定下之后在 `source.ts` 里加这条检查并补测试，或由发布脚本在启动构建前自己拦。
- C、D 的夹具照这个文件写：同样标 `fixture: true`，编号带 `fixture`。

## 3 发布台账

`src/data/publish-ledger.json`，骨架里是 `{}`。只由发布脚本写。`tests/publication-ledger.test.mjs` 只要求它能通过下面的格式校验，不要求它是空的，E 写进记录之后测试照样通过。

| `ledger.ts` 导出 | 签名 |
|---|---|
| `readLedger(path, options?)` | `(path: string, options?: { preflight?: boolean }) => Ledger`，读文件并校验 |
| `parseLedger(raw, options?)` | `(raw: unknown, options?) => Ledger`，校验已解析的 JSON，有问题时一次报出全部 |
| `ledgerRecord(ledger, key, locale)` | `=> LedgerRecord \| null` |
| `ledgerTypeOfKey(key)` | `=> "learn" \| "glossary" \| "market" \| null` |
| `mergeLedgers(base, extra)` | 同一页同一语言两边都有时抛错 |
| `preflightEnabled(env?)` | 只有 `WEBSITE_PREFLIGHT=1` 为真 |

```ts
type Ledger = Record<string /* 页面编号 */, Partial<Record<LocaleCode, LedgerRecord>>>;
interface LedgerRecord {
  publishedAt?: string; revision?: number; revisionAt?: string; valuesHash?: string;
  factsHash?: string; modifiedAt?: string | null; withdrawn?: string; provisional?: true;
}
```

校验：编号只能是 `learn/`、`glossary/`、`markets/` 加 slug（`markets/category`、`markets/deployers` 是派生页面，不能有台账）；语言在语言表里；时刻写成 `2026-12-03T06:04:11Z`，而且是存在的日期和时刻（`2026-02-30T00:00:00Z`、`T24:00:00Z` 报错）；文章和术语有 `revision`（从 1 起的整数）和小写十六进制的 `valuesHash`，`revisionAt` 只在英语记录上；市场页有 `factsHash`，没有 `revision`；不认识的字段报错；没有 `publishedAt` 的只能是市场页、而且只有 `withdrawn` 一个字段；`provisional: true` 只在预检开关打开时接受。`site.ts` 读的是打包进构建的同一个文件。

## 4 取数标记登记模块、功能主张登记表

空壳，只有类型和读取函数。

- `src/lib/values/registry.ts`（之后归 C）：`ValueDefinition { id, volatile, read(source) }`、`VALUE_DEFINITIONS`（空）、`hasValue(id)`、`getValueDefinition(id)`、`readValue(id, source)`、`listValueIds()`。未知编号抛错。`checkedValues` 的指纹函数和 `scripts/values-fingerprint.mjs` 由 C 加在这里旁边。
- `src/config/feature-claims.ts`（之后归 E）：`FeatureClaim { id, version, text, check }`、`FEATURE_CLAIMS`（空）、`hasFeatureClaim(id)`、`getFeatureClaim(id)`、`listFeatureClaims()`。核对结果不写在这里。

## 5 界面词典

`src/i18n/ui/<命名空间>/<语言表的文件名>.json`，三个命名空间：`common`（B）、`learn`（C）、`markets`（D）。每个文件是扁平的「键 → 文字」，键形如 `date.published`，占位符写 `{name}`。骨架里 `common/en.json` 有日期标签、风险句、受限地区短句、「法律文件以英文为准」和语言名称，`learn/en.json`、`markets/en.json` 是 `{}`。

`src/i18n/ui.ts`：`UI_NAMESPACES`、`placeholders(text)`、`translate(dictionary, key, params?)`（缺键或缺参数抛错）。`tests/ui-dictionaries.test.mjs` 要求每个命名空间都有 `en.json`、文件名是语言表的文件名、没有空值、各语言的键集合和占位符与英文相同。这些文件在 `src/` 下，现有的源码测试照样扫描它们（品牌名、域名、禁用写法、延迟数字都不能出现）。

## 6 往 `dist/` 写文件的步骤挂在哪里

`integrations/publication.mjs` 的 `publication()` 是 `astro.config.mjs` 里最后一个集成。它的 `astro:build:done` 按文件名顺序导入 `build-steps/` 下的每个 `*.mjs`（不含 `*.test.mjs`），调用默认导出并等它结束；任何一步抛错，构建失败。第二步的对象清单写在这些步骤**之后**，是构建的最后一步，之后 `dist/` 不再改动。

```js
// apps/website/build-steps/10-version-marker.mjs（工作包 E）
import { writeFileSync } from "node:fs";
import { join } from "node:path";

export default async function ({ distDir, websiteRoot, logger }) {
  writeFileSync(join(distDir, "version.json"), "…");
  logger.info("version marker written");
}
```

- 文件名用数字前缀定先后。E 只加自己的文件，不改 `astro.config.mjs` 和这个集成。`tests/publication-build-steps.test.mjs` 只钉列举规则（按文件名排序、只认 `*.mjs`、不含 `*.test.mjs`），不要求目录是空的。
- 出计划的那次构建（第 7 节）不跑这些步骤（`WEBSITE_PUBLICATION_MODE=plan`，测试里实际调了一次钩子核对）。
- 步骤写的文件会被对象清单列进去（对象清单在全部步骤之后生成）；Astro 交给钩子的页面列表里没有这些文件，不要依赖它。
- `runBuildSteps(distDir, { directory?, logger? })` 和 `listBuildSteps(directory?)` 也导出了，测试用。

## 7 出计划的调用入口

```bash
node apps/website/scripts/publication-plan.mjs [--out <文件>] [--fixtures]
pnpm --filter @sairn/website publication:plan [--out <文件>] [--fixtures]   # 同上；参数前不要加 --：pnpm 10 会把它原样传给脚本，脚本按用法错误退出（退出码 2）
```

- 输出默认写到 `apps/website/.release/plan.json`（Git 忽略）。`--out` 相对当前目录。
- 做法：在临时目录里跑一次 `astro build`，加上只在这次注入的 `/publication-plan.json` 路由（`publicationPlan()`），这个路由在 plan 模式下算出计划；脚本读出来，填上 `commit`（`git rev-parse HEAD`，不在 git 里为 `null`），写到输出位置，再删掉临时目录。仓库里的 `dist/` 不动。用构建来算，是为了让用 `astro:content` 的提供者在计划里也能跑。正式构建里没有这个路由。
- 页面也会在临时目录里渲染一遍，所以市场快照过期等让构建失败的条件同样让出计划失败。
- `--fixtures` 等于设 `WEBSITE_FIXTURES=1`；环境里的 `WEBSITE_PREFLIGHT=1` 照常生效。
- 这次构建里路由不带参数调 `getPublication()` 得到的就是计划用的那一份 plan 模式结果（第 2.2 节），计划端点核对这一点。
- 脚本给这次构建设了 `ASTRO_TELEMETRY_DISABLED=1`（Astro 7.4.2 的 `@astrojs/telemetry` 认这个变量），出计划不向 `telemetry.astro.build` 发任何东西。正式构建 `astro build` 的遥测不在本接口的范围里。
- 退出码：0 成功；1 构建失败或注册接口报错（台账不合规、提供者的输入不合规等），不写输出文件；2 用法错误。
- 工作区有未提交的改动时，`commit` 仍是 `HEAD`，不代表工作区的内容。D 预看第 2 批时在临时工作树里提交后再出。

计划的格式（共用契约第 7 节）：

```json
{ "commit": "…",
  "pages": [
    { "key": "markets/xyz-tsm", "type": "market", "locale": "ja", "status": "pending", "reason": null,
      "indexable": true, "revision": null, "fingerprint": "9f2c…", "coin": "xyz:TSM", "intents": ["what_is", "fees"] },
    { "key": "markets/xyz-old", "type": "market", "locale": "en", "status": "notice", "reason": null,
      "indexable": false, "revision": null, "fingerprint": null, "coin": "xyz:OLD", "intents": [],
      "target": "markets/xyz-tsm" },
    { "key": "home", "type": "derived", "locale": "de", "status": "suppressed", "reason": "no-children",
      "indexable": true },
    { "key": "terms", "type": "existing", "locale": "en", "status": "live", "reason": null, "indexable": true }
  ] }
```

- 每个条目都有 `key`、`type`、`locale`、`status`、`reason`、`indexable`；有台账的三类另有 `revision`（市场页为 `null`）和 `fingerprint`；市场页另有 `coin`、`intents`；迁移说明页另有 `target`。不输出 `answers`。
- `status` 取 `pending`、`live`、`suppressed`、`withdrawn`、`ineligible`、`notice`；`reason` 是原因代号或 `null`，已撤下的是 `withdrawn`。
- 条目按页面编号排序，同一编号按语言表的顺序；同样的输入得到同样的文件。
- 在构建里直接要计划对象：`(await getPublication("plan")).plan(commit)`。
- `tests/publication-plan.test.mjs` 带和不带夹具各跑这个命令，夹具部分和 node 里算出的计划逐条相同。
