import { NextResponse } from 'next/server';
import { getSyncEngine } from '@/lib/offline/syncEngine';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  const engine = getSyncEngine();
  return NextResponse.json({
    success: true,
    data: engine.getStatus(),
  });
}

export async function POST() {
  const engine = getSyncEngine();
  const status = await engine.syncNow();
  return NextResponse.json({
    success: true,
    data: status,
  });
}
