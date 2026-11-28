import { defineParams } from '@sveltejs/kit/params';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Route params with a fixed shape. `[campaignId=uuid]` only matches a database id. */
export const params = defineParams({
	uuid: (param: string) => (UUID.test(param) ? param.toLowerCase() : undefined)
});
