# 多语言底座的接口说明（工作包 B）

状态：2026-11-28 骨架提交（第 1–7 节）；2026-11-29 第二步（第 8 节：布局、页头页脚、语言切换器、语言首页、站点地图、发布清单和对象清单、夹具的渲染）；同日按第二步的对抗评审返工一轮（第 8.9 节）。第 1–7 节的接口在第二步只做了扩展，没有改动已有的签名；`alternates()` 的结果在返工里收窄成只含可收录的版本（第 2.2 节）。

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
                                               // 由接口算，提供者不报；提供者报的代号见契约第 3 节，
                                               // 含 C 的旧译文判定 stale-unverifiable（src/lib/learn/stale.ts）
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
| 译文，而原稿语言的版本不生成（默认英文版；文章和术语可以报 `sourceLocale`，见第 3 节） | 下面两行之一 | `english-unavailable`（优先于译文自己的原因；代号沿用旧名） |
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
| `alternates(key, locale)` | `=> ResolvedPage[]` | 互指标注的集合：同一 `hreflangGroup` 里生成了**并且可收录**的页面，含自己。不生成的页、不收录的页、组为空的页、迁移说明页返回 `[]`；不收录的版本也不出现在别的页的结果里。布局的 hreflang 和 `x-default`、发布清单的 `alternates` 都只从这里取 |
| `groupVersions(key, locale)` | `=> ResolvedPage[]` | 同组里生成了的全部版本（含不收录的，迁移说明页除外），含自己。只给语言切换器用，不用于 hreflang |
| `generatedPages()` | `=> ResolvedPage[]` | 路由的 `getStaticPaths` 从这里取 |
| `indexablePages()` | `=> ResolvedPage[]` | 生成并且 `indexable`：站点地图和发布清单的 `pages` |
| `excluded()` | `=> { key, locale, reason }[]` | 有台账或属于派生页面、但没有生成的页面 |
| `notices()` | `=> { key, locale, path, target }[]` | 生成了的迁移说明页 |
| `plan(commit)` | `=> { commit, pages: PlanEntry[] }` | 只在 plan 模式可用，build 模式抛错 |
| `unpairedLedgerRecords()` | `=> { key, locale }[]` | 没有任何提供者报的台账记录。配对规则的测试（C、D）用它 |

`ResolvedPage` 在 `ProvidedPage` 的字段之外另有 `status`、`reason`、`generated`、`target`（迁移说明页的新页面编号）、`ledger`（原始记录或 `null`）、`publishedAt`、`modifiedAt`、`stale`（译文的 `translatedFrom` 小于英文稿当前的 `revision`），以及第二步加的 `provider`（报这一页或声明这个派生页面的提供者的 `id`）和 `fixture`（来自 `fixture: true` 的提供者）。

**每个路由只按 `page.provider` 取自己负责的提供者的页面**，不按 `page.type`，也不按 `page.fixture`：同一个网址只能由一个模板渲染。C 的路由列出 C 的文章、术语提供者和 C 自己的夹具提供者，D 的路由列出 D 的市场类提供者和 D 自己的夹具提供者；B 的夹具路由只渲染 `B_FIXTURE_PROVIDERS`（`fixtures`、`fixtures-site`，从 `navigation.ts` 导出，第 8.6 节）。按 `page.type === "learn"` 过滤的路由会和 B 的夹具路由同时产出 `/learn/fixture-partial/`，Astro 7.4.2 默认（`prerenderConflictBehavior: "warn"`）只告警、跳过其中一条，构建照样成功；按 `!page.fixture` 过滤又会漏掉自己的夹具提供者。`fixture` 只说明页面来自夹具，不是路由的过滤条件。

**变旧告警归谁**：注册接口只算 `stale`，不看时间、不发告警。共用契约第 7 节「从英文稿的 `revisionAt` 起算超过 14 天构建时报警」由工作包 C 在文章和术语提供者的 `onResolved(publication, context)` 钩子里发：合并台账并算完状态后，注册接口把 `publication` 和同一次构建的 `context`（含 `context.now`、`context.mode`）直接传给每个已启用的提供者的 `onResolved()`。C 在钩子里遍历 `publication.pages`（取 `stale === true` 的译文与对应英文页的 `ledger?.revisionAt`，和 `context.now` 比较），**不在 `pages()` 里读台账，也不在 `pages()` 或 `onResolved()` 里重入调用 `getPublication()`**。

