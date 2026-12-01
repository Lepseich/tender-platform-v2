#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/0bbd49f39b93cf8240c3cb0d90b4881ed86c3551dc1ae24b854e1bc416489cc7/contract';
import startContract from '../../snapshots/0bbd49f39b93cf8240c3cb0d90b4881ed86c3551dc1ae24b854e1bc416489cc7/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/260a7dc28ceeb3ebc3c38b93ba2cb4abb7769d60b63cf315da0aee5cf975e3cd/contract';
import endContract from '../../snapshots/260a7dc28ceeb3ebc3c38b93ba2cb4abb7769d60b63cf315da0aee5cf975e3cd/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'Notification',
        constraint: 'Notification_type_check_f09c698b',
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Notification',
        constraint: 'Notification_type_check_1de9a18c',
        expression: sql`"type" IN ('BEATEN', 'NEW_BID', 'AWARDED', 'APPROVED', 'REJECTED', 'EXPIRED')`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
