---
id: what-are-hip-3-markets
locale: en
title: "What are HIP-3 markets, and who deploys and is responsible for them?"
description: "What HIP-3 markets on Hyperliquid are, how a deployer launches and runs a perp dex, which protocol rules apply to deployers, and who is responsible for each market."
keyPoints:
  - "HIP-3 markets are perpetual futures markets that builders deploy and run on Hyperliquid."
  - "Each perp dex has its own margining, order books and deployer settings, and its deployer sets oracle prices and leverage limits."
  - "A deployer must stake HYPE under the protocol rules and can be slashed by validator vote."
  - "As a deployer, trade[XYZ] is responsible for its own markets, while the Hyperliquid protocol provides the shared trading infrastructure."
revision: 1
rules:
  - R1
claims: []
answers:
  - group: hip-3.what_is
    anchor: what-traders-need-to-know
  - group: hip-3.head
    anchor: who-is-responsible
  - group: hip-3.how_it_works
    anchor: what-a-deployer-sets
  - group: hip-3.other
    anchor: deployer-requirements-auctions-and-slashing
  - group: hip-3/perpetual futures.head
    anchor: what-traders-need-to-know
  - group: hip-3/perpetual futures.other
    anchor: what-a-deployer-sets
  - group: hip-3/oracle price.head
    anchor: what-a-deployer-sets
  - group: hip-3.news
    anchor: deployer-requirements-auctions-and-slashing
  - group: deployer:trade.xyz.head
    anchor: trade-xyz-as-a-deployer
  - group: deployer:trade.xyz.what_is
    anchor: trade-xyz-as-a-deployer
  - group: deployer:trade.xyz.other
    anchor: trade-xyz-as-a-deployer
  - group: deployer:trade.xyz.versus
    anchor: trade-xyz-as-a-deployer
related: []
nativeReviewed: false
---

HIP-3, a Hyperliquid improvement proposal, lets builders deploy their own perpetual futures markets on Hyperliquid without a listing decision by the protocol. Each HIP-3 market belongs to a perp dex run by a deployer, which defines and operates its markets, while the Hyperliquid protocol provides the shared HyperCore trading infrastructure.

## What traders need to know {#what-traders-need-to-know}

According to the [HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals), each perp dex features independent margining, order books and deployer settings.

The deployer of each market sets its oracle price and leverage limits, so these can differ between markets and between deployers.

A deployer can halt trading in an asset. According to the [HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals), a halt cancels all orders and settles positions at the current mark price. The deployer can later resume trading in the same asset.

## Who is responsible for a HIP-3 market {#who-is-responsible}

According to the [HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals), the deployer of a perp market is responsible for market definition, including the oracle definition and contract specifications, and for market operation, including setting oracle prices and leverage limits and settling the market if needed.

{{value:brand.name}} does not review, select or endorse any HIP-3 market. Every HIP-3 market shows the deployer's full name.

Questions about how a market is designed or run belong with its deployer.

## What a deployer sets {#what-a-deployer-sets}

A deployer chooses the oracle for each of its markets. The [HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals) notes that perps make the most sense when the underlying asset or data feed is well defined, difficult to manipulate and economically significant.

Any quote asset can be used as the collateral asset for a perp dex, and the deployer sets the leverage limits for each market.

A deployer can set different Hyperliquid fees on its own markets through an additional fee share and keep part of those fees, according to the [Hyperliquid fees page](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/fees).

## Deployer requirements, auctions and slashing {#deployer-requirements-auctions-and-slashing}

A deployer must stake HYPE before deploying a perp dex. According to the [HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals), the amount on mainnet is 500,000 HYPE. The documentation expects that requirement to decrease over time as the infrastructure matures.

The deployer staking requirement stays in force for a minimum period after the deployer's dex is deployed. According to the HIP-3 documentation, that period is at least 183 days.

A deployer's staked HYPE stays slashable during the deployer unstaking waiting period, even after the deployer has started unstaking. According to the HIP-3 documentation, that waiting period is 7 days.

According to the HIP-3 documentation, the first 3 assets deployed in any perp dex do not require auction participation. Additional assets go through a Dutch auction that is common to all perp dexs.

Validators decide by vote how much is slashed. As a general guideline, the HIP-3 documentation says irregular inputs that cause invalid state transitions or prolonged network downtime can be slashed up to 100%, irregular inputs causing brief network downtime up to 50%, and invalid inputs that cause network degradation or performance issues up to 20%. Slashing is technical and does not distinguish between malicious and incompetent behavior. Slashed HYPE is burned instead of being distributed to affected users.

## trade[XYZ] as a deployer {#trade-xyz-as-a-deployer}

trade[XYZ] is a deployer of HIP-3 markets. According to its [documentation](https://docs.trade.xyz/), it deploys perpetual markets through HIP-3, including equity indices, commodities and currencies.

As the deployer, trade[XYZ] is responsible for the definition and operation of its markets: oracle definitions, contract specifications, oracle prices, leverage limits and any settlement of those markets.

The Hyperliquid protocol is responsible for the shared infrastructure. HIP-3 markets inherit the HyperCore stack, including its margining and order books, and Hyperliquid validators can vote to slash a deployer for irregular market operation.

The trade[XYZ] documentation also says that its interface does not hold user assets or operate HyperCore.