构建里不要自己调 `resolvePublication`，用 `site.ts`：

```ts
// src/pages/[...locale]/learn/[slug].astro 一类路由（C 的模板；D 的写法相同，列 D 的提供者）
import { getLocale } from "@/i18n/locales";
import { getPublication } from "@/lib/publication/site";

// 这个路由负责的提供者：C 的文章提供者和 C 自己的夹具提供者（编号由 C 定，这里是举例）
const C_PROVIDERS = ["learn-articles", "c-fixtures"];

export async function getStaticPaths() {
  const publication = await getPublication(); // 不带参数：出计划的那次构建里是 "plan"，否则 "build"
  return publication.generatedPages()
    .filter((page) => C_PROVIDERS.includes(page.provider) && page.type === "learn")
    .map((page) => ({
      params: { locale: getLocale(page.locale).segment ?? undefined, slug: page.key.slice("learn/".length) },
      props: { page },
    }));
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
- C、D 的夹具照这个文件写：同样标 `fixture: true`，编号带 `fixture`，由自己的路由按 `page.provider` 渲染（第 2.2 节）。
- **只跑一个工作包的提供者**：夹具开关打开时，`WEBSITE_FIXTURE_PROVIDERS=<id>,<id>…` 让这次构建只运行列出的提供者（夹具的和正式的都算，`source.ts` 的 `selectProviders()`），列了不存在的编号就失败。B 的验收构建列 B 的四个（`B_PROVIDERS`：`existing`、`language-home`、`fixtures`、`fixtures-site`），所以「一种一个页面都没有的语言」这类整站断言不受 C、D 的页面影响；另一次不设它的夹具构建跑全部提供者，只做整站的一致性检查。夹具开关没开时这个变量连解析都不做，正式构建总是跑全部提供者。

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

校验：编号只能是 `learn/`、`glossary/`、`markets/` 加 slug（`markets/category`、`markets/deployers` 是派生页面，不能有台账）；语言在语言表里；时刻写成 `2026-12-03T06:04:11Z`，而且是存在的日期和时刻（`2026-02-30T00:00:00Z`、`T24:00:00Z` 报错）；文章和术语有 `revision`（从 1 起的整数）和小写十六进制的 `valuesHash`，`revisionAt` 只在原稿语言的记录上（默认英语；提供者报了 `sourceLocale` 的按它，合并时检查）；市场页有 `factsHash`，没有 `revision`；不认识的字段报错；没有 `publishedAt` 的只能是市场页、而且只有 `withdrawn` 一个字段；`provisional: true` 只在预检开关打开时接受。`site.ts` 读的是打包进构建的同一个文件。

**原稿语言**（运营方 2026-12-17 定）：文章和术语的提供者可以报 `sourceLocale`（省略是英语），同一页面的各语言要报同一个值。原稿先算状态，译文跟原稿：原稿不生成，译文（包括英语）也不生成；`stale` 和变旧告警用原稿的 `revision`、`revisionAt` 算。市场页和问答仍以英语为原稿，报别的值就抛错。`x-default` 照旧只指英文版，没有英文版就不输出。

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

- 第二步的完整顺序：构建渲染全部页面（含站点地图端点和只在构建里存在的 `/publication-manifest.json`）→ 钩子读出并删掉 `dist/publication-manifest.json` → 按文件名运行 `build-steps/*.mjs` → 算出 `.release/published.json`（按落盘后的文件算 `sha256`）→ 最后算 `.release/objects.json` → 连同 `fixture-pages.json` 一起替换（第 8.7 节；集成第 2 轮返工起先全部算好、写成临时文件，再依次改名，`objects.json` 最后；第 3 轮返工起三份带同一个 `generation`，普通构建也写 `fixture-pages.json`）。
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
- 每次运行在 `apps/website/.release/plan-build-*/` 建自己的构建目录，开始时在标准输出打印 `publication-plan: building in <目录>`；正常结束、失败和收到 `SIGINT`、`SIGTERM`、`SIGHUP` 时都删掉它（收到信号时退出码为 128 加信号编号）。`apps/website/.release` 是 `dist/` 或落在 `dist/` 里（例如是指向 `dist/` 的符号链接，按设备号和 inode 判断）时拒绝运行，退出码 1，什么都不建（集成第 2 轮返工，2026-11-30）。
- 退出码：0 成功；1 构建失败、注册接口报错（台账不合规、提供者的输入不合规等）或 `.release` 落在 `dist/` 里，不写输出文件；2 用法错误；128 加信号编号：被中断。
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

## 8 第二步：布局、路由、站点地图和两份清单

### 8.1 路由

按 Astro 7.4.2 的实现定（`node_modules/astro/dist/core/config/schemas/base.js` 的 `i18n` 选项、`dist/i18n/`）：没有用 Astro 自带的 `i18n` 路由。它的 `fallback` 会拿别的语言顶替缺失的译文，`redirectToDefaultLocale` 和中间件按请求做跳转，都和共用契约第 1 节冲突（不跳转，没有译文就不生成），而它的路由本身也还要我们写成按语言的目录或动态参数。所以用动态路由参数：每类页面的路由放在 `src/pages/[...locale]/<目录>/`（英语的 `locale` 是 `undefined`，其他语言取 `getLocale(code).segment`），语言首页是 `src/pages/[locale]/index.astro`，页面集合都从 `getPublication().generatedPages()` 取。没有任何按请求头的跳转。

### 8.2 布局 `Base.astro`、`Nav.astro`、`Footer.astro`

| 组件 | 属性（第二步新增的标 *） | 行为 |
|---|---|---|
| `Base` | `locale?`、`pageKey?`，其余同 `PageSeo` | `<html lang dir>` 和 `og:locale` 按 `locale`（默认英语）。给了 `pageKey` 时：这一页必须在这种语言里生成，否则构建失败；网址取注册接口里的 `path`；**收录与否只看注册接口的 `indexable`**：可收录的页面规范网址指向自己并输出互指标注（`publication.alternates()`：同组里生成并且可收录的语言，含自己，`x-default` 只在英语版在其中时出现并指向它），不收录的页面一律 `noindex`、没有规范网址和互指标注。模板再传 `noIndex` 时只能和注册接口一致，矛盾（`indexable: true` 却 `noIndex={true}`，或反过来 `noIndex={false}`）就让构建失败（`src/lib/publication/indexing.ts`）；要改收录，改提供者报的 `indexable`。不给 `pageKey`（现有页面）时规范网址照旧，收录按网址在注册接口里找（`governingPage()`：网址上已生成的那一页，没有就取网址所在的子树页，`/blog/<文章>/` 归 `/blog/`）：找到了就同样只看它的 `indexable`，模板的 `noIndex` 与它矛盾也让构建失败；注册接口不认识的网址照旧 |
| `Nav` | `locale?`、`pageType?` * | 文字按语言；英语保留首页各区块的锚点；每种语言加上本语言已生成的目录页（`NAV_DIRECTORIES`：`learn`、`glossary`、`markets`，`/markets/` 生成后取代英语的 `#markets` 锚点）；Logo 链到本语言首页（没有就链 `/`）。两个属性都不给时（现有页面），进终端的链接和以前逐字相同。**新页面给了 `locale` 就必须给 `pageType`**，只给 `locale` 时构建失败（`terminal-links.ts` 的 `headerTerminalUrl()`），不再默认成 `home`：C 的文章页传 `learn`、术语页传 `glossary`，D 的市场目录、品类、部署方和市场页传 `markets`，语言首页传 `home`。只给 `pageType` 时语言按英语 |
| `Footer` | `livePause?`、`locale?`、`pageKey?` * | `locale` 不给时取网址所在的语言；`pageKey` 不给时按网址在注册接口里找。文字、受限地区说明（`<p data-restricted-notice>`，链接在句子里，指向 `/terms/#22-restricted-persons`）按语言；非英语页面的法律链接仍指英文页（带 `hreflang="en"`），并多一句「法律文件以英文为准」（`data-legal-english`）；末尾是语言切换器 |

