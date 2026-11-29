import { describe, expect, test } from 'bun:test';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { resourceLeases } from '../../src/schema/resource-leases';

describe('schema/resourceLeases', () => {
    test('resourceLeases has lease columns', () => {
        expect(resourceLeases.resource).toBeDefined();
        expect(resourceLeases.holder).toBeDefined();
        expect(resourceLeases.ownerRef).toBeDefined();
        expect(resourceLeases.acquiredAt).toBeDefined();
        expect(resourceLeases.renewedAt).toBeDefined();
        expect(resourceLeases.expiresAt).toBeDefined();
    });

    test('resourceLeases keyed on (resource, holder) with a liveness index', () => {
        const config = getTableConfig(resourceLeases);
        expect(config.primaryKeys).toHaveLength(1);
        expect(config.primaryKeys[0]?.columns.map((column) => column.name)).toEqual(['resource', 'holder']);
        const liveness = config.indexes.find((item) => item.config.name === 'resource_leases_liveness_idx');
        expect(liveness?.config.columns.map((column) => 'name' in column && column.name)).toEqual([
            'resource',
            'expires_at',
        ]);
    });
});
