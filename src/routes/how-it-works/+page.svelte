<script lang="ts">
	import { resolve } from '$app/paths';
	import { DEFAULT_FAMILIES, FAMILY_ROLE_LABELS } from '#lib/data/families.ts';
	import { REGIONS } from '#lib/data/regions.ts';
	import { SHOP_RULES, TIERS, type ShopRule, type Tier } from '#lib/data/tiers.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// Everything below comes from the generator's own tables, so this page
	// can't drift from what the generator actually does.

	const people = (n: number) => n.toLocaleString('en-US');

	/** Where a kind of shop turns up, from its per-size minimums (-1: never, 0: maybe, 1+: always). */
	function whereFound({ type, minByTier }: ShopRule): string {
		// A thorp's "general store" is a passing peddler (the text below says so).
		const has = (t: Tier) => !(type === 'general' && t.index === 0);
		const always = TIERS.filter((t) => has(t) && minByTier[t.index] >= 1);
		const maybe = TIERS.filter((t) => has(t) && minByTier[t.index] === 0);
		const last = TIERS[TIERS.length - 1];
		const parts: string[] = [];
		if (always.length) {
			const [first, end] = [always[0], always[always.length - 1]];
			parts.push(
				end === last
					? `Always, from a ${first.label.toLowerCase()} up`
					: first === end
						? `Always in a ${first.label.toLowerCase()}`
						: `Always, ${first.label.toLowerCase()} to ${end.label.toLowerCase()}`
			);
		}
		if (maybe.length) {
			parts.push(`sometimes in a ${maybe.map((t) => t.label.toLowerCase()).join(' or ')}`);
		}
		const text = parts.join('; ');
		return text.charAt(0).toUpperCase() + text.slice(1);
	}
</script>