C、D 的模板：`<Base locale={page.locale} pageKey={page.key} …>`（不另传 `noIndex`）、`<Nav locale={page.locale} pageType="learn" />`（术语页 `"glossary"`，D 的页面 `"markets"`）、`<Footer locale={page.locale} pageKey={page.key} />`。

### 8.3 语言切换器、语言首页、404

- `src/lib/publication/navigation.ts`：`languageLinks(publication, { key?, locale })` 给出切换器的链接（别的每种语言：同组的对等版本 → 那种语言的首页 → 不显示）；`directoryLinks(publication, locale)`；`languageHomes(publication)`；`homePage(publication, locale)`；`pageAtPath(publication, path)`。组件 `LanguageLinks.astro`（页脚里）、`LanguageHomeLinks.astro`（404 正文里）只渲染这些结果，都是普通链接，不写 Cookie、不用浏览器存储。
- 语言首页的内容取自英语首页已有的句子（Hero 的眉题、账户区块的两句），正文列出本语言已生成的目录，附上本语言的风险句。进终端的入口统一放在页头（`utm_campaign=<语言>_home`，按语言表带 `lang`）。它只有指向自己的规范网址，没有互指标注。
- 404 仍是英文页、不收录，正文里只多一组已生成的语言首页的链接；这组链接没有标题行，组名只是 `<nav>` 的 `aria-label`，可见文字只有各语言的名称。

