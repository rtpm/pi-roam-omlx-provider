import {
	eq,
	type FacetHost,
	invalid,
	json,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	ThingId,
	union,
} from "@earendil-works/pi-roam/v1";
import { Connection } from "./contract.ts";
import { modelDiscoveryPlugin } from "./plugin.ts";

const Fields = { connection: Connection, token: str({ max: 200 }) };
const Record = obj(Fields);
const Rows = modelDiscoveryPlugin.table("providers", {
	version: 1,
	columns: { thing: ThingId, connection: json(Connection, { version: 1 }), token: str() },
	key: ["thing"],
});

export const Store = modelDiscoveryPlugin.local("provider-store", {
	version: 1,
	params: {},
	members: {
		rows: queries(Record, { one: obj({ thing: ThingId }) }),
		read: method(obj({ thing: ThingId }), union([Record, nul()])),
		make: method(obj({ thing: ThingId, ...Fields })),
		rotate: method(obj({ thing: ThingId, old: Fields.token, token: Fields.token })),
		remove: method(obj({ thing: ThingId })),
	},
});

export function serveStore(host: FacetHost<PiRoamPrincipal>) {
	host.serve(Store, (_params, self) => {
		const table = self.table(Rows);
		return {
			rows: self.queries(
				table,
				{ reads: ["connection", "token"], map: ({ connection, token }) => ({ connection, token }) },
				{ one: ({ thing }: { thing: ThingId }) => query(Rows).where((row) => eq(row.thing, thing)) },
			),
			read: ({ thing }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(table, { thing });
					return row === undefined ? null : { connection: row.connection, token: row.token };
				}, ctx),
			make: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(table, row);
					return null;
				}, ctx),
			rotate: ({ thing, old, token }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(table, { thing });
					if (row === undefined || row.token !== old)
						throw invalid("args", "The provider changed. Please try again.");
					tx.put(table, { ...row, token });
					return null;
				}, ctx),
			remove: ({ thing }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(table, { thing });
					return null;
				}, ctx),
		};
	});
}
