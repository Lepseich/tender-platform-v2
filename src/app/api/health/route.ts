import { db } from '../../../prisma/db';

export async function GET() {
    try {

        const plan = db.raw.sql`SELECT 1 AS ok`.returnsRow({ ok: 'pg/int4@1' }).build();

        await db.query(plan);

        return Response.json({
            status: 'ok',
            db: 'ok',
            time: new Date().toISOString(),
        });
    } catch (error) {
        console.error('health: db check failed', error);
        return Response.json(
            { status: 'error', db: 'down' },
            { status: 503 }
        );
    }
}