### 8.4 界面词典 `common`

`src/i18n/common.ts`：`commonDictionary(locale)`、`commonText(locale, key, params?)`（`{brand}` 总是填品牌名）、`splitAround(text, placeholder)`（把带链接或 `<time>` 的句子拆成前后两段）、`autonym(locale)`（切换器里每种语言用它自己的名字）。英文是源；九种译文是 2026-11-29 的**临时译文**，只为让带夹具的构建和测试能跑，正式译文由 Codex 从英文重新翻译后覆盖。

### 8.5 站点地图

`src/lib/publication/sitemap.ts`（纯函数）：`sitemapEntries(publication, siteUrl)` 取「生成并且可收录」的页面，`lastmod` 是台账的 `modifiedAt`，没有就 `publishedAt`，没有台账不写；`buildSitemaps(entries, siteUrl, limits?)` 检查后写出索引和各语言文件，任何问题都抛错：不在主域上、没有尾斜线、带查询或片段、重复、单个文件超过 45,000 条或 50 MB。条目按网址排序，索引按语言表，没有构建时间。端点是 `src/pages/sitemap-index.xml.ts` 和 `src/pages/sitemap-[file].xml.ts`，经 `src/lib/publication/site-sitemaps.ts` 一次构建只算一次；端点抛错时 Astro 让构建失败。旧地址 `/sitemap-0.xml`（`@astrojs/sitemap` 时代全站唯一的站点地图）由 `src/pages/sitemap-0.xml.ts` 保留：内容和 `/sitemap-index.xml` 逐字节相同，是指向各语言文件的索引，这样直接提交过旧地址的搜索引擎能取到所有语言，而不只是英语；它不列在索引里，页面也不链接它（集成分支第 1 轮返工，2026-11-29）。`astro.config.mjs` 里已经没有 `@astrojs/sitemap`；依赖本身留到去掉依赖的那个改动（工作包 B 交付物第 9 条的第 2 个改动）。

### 8.6 夹具的渲染、故障注入和规模构建

