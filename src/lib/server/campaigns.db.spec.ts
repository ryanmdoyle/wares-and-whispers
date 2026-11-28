import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_FAMILIES } from '#lib/data/families.ts';
import type { Family } from '#lib/types.ts';
import {
	addBankRumours,
	campaignFamilies,
	createCampaign,
	createParty,
	customFamilyRoles,
	deleteCampaign,
	deleteParty,
	ensureCampaign,
	listBank,
	listCampaigns,
	listMustHaves,
	listParties,
	removeBankRumour,
	requireCampaign,
	resetFamilies,
	saveFamily,
	setMustHaves,
	shownFamilies,
	updateBankRumour,
	updateCampaign
} from './campaigns.ts';
import type { Db } from './db.ts';
import { dropUser, TEST_DATABASE_URL, testDb, testUser } from './testing.ts';

describe.skipIf(!TEST_DATABASE_URL)('campaigns', () => {
	let db: Db;
	let dm: string;
	let stranger: string;

	beforeAll(async () => {
		db = testDb();
		dm = await testUser(db, 'DM');
		stranger = await testUser(db, 'Someone else');
	});

	afterAll(async () => {
		await dropUser(db, dm);
		await dropUser(db, stranger);
		await db.$disconnect();
	});

	it('makes a first campaign with a party, once', async () => {
		const first = await ensureCampaign(db, dm);
		expect(first.name).toBe('My campaign');
		expect((await ensureCampaign(db, dm)).id).toBe(first.id);
		expect(await listParties(db, first.id)).toHaveLength(1);
		const [summary] = await listCampaigns(db, dm);
		expect(summary).toMatchObject({ id: first.id, role: 'owner', towns: 0, parties: 1 });
	});

	it('only lets members in, and only owners delete', async () => {
		const campaign = await createCampaign(db, dm, '  Saltmarsh  ');
		expect(campaign.name).toBe('Saltmarsh');
		expect((await requireCampaign(db, dm, campaign.id)).id).toBe(campaign.id);
		await expect(requireCampaign(db, stranger, campaign.id)).rejects.toMatchObject({ status: 404 });
		await expect(deleteCampaign(db, stranger, campaign.id)).rejects.toMatchObject({ status: 404 });
		await deleteCampaign(db, dm, campaign.id);
		await expect(requireCampaign(db, dm, campaign.id)).rejects.toMatchObject({ status: 404 });
	});

	it('checks settings', async () => {
		const campaign = await createCampaign(db, dm, 'Settings');
		const updated = await updateCampaign(db, campaign.id, {
			avoidRepeats: false,
			rumourMode: 'only',
			standingPrices: false,
			name: 'Renamed'
		});
		expect(updated).toMatchObject({
			avoidRepeats: false,
			rumourMode: 'only',
			standingPrices: false,
			name: 'Renamed'
		});
		await expect(updateCampaign(db, campaign.id, { rumourMode: 'loud' })).rejects.toMatchObject({
			status: 400
		});
	});

	describe('families', () => {
		it('renames a family everywhere its name appears, and stores placeholders', async () => {
			const campaign = await createCampaign(db, dm, 'Families');
			const shown = shownFamilies(await campaignFamilies(db, campaign.id));
			const weapons = shown.find((f) => f.id === 'weapons')!;
			// What the families page sends: the old text, with only the surname changed.
			await saveFamily(db, campaign.id, 'weapons', { ...weapons, surname: 'Ironhand' });

			expect(await customFamilyRoles(db, campaign.id)).toEqual(['weapons']);
			const stored = await campaignFamilies(db, campaign.id);
			expect(stored.find((f) => f.id === 'weapons')?.groupName).toBe('Clan {surname}');
			const after = shownFamilies(stored).find((f) => f.id === 'weapons')!;
			expect(after.surname).toBe('Ironhand');
			expect(after.groupName).toBe('Clan Ironhand');

			// Changing it back makes it the built-in family again.
			await saveFamily(db, campaign.id, 'weapons', { ...after, surname: 'Emberforge' });
			expect(await customFamilyRoles(db, campaign.id)).toEqual([]);
		});

		it('copies families into a new campaign, and resets them', async () => {
			const from = await createCampaign(db, dm, 'From');
			const inn = DEFAULT_FAMILIES.find((f) => f.id === 'inn')!;
			await saveFamily(db, from.id, 'inn', { ...inn, emblem: '🍷' });
			const copy = await createCampaign(db, dm, 'Copy', from.id);
			const families = await campaignFamilies(db, copy.id);
			expect(families.find((f) => f.id === 'inn')?.emblem).toBe('🍷');
			await resetFamilies(db, copy.id, 'inn');
			expect((await campaignFamilies(db, copy.id)).find((f) => f.id === 'inn')?.emblem).toBe(
				inn.emblem
			);
			await expect(createCampaign(db, stranger, 'Theft', from.id)).rejects.toMatchObject({
				status: 404
			});
		});

		it('refuses a family without a surname or names', async () => {
			const campaign = await createCampaign(db, dm, 'Bad family');
			const inn: Family = DEFAULT_FAMILIES.find((f) => f.id === 'inn')!;
			await expect(
				saveFamily(db, campaign.id, 'inn', { ...inn, surname: ' ' })
			).rejects.toMatchObject({ status: 400 });
			await expect(saveFamily(db, campaign.id, 'dragons', inn)).rejects.toMatchObject({
				status: 400
			});
		});
	});

	it('keeps a rumour bank that follows family renames', async () => {
		const campaign = await createCampaign(db, dm, 'Rumours');
		const added = await addBankRumours(db, campaign.id, {
			lines: ['The Pennywhistles are smuggling owlbear eggs.', '', 'The well is cursed.'],
			truth: 'partly true',
			roles: ['inn', 'general']
		});
		expect(added).toBe(2);
		const general = DEFAULT_FAMILIES.find((f) => f.id === 'general')!;
		await saveFamily(db, campaign.id, 'general', { ...general, surname: 'Puddlefoot' });
		const families = await campaignFamilies(db, campaign.id);
		const bank = await listBank(db, campaign.id, families);
		expect(bank.map((r) => r.text)).toEqual([
			'The Puddlefoots are smuggling owlbear eggs.',
			'The well is cursed.'
		]);
		expect(bank[0]).toMatchObject({ truth: 'partly true', roles: ['inn', 'general'] });

		await updateBankRumour(db, campaign.id, bank[1].id, { truth: 'false', roles: [] });
		await removeBankRumour(db, campaign.id, bank[0].id);
		expect(await listBank(db, campaign.id, families)).toEqual([
			{ id: bank[1].id, text: 'The well is cursed.', truth: 'false', roles: [] }
		]);
		await expect(
			updateBankRumour(db, campaign.id, bank[1].id, { truth: 'maybe' })
		).rejects.toMatchObject({ status: 400 });
	});

	it('keeps must-haves in order with their own prices', async () => {
		const campaign = await createCampaign(db, dm, 'Must-haves');
		await setMustHaves(db, campaign.id, [
			{ name: 'Potion of healing', qty: 2 },
			{ name: 'Lucky rabbit foot', qty: 1, price: 2.5 }
		]);
		expect(await listMustHaves(db, campaign.id)).toEqual([
			{ name: 'Potion of healing', qty: 2 },
			{ name: 'Lucky rabbit foot', qty: 1, price: 2.5 }
		]);
		await expect(setMustHaves(db, campaign.id, [{ name: '', qty: 1 }])).rejects.toMatchObject({
			status: 400
		});
	});

	it('keeps at least one party', async () => {
		const campaign = await createCampaign(db, dm, 'Parties');
		const [first] = await listParties(db, campaign.id);
		const second = await createParty(db, campaign.id, 'West Marches crew');
		await deleteParty(db, campaign.id, second.id);
		await expect(deleteParty(db, campaign.id, first.id)).rejects.toMatchObject({ status: 400 });
	});
});