<article class="how">
	<header class="intro">
		<h1>How Wares &amp; Whispers works</h1>
		<p class="lede">
			Wares &amp; Whispers is a free town, shop and shopkeeper generator for Dungeons &amp; Dragons
			5e. It builds a settlement the size of a real medieval one, fills it with the shops that size
			of place could support, stocks them with SRD items at sensible prices, and puts a shopkeeper
			behind every counter with a name, a greeting, a few quirks and a rumor for the party.
		</p>
		<p><a class="btn primary" href={resolve('/')}>Generate a settlement</a></p>
		<nav class="contents" aria-label="On this page">
			<a href="#sizes">Sizes</a>
			<a href="#shops">Shops</a>
			<a href="#families">Families</a>
			<a href="#rumors">Rumors</a>
			<a href="#regions">Regions</a>
			<a href="#stock">Stock &amp; prices</a>
			<a href="#seeds">Seeds</a>
			<a href="#campaigns">Campaigns</a>
			<a href="#questions">Questions</a>
		</nav>
	</header>

	<section id="sizes">
		<h2>Settlements sized like real ones</h2>
		<p>
			Most medieval people lived in villages of a few hundred. A city of ten thousand was a big
			deal, and one of twenty-five thousand was rare. The eight sizes follow the population ranges
			in S. John Ross's <cite>Medieval Demographics Made Easy</cite>. Pick one, or leave it on
			"Random (realistic odds)", which turns up villages far more often than cities, the way a real
			map would.
		</p>
		<div class="table-wrap">
			<table>
				<thead>
					<tr>
						<th scope="col">Size</th><th scope="col">People</th><th scope="col">What it's like</th>
					</tr>
				</thead>
				<tbody>
					{#each TIERS as tier (tier.id)}
						<tr>
							<th scope="row">{tier.label}</th>
							<td class="num">
								{people(tier.min)}–{people(tier.max)}{tier === TIERS[TIERS.length - 1] ? '+' : ''}
							</td>
							<td>{tier.blurb}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>

	<section id="shops">
		<h2>Shops that scale with the town</h2>
		<p>
			Every kind of shop needs enough people nearby to keep it in business: one blacksmith for every
			fifteen hundred or so. The number of each kind is the population divided by that figure, so a
			village has a smith and a general store while a city has a dozen weaponsmiths. A few of each
			are written up in full, and "Detail one" writes up another when the party goes looking. Small
			places always keep somewhere to buy the basics, so the game stays playable.
		</p>
		<div class="table-wrap">
			<table>
				<thead>
					<tr>
						<th scope="col">Shop</th><th scope="col">One for every</th><th scope="col">
							Where you'll find one
						</th>
					</tr>
				</thead>
				<tbody>
					{#each SHOP_RULES as rule (rule.type)}
						<tr>
							<th scope="row">{rule.label}</th>
							<td class="num">{people(rule.supportValue)} people</td>
							<td>{whereFound(rule)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<p>
			A village smith sells both weapons and armor; from a small town up that trade splits between a
			weaponsmith and an armorer. A thorp has no shops at all, though a peddler may be passing
			through. Bigger places stock rarer items and charge a little less for them.
		</p>
	</section>

	<section id="families">
		<h2>The same families, everywhere in your world</h2>
		<p>
			Every shop of a kind is run by a member of the same family, in every town. Your players will
			start to recognize them on sight: the dwarf at the forge, the halfling behind the counter, the
			gnome surrounded by smoke. Each keeper gets their own first name, a greeting, one or two
			quirks and a bargaining style, and every family can be rewritten on the Families page.
		</p>
		<ul class="families">
			{#each DEFAULT_FAMILIES as family (family.id)}
				<li class="card family" style:--frame={family.color}>
					<h3>
						<span class="emblem" aria-hidden="true">{family.emblem}</span>
						{family.groupName.charAt(0).toUpperCase() + family.groupName.slice(1)}
					</h3>
					<p class="role muted">{FAMILY_ROLE_LABELS[family.id]} · {family.race}</p>
					<p>{family.personality}</p>
				</li>
			{/each}
		</ul>
	</section>

	<section id="rumors">
		<h2>Rumors, true and otherwise</h2>
		<p>
			Every keeper has a rumor to pass on, marked for the DM as true, partly true or false, with an
			"Another rumor" button when you want a different one. When a rumor names a town you can open
			it if it's saved, or build it in the same region if the party heads there. Running a published
			adventure? Paste its rumor table into the Rumors page and the keepers in that campaign will
			spread it: yours first, mixed in with the built-in ones, or yours alone, and only from the
			kinds of shop you choose.
		</p>
	</section>

	<section id="regions">
		<h2>Regions</h2>
		<p>
			A region changes prices, moves some goods into smaller places (a desert village smith sells
			scimitars), adds local goods, and flavors the town's name, the inn's house special and the
			rumors.
		</p>
		<dl class="regions">
			{#each REGIONS as region (region.id)}
				<div>
					<dt>{region.label}</dt>
					<dd>{region.blurb}</dd>
				</div>
			{/each}
		</dl>
	</section>

	<section id="stock">
		<h2>Stock, prices and shopping</h2>
		<p>
			Item names and prices come from the D&amp;D 5e System Reference Document (SRD 5.1), plus a few
			homebrew items marked as such. Small places charge more for things they rarely see, and items
			a shop doesn't carry can be ordered in, with a wait. When the party buys something, click −
			and the stock runs down until it sells out; special orders are tracked until they're
			collected, and "Restock" brings in fresh goods when time passes. You can add your own items to
			any shop, and list items every town in a campaign should have somewhere, like a healing potion
			or two.
		</p>
	</section>

	<section id="seeds">
		<h2>Seeds that keep working</h2>
		<p>
			The same seed, size and region always build the same town. The link holds the seed and the
			content version, so bookmarks and links you've shared keep working as new names, quirks and
			rumors are added. Type a seed (or paste a shared link) into "From a seed" to rebuild a town
			exactly.
		</p>
	</section>

	<section id="campaigns">
		<h2>Running a campaign</h2>
		<ul class="points">
			<li>
				<strong>Campaigns.</strong> Each has its own saved towns and families, and avoids reusing town
				names, shopkeepers, quirks and rumors until nothing fresh is left.
			</li>
			<li>
				<strong>Track the party.</strong> Mark which shops they've visited and which rumors they've heard,
				and whether they left each keeper on good, neutral or bad terms.
			</li>
			<li>
				<strong>Keepers remember.</strong> Friends get 10% off and enemies pay 20% more, returning parties
				get a greeting that fits how things were left, and keepers they haven't met have heard about them
				from relatives they have.
			</li>
			<li>
				<strong>The Party page.</strong> Where the party is, every family's standing, the keepers they've
				met, the rumors they've heard, orders they're waiting on, and a "Where can we buy…?" search across
				every saved town.
			</li>
			<li>
				<strong>A calendar.</strong> Signed in, keep the in-world date in the Calendar of Harptos, real-world
				months or a plain day count. Passing time restocks shops that are due, brings special orders in
				on their day, and fills in a journal of who the party met, what they heard and bought, and where
				they went. Add market days, festivals and deadlines, and show players the date, what's coming
				up and their adventure so far.
			</li>
			<li>
				<strong>Towns from a book.</strong> Enter a published adventure's town, its size, region and exactly
				which shops it has, and your families run them.
			</li>
			<li>
				<strong>Player view.</strong> One click hides rumors, quirks, notes and the DM's buttons, leaving
				shop names, keepers, stock and prices to show at the table or print as a handout.
			</li>
		</ul>
		<p>
			Without an account, everything is kept in this browser, and you can export a backup to move it
			to another device.{#if data.accounts}
				Sign in to keep your campaigns on the server, use them from any device, and give your
				players a link that shows what they've found, updating as you play.{/if}
		</p>
	</section>

	<section id="questions">
		<h2>Questions</h2>
		<dl class="faq">
			<dt>Is it free?</dt>
			<dd>Yes. There's nothing to buy and no ads.</dd>
			<dt>Does it only work for D&amp;D 5e?</dt>
			<dd>
				The items and prices are 5e's, in gold pieces. The towns, families and rumors work in any
				fantasy game, and you can rename the families, rewrite their quirks and swap in your own
				rumors.
			</dd>
			<dt>Can I use it at the table on my phone?</dt>
			<dd>Yes: it works on phones and tablets, in light or dark, and prints cleanly.</dd>
			<dt>Will a town I've shared change when the site is updated?</dt>
			<dd>
				No. A shared link holds its seed and content version, so it rebuilds the same town. Towns
				you've saved keep everything the party did there.
			</dd>
		</dl>
		<p><a class="btn primary" href={resolve('/')}>Generate a settlement</a></p>
	</section>

	<footer class="credits muted">
		<p>
			Item names and prices are from the System Reference Document 5.1 by Wizards of the Coast LLC,
			available under the
			<a href="https://creativecommons.org/licenses/by/4.0/legalcode" rel="license">
				Creative Commons Attribution 4.0 International License
			</a>. Population ranges and shop support values follow S. John Ross's
			<cite>Medieval Demographics Made Easy</cite>. Wares &amp; Whispers is unofficial fan content,
			not approved or endorsed by Wizards of the Coast.
		</p>
	</footer>
</article>

<style>
	.how {
		max-width: 52rem;
	}
	.intro {
		margin-bottom: 2rem;
	}
	.lede {
		font-size: 1.15rem;
	}
	.contents {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1rem;
		margin-top: 1rem;
		font-size: 0.95rem;
	}
	section {
		margin: 0 0 2.5rem;
		scroll-margin-top: 1rem;
	}
	h2 {
		font-size: 1.6rem;
	}
	.table-wrap {
		overflow-x: auto;
		margin: 1rem 0;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.95rem;
	}
	th,
	td {
		text-align: left;
		vertical-align: top;
		padding: 0.45rem 0.75rem 0.45rem 0;
		border-bottom: 1px solid var(--line);
	}
	thead th {
		color: var(--muted);
		font-weight: 600;
		font-size: 0.85rem;
	}
	.num {
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	.families {
		list-style: none;
		padding: 0;
		margin: 1.25rem 0 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
		gap: 1.25rem;
	}
	.family {
		padding: 0.9rem 1rem;
	}
	.family h3 {
		font-size: 1.15rem;
		margin: 0;
	}
	.family p {
		margin: 0.4rem 0 0;
		font-size: 0.95rem;
	}
	.family .role {
		margin-top: 0.15rem;
		font-size: 0.85rem;
	}
	.emblem {
		margin-right: 0.25rem;
	}
	.regions {
		display: grid;
		gap: 0.75rem;
		margin: 1rem 0 0;
	}
	.regions dt,
	.faq dt {
		font-weight: 600;
	}
	.regions dd,
	.faq dd {
		margin: 0.1rem 0 0;
	}
	.faq dd {
		margin-bottom: 1rem;
	}
	.points {
		padding-left: 1.2rem;
	}
	.points li {
		margin-bottom: 0.5rem;
	}
	.credits {
		border-top: 1px solid var(--line);
		padding-top: 1rem;
		font-size: 0.85rem;
	}
</style>