- 夹具路由 `src/lib/publication/fixture-page.astro`（规则 `/[...fixture]`）只在 `WEBSITE_FIXTURES=1` 时由 `publication()` 注入，渲染 B 的两个夹具提供者的已生成页面（含夹具的目录页），所以普通构建里连这个路由都没有。
- `providers/fixtures-site.ts`（`fixture: true`）补了构建检查要用的几种情况：英语和阿拉伯语都可生成的术语（从右到左的页面和阿拉伯语首页），一页生成了但不收录、也不算子页的韩语页面（韩语有页面、没有站点地图文件），以及规模构建：`WEBSITE_FIXTURE_SCALE=<n>` 再加约 n 页十种语言的文章。
- `WEBSITE_FIXTURE_SITEMAP_FAULT=off-domain|duplicate|too-many|too-large` 只在夹具开关打开时生效，给站点地图注入一种错误，测试用它证明构建会失败（`src/lib/publication/fixture-faults.ts`）。
- `WEBSITE_FIXTURE_CASE` 同样只在夹具构建里读，测试用它造评审指出的四种情况：`noindex-conflict`（夹具路由给 `learn/fixture-partial` 英语版传 `<Base noIndex>`，注册接口里它可收录，构建必须失败）、`noindex-without-key`（同一页同样的 `noIndex`，但不传 `pageKey`，像现有页面那样调用，构建同样必须失败）、`nav-without-page-type`（夹具路由只给 `<Nav locale>`，构建必须失败）、`english-noindex`（夹具提供者把 `learn/fixture-partial` 英语版报成不收录、译文照旧，构建成功，任何一页的互指标注和 `x-default` 里都没有它）。
- 夹具专用的输入（上面两个变量、`WEBSITE_FIXTURE_SCALE`、`WEBSITE_FIXTURE_PROVIDERS`）都在用到的地方才读：夹具提供者在 `pages()` 和 `ledger` 被注册接口调用时才算规模页面，模块顶层不读环境变量。所以普通构建里设了非法值也不受影响（`site.ts` 在普通构建里也会导入全部提供者）。
- `node tests/site-build.mjs <outDir> <cacheDir>`：把官网构建到别的目录（必须在 `apps/website/` 里面），开关从环境变量读，`WEBSITE_RELEASE_DIR` 把两份清单写到别处。`tests/i18n-site-build.test.mjs` 用它在 `.release/` 下做带夹具的构建：一次只跑 B 的提供者，B 的整站断言在它上面；一次跑全部提供者，做整站的一致性检查和 B 自己那些页面的检查（按夹具路由写在 `<main>` 上的 `data-fixture-provider` 认出 B 的页面）。普通构建「没有夹具」按结构判断（`tests/i18n-site-checks.mjs` 的 `checkNoFixtures()`）：`dist/` 里每个 HTML 文件都必须是 `published.json` 的 `pages` 或 `notices` 里的页面（条目的 `file` 必须是它网址对应的文件），或者是 `published.json` 的 `staticPages` 里的静态页（第 8.7 节：构建时按 Astro 报告的静态路由产物记下，现在是 `404.html`、`blog/index.html` 和博客文章页），多出来的一律报错（`checkRegisteredHtml()`，2026-11-29 第三轮），所以去掉标记、挪到别的路径下的夹具页也查得出；静态页的 `sha256` 也要和产物一致，所以夹具正文盖在已登记的博客页上也查得出（`checkStaticPages()`）；C、D 以后加了生成但不收录、又不是迁移说明页的正式页面，要把它的路由加进 `integrations/publication.mjs` 的 `STATIC_ROUTES`；没有一页带夹具路由的 `data-fixture-provider` / `data-fixture-page`；`dist/` 的文件、`objects.json` 的对象、站点地图的网址都不在 B 的夹具提供者向注册接口报的页面（各种状态，含 `fixture-learn` 这类夹具目录页）的路径上或路径下，`published.json` 里也没有这些页面的编号和网址（`tests/fixture-inventory.mjs` 在 node 里解析出这份名单）。正文里写了 fixture 一词的正常页面不受影响。C、D 的夹具提供者要读内容集合，node 里解析不了，它们的夹具由合并夹具构建写出的 `fixture-pages.json` 查（下一段）。`/blog/<slug>/` 的文章页按 Astro 实际生成的结果放行（`staticPages`），测试不读源文件的 front matter，也不写死文件名单（集成分支第 2 轮返工，2026-11-30）。任何产物检查都不按编号、路径、标题或正文里的 fixture 一词或夹具的字样认夹具。

所有夹具提供者合在一起的名单（集成分支第 1 轮返工，2026-11-29）：带夹具的构建另在发布目录写一份 `fixture-pages.json`（`{ generation, pages: [{ key, locale, path, provider }] }`），列出每个 `fixture: true` 的提供者报的或声明的页面，各种状态都在；普通构建也写它，`pages` 是空的（集成分支第 3 轮返工起，契约第 7 节 2026-11-30：三份清单带同一个 `generation`，不再删掉它），注册接口在普通构建里报出夹具页时构建失败。`tests/built/integration-site.test.mjs` 用合并夹具构建的这份名单核对普通构建的 `published.json`（`pages`、`excluded`、`notices`）：按提供者的标志认，不按编号或路径里的 fixture 一词（`tests/fixture-inventory.mjs` 的 `fixtureEntriesIn()`）；集成第 2 轮返工起，也用它跑整套 `checkNoFixtures()`：普通 `dist/` 的任何文件（不只 HTML）、`objects.json` 的对象和站点地图网址落在任何夹具提供者的页面路径上或路径下都报错。它不进 `published.json`，发布脚本不读它。

### 8.7 发布清单和对象清单

- `src/lib/publication/manifest.ts` 的 `manifestData(publication)` 在构建里算出 `pages`（可收录的页面：网址路径、`dist/` 里的文件、日期、`revision`、`translatedFrom`、`stale`、`answers`、`alternates`）、`excluded`、`notices`，由只在构建里存在的 `/publication-manifest.json` 交给钩子。
- `integrations/release-files.mjs`：`publishedManifest()` 补上完整网址和每个文件的 `sha256`，文件不在 `dist/` 里就失败；`objectManifest()` 列出 `dist/` 的每个文件（路径、字节数、MD5、缓存分组：`_astro/` 下是 `hashed`，`.html` 是 `html`，其余 `static`）；`releaseDirectory()` 默认 `apps/website/.release/`，`WEBSITE_RELEASE_DIR` 可改，但**不能是 `dist/` 或它下面的目录**（按设备号和 inode 判断，不比字符串：经符号链接的父目录、大小写不敏感的文件系统上的大小写别名如 `…/DIST`，都算 `dist/`；`dist/` 必须已经存在）：那样 `published.json` 会被当成要上传的对象，最后写的 `objects.json` 又不在自己的清单里。`assertOutsideDist()` 在钩子一开始就检查，不成立就让构建失败，什么都不写。两份清单和 `fixture-pages.json` 的路径也在写任何东西之前逐个检查（`assertReleaseTarget()`，普通构建也查 `fixture-pages.json`，因为它也写这份文件）：已经存在而且是符号链接（不论指向哪里），或不是普通文件，或真实路径落在 `dist/` 里，构建都失败；三份文件一起替换（`replaceReleaseFiles()`，集成第 2 轮返工）：先全部算好（普通构建报出夹具页也在这一步之前失败），各写成发布目录里的新临时文件（`O_CREAT | O_EXCL`），改名前再查一次目标，然后依次改名到目标上，`objects.json` 最后；任何一步在改名之前失败，都删掉临时文件，旧的清单原样保留，不留下新旧两代混合的状态。改名替换的是目录项本身，不会顺着链接写，也不会写穿硬链接。`published.json` 另有 `staticPages`：`[{ key, route, file, sha256 }]`，是不收录的现有页面（`404`、`blog`）和博客文章页，按 Astro 在 `astro:build:done` 里报告的各路由产物（`assets`）记下，路由表是 `STATIC_ROUTES`（`/404`、`/blog`、`/blog/[...slug]`）。格式见共用契约第 7 节；`builtAt` 是钩子运行的时刻（到秒）。
- **同一代**（集成分支第 3 轮返工，契约第 7 节 2026-11-30）：`published.json`、`fixture-pages.json`、`objects.json` 都带同一个 `generation`（`newGeneration()`，每次构建随机生成的 32 位十六进制数，`published.json` 和 `objects.json` 里排第一个字段）。普通构建也写 `fixture-pages.json`，`pages` 为空。`replaceReleaseFiles()` 把三份先写成临时文件、逐个读回核对 `generation`，改名前再查一次目标，然后按 `published.json`、`fixture-pages.json`、`objects.json` 的顺序逐个改名；改名之间被杀（`SIGKILL`、断电）会留下两代混合的文件和没改名的临时文件，这一步做不成一个原子操作。所以**读取方一律经 `readReleaseFiles(releaseDir)`**：三份都不在时返回 `null`；只在一部分、有一份没有 `generation`、或三份的 `generation` 不同，就抛 `code` 为 `RELEASE_MIXED_GENERATION` 的错，不按其中任何一份继续。产物测试的共用读取函数（`tests/i18n-site-checks.mjs` 的 `loadSite()`、`tests/built/page-types.mjs` 的 `readPublished()`）、`integration-site` 的夹具名单和两个网站副本里的首发测试都经它读；以后的发布脚本（工作包 E）也要经它读。下一次构建开始时（`astro:build:start` 钩子，`finishBuild()` 写之前再清一次）删掉上次留下的临时文件（`removeStaleTemporaries()`，只删 `.<名字>.<pid>-<12 位十六进制>.tmp` 这种名字），然后正常覆盖三份。出计划不读这三份文件（它在自己的临时目录里构建，只写 `plan.json`），所以没有核对的地方。
- 出计划的那次构建（`WEBSITE_PUBLICATION_MODE=plan`）不注入清单的路由、不写这三份文件、不跑 `build-steps/`、不清临时文件。

### 8.8 方向和字体

- 共用的布局、页头页脚、语言首页和切换器只用逻辑方向的类名（`ms-`、`me-`、`ps-`、`pe-`、`text-start` 等），`tests/i18n-layout.test.mjs` 扫描这些文件。首页现有组件里的物理方向类名没动（首页只有英文）。
- `Ltr.astro` 的路径和属性不变：`<Ltr>{coin}</Ltr>` 输出 `<bdi dir="ltr">`。
- `src/styles/locale-fonts.css`（`Base.astro` 引入）写整站的 `--font-sans`：`var(--font-plex-sans)`，然后按 `:lang()` 给中、日、韩、阿拉伯、天城文的系统字体，最后才是通用族 `ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`。英语和没有名单的语言是 Plex 加通用族，和以前同一串。为此 `astro.config.mjs` 的 `fonts` 段里 Plex Sans 的 `fallbacks` 只留 `"IBM Plex Sans"`，通用族从 Fonts API 生成的 `--font-plex-sans` 里移到这里（契约第 15 节 2026-11-29 把 `fonts` 段归给 B 第二步）。这些规则不在层里，盖过 `global.css` 的 `@theme` 里那句 `--font-sans: var(--font-plex-sans)`。不下载字体，不改内容安全策略。没有在真机或浏览器里看过各语言的渲染。

### 8.9 第二步评审后的返工（2026-11-29）

Codex 对 `f06c000e..004db42c` 做了只读的对抗评审，下面是改动后接口上能看到的变化，每条的推演和测试记在任务记录里。

- 收录只有一个来源：注册接口的 `indexable`。`alternates()` 只含可收录的版本，`groupVersions()` 给切换器；`<Base pageKey noIndex>` 与注册接口矛盾时构建失败（第 2.2、8.2 节）。
- 路由按 `page.provider` 取页面，示例和 `ResolvedPage.fixture` 的注释都改了；`<Nav locale>` 必须带 `pageType`（第 2.2、8.2 节）。
- `WEBSITE_FIXTURE_PROVIDERS` 让夹具构建只跑列出的提供者，B 的验收构建只跑 B 的四个（第 2.5 节）。
- 发布目录不能在 `dist/` 里（第 8.7 节）；各语言的系统字体排在通用族之前（第 8.8 节）；夹具专用的输入只在用到时读，`WEBSITE_FIXTURE_CASE` 造评审里的三种情况（第 8.6 节）；404 的语言链接没有标题行（第 8.3 节）。

第二轮返工（Codex 复审 `f06c000e..14e39171`）：

- 两份清单的路径是符号链接、不是普通文件或真实路径在 `dist/` 里时构建失败，写入不跟随链接（第 8.7 节）。
- 不给 `pageKey` 的页面按网址找注册页，`noIndex` 与它矛盾时构建失败（第 8.2 节 `Base` 一行；`WEBSITE_FIXTURE_CASE=noindex-without-key`，第 8.6 节）。
- 普通构建的夹具检查按结构判断，不再在全部文件里搜 fixture 一词（第 8.6 节）。

第三轮（Codex 复审 `f06c000e..15951431` 之后，负责人批准的第三轮）：

- 发布目录和两份清单是不是 `dist/` 或落在它里面，按设备号和 inode 判断，不比路径字符串；大小写不敏感的文件系统上的 `…/DIST`、经符号链接的父目录都算 `dist/`（第 8.7 节）。
- 普通构建的夹具检查先按注册结果核对 HTML：`dist/` 里每个 HTML 都必须是 `published.json` 的页面、说明页或静态页（当时是写死的 `UNLISTED_STATIC_FILES`，集成第 2 轮返工起是 `published.json` 的 `staticPages`），多出来的报错（第 8.6 节）。
- 出计划的测试按注册接口给每页记的 `fixture`（来自提供者的 `fixture: true`）认 B 的夹具，不再看编号里有没有 fixture 一词（`tests/fixture-inventory.mjs` 的 `bFixtureIds()`、`fixturePlanEntries()`）。

## 9 已知局限（集成分支第 3 轮返工，2026-11-30）

下面几条是 Codex 对集成分支第 3 轮的评审（`int3-b.md`）里成立、但协调会话定为这一轮不修的问题。每条写明写法、为什么这一轮不修、靠什么兜底。

- **普通构建经 `build-steps/` 改写已登记页面的正文后，会为改写后的文件重新登记哈希**（评审 B 重要 2）。写法：在 `build-steps/` 里放一个步骤，把 `/blog/`、`/blog/<文章>/` 这类已登记页面的正文换掉（保留 `noindex`、去掉夹具标记）；钩子在全部步骤之后才算 `published.json` 的 `sha256`（`staticPages` 也是），于是记下的是改写后的指纹，`checkNoFixtures`、`checkManifests`、`checkInternalLinks` 都过。为什么不修：`build-steps/` 是给别的工作包往 `dist/` 写文件的挂接点（第 6 节），按设计排在清单之前；要查出「步骤改了 Astro 渲染出的页面」，得在步骤运行前先记下 Astro 产物的指纹、运行后逐个比对，并定下哪些文件允许步骤改，这是改构建代码和接口约定的事，超出这一轮「只修会让正常内容或正常发布出错的问题」的范围。兜底：`build-steps/` 下的每个文件都是经代码评审进来的开发改动（现在目录里只有 `README.md`），评审时核对它只写自己的文件、不改已渲染的页面。
- **出计划在信号处理器装好之前收到信号会留下临时目录；`--out` 可以指到 `dist/` 里**（评审 B 次要 1）。写法：`scripts/publication-plan.mjs` 先建 `.release/plan-build-*` 再装 `SIGINT`/`SIGHUP`/`SIGTERM` 的处理器，在这几毫秒里收到信号，进程按默认行为退出，目录留着；`--out dist/plan.json` 时命令退出 0，`dist/` 里多出一个 `objects.json` 没登记的文件。为什么不修：前一条只在「刚打印目录就立即中断」时出现，留下的目录在 git 忽略的 `.release/` 下，不进产物；后一条要人手把输出指进 `dist/`。两者都不影响正常的出计划和发布。兜底：留下的 `plan-build-*` 可以直接删；`dist/` 里多出的文件会让下一次产物测试的「对象清单等于 `dist/`」失败（`objects.json` 在构建时生成，之后写进 `dist/` 的文件对不上），发布前的构建会重新生成 `dist/`；出计划的用法在第 7 节写明默认输出到 `.release/plan.json`。
- **夹具清单只校验顶层是数组**（评审 B 次要 2）。写法：在夹具构建的内部数据里注入 `fixtures: [null, {}, 17]`，`finishBuild()` 只查 `Array.isArray`，三项原样写进 `fixture-pages.json`。为什么不修：内部数据由注册接口自己生成（`src/lib/publication/manifest.ts`，只收 `fixture: true` 的提供者报的页面），只有人为改构建产物才会出现；它只给测试用，发布脚本不读它。兜底：`tests/built/integration-site.test.mjs` 要求合并夹具构建的名单里有 B、C、D 的四个夹具提供者（`fixtures`、`fixtures-site`、`learn-fixtures`、`markets-fixtures`）的条目，名单被换成坏条目时这一项失败；坏条目夹在正常条目中间时，`checkNoFixtures()` 读到 `null.path` 抛 `TypeError`，检查中止（仍是测试失败，不会放行，只是没有逐条的诊断）。注册接口报夹具页的形状有自己的单元测试（`tests/publication-registry.test.mjs`）。
- **两个构建同时用同一个发布目录时，后启动的会删掉前一个正在替换的临时文件**（集成第 3 轮 Codex 核对，B 次要）。写法：两个构建共用 `.release/`，A 第一次改名之后 B 的 `astro:build:start` 钩子清理上次留下的临时文件，把 A 还要改名的两份删掉，A 以 `ENOENT` 失败。为什么不修：一个工作树同时只跑一个构建；出计划用自己的 `plan-build-*` 目录，发布脚本按提交号建独立的运行目录（工作包 E 的设计）。兜底：失败是显式的；读取方的 `generation` 核对拒绝留下的混代清单，下一次构建正常覆盖。
- **构建在改写 `dist/` 之后、换上新清单之前失败时，`.release/` 里留着上一次的三份清单，它们彼此一致，但和新的 `dist/` 对不上**（集成第 3 轮把关）。为什么不修：失败的构建本来就不能拿去发布。兜底：产物测试的「对象清单等于 `dist/`」会失败；工作包 E 的发布脚本实现时，上传前要按对象清单逐个核对 `dist/` 的文件和 MD5。
